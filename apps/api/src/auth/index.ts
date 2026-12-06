import crypto from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { and, asc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createClerkClient, verifyToken } from '@clerk/backend';
import type { AskminkDb } from '@askmink/db';
import { agents, apiKeys, sessions, users, workspaceMembers, workspaces } from '@askmink/db';
import type { WorkspaceRole } from '@askmink/shared';
import {
  generateRandomToken,
  hashPassword,
  sha256Hex,
  signHmacSha256,
  verifyHmacSha256,
  verifyPassword,
} from '../crypto/encryption.js';
import type { AppConfig } from '../config.js';
import { getCsrfCookieName } from '../security/middleware.js';

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
  authProvider: string;
  isPlus: boolean;
}

export interface UserWorkspaceSummary {
  id: string;
  name: string;
  role: WorkspaceRole;
  isOwner: boolean;
  memberCount: number;
  agentCount: number;
  createdAt: Date;
}

export interface ClerkIdentity {
  sub: string;
  email: string;
  name: string;
}

export class RegistrationClosedError extends Error {
  constructor() {
    super('Public registration is closed. Ask an administrator for an invitation link.');
    this.name = 'RegistrationClosedError';
  }
}

export class AuthConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthConflictError';
  }
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const BOOTSTRAP_LOCK_KEY = 728391042;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getSessionCookieName(isSecure: boolean): string {
  // Use __Host- prefix when served over HTTPS (production/Coolify); fallback name on local HTTP
  return isSecure ? '__Host-askmink_session' : 'askmink_session';
}

export class AuthService {
  private readonly isSecure: boolean;
  private readonly jwks?: ReturnType<typeof createRemoteJWKSet>;
  private readonly clerkClient?: ReturnType<typeof createClerkClient>;
  private readonly clerkIssuer?: string;

  constructor(
    private readonly db: AskminkDb,
    private readonly config: AppConfig
  ) {
    this.isSecure = config.appUrl.startsWith('https://') && config.nodeEnv === 'production';

    if (config.appMode === 'cloud' && config.clerk) {
      if (config.clerk.secretKey) {
        this.clerkClient = createClerkClient({
          secretKey: config.clerk.secretKey,
          publishableKey: config.clerk.publishableKey || undefined,
        });
      }

      const jwksUrl =
        config.clerk.jwksUrl ||
        (config.clerk.frontendApi
          ? `https://${config.clerk.frontendApi}/.well-known/jwks.json`
          : undefined);
      if (jwksUrl) {
        this.jwks = createRemoteJWKSet(new URL(jwksUrl));
      }
      this.clerkIssuer =
        config.clerk.issuer ||
        (config.clerk.frontendApi ? `https://${config.clerk.frontendApi}` : undefined);
    }
  }

  issueCsrfCookie(c: Context): string {
    const cookieName = getCsrfCookieName(this.isSecure);
    const existing = getCookie(c, cookieName);
    if (existing) {
      const dotIdx = existing.indexOf('.');
      if (dotIdx > 0) {
        const nonce = existing.slice(0, dotIdx);
        const sig = existing.slice(dotIdx + 1);
        if (verifyHmacSha256(this.config.sessionSecret, `csrf:${nonce}`, sig)) {
          return existing;
        }
      }
    }
    const nonce = generateRandomToken(24);
    const sig = signHmacSha256(this.config.sessionSecret, `csrf:${nonce}`);
    const token = `${nonce}.${sig}`;
    setCookie(c, cookieName, token, {
      httpOnly: false, // Must be readable by SPA to echo in X-CSRF-Token (Double Submit Cookie)
      secure: this.isSecure,
      sameSite: 'Lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return token;
  }

  async cleanupExpiredSessions(): Promise<void> {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  }

  async isRegistrationOpen(): Promise<boolean> {
    if (this.config.appMode !== 'self-hosted') {
      return false;
    }
    if (this.config.nodeEnv === 'test' && this.config.allowMultiSignupInTest) {
      return true;
    }
    const existingRows = await this.db.select({ id: users.id }).from(users).limit(1);
    return existingRows.length === 0;
  }

  async signupLocal(input: {
    name: string;
    email: string;
    password: string;
    workspaceName?: string;
  }): Promise<{ user: AuthUser; sessionToken: string }> {
    // TODO(security): Add leaked password detection & optional MFA in future hardening.
    const emailLower = input.email.toLowerCase();
    const passwordHash = await hashPassword(input.password);
    const allowMultiple = this.config.nodeEnv === 'test' && Boolean(this.config.allowMultiSignupInTest);

    const created = await this.db.transaction(async (tx) => {
      // Serialize initial bootstrap signup to prevent concurrent first-user race conditions
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);

      if (!allowMultiple) {
        const [countRow] = await tx.select({ count: sql<number>`count(*)::int` }).from(users);
        if ((countRow?.count ?? 0) > 0) {
          throw new RegistrationClosedError();
        }
      }

      const existing = await tx.query.users.findFirst({
        where: eq(users.email, emailLower),
      });
      if (existing) {
        throw new AuthConflictError('An account with this email already exists');
      }

      const [createdUser] = await tx
        .insert(users)
        .values({
          name: input.name,
          email: emailLower,
          passwordHash,
          authProvider: 'local',
        })
        .returning();

      const [createdWorkspace] = await tx
        .insert(workspaces)
        .values({
          name: input.workspaceName?.trim() || `${input.name}'s Workspace`,
          ownerId: createdUser!.id,
        })
        .returning();

      await tx.insert(workspaceMembers).values({
        workspaceId: createdWorkspace!.id,
        userId: createdUser!.id,
        role: 'owner',
      });

      return { createdUser: createdUser!, createdWorkspace: createdWorkspace! };
    });

    const sessionToken = await this.createSession(created.createdUser.id, created.createdWorkspace.id);
    return {
      user: {
        userId: created.createdUser.id,
        email: created.createdUser.email,
        name: created.createdUser.name,
        workspaceId: created.createdWorkspace.id,
        workspaceName: created.createdWorkspace.name,
        role: 'owner',
        authProvider: 'local',
        isPlus: Boolean(created.createdUser.isPlus),
      },
      sessionToken,
    };
  }

  async loginLocal(input: {
    email: string;
    password: string;
  }): Promise<{ user: AuthUser; sessionToken: string }> {
    const user = await this.db.query.users.findFirst({
      where: eq(users.email, input.email.toLowerCase()),
    });
    if (!user || !user.passwordHash) {
      throw new Error('Invalid email or password');
    }
    const ok = await verifyPassword(input.password, user.passwordHash);
    let recoveryMatch = false;
    if (
      !ok &&
      this.config.appMode === 'self-hosted' &&
      this.config.adminRecoveryPassword &&
      this.config.adminRecoveryPassword.length >= 8
    ) {
      const a = Buffer.from(input.password, 'utf8');
      const b = Buffer.from(this.config.adminRecoveryPassword, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const ownerMembership = await this.db.query.workspaceMembers.findFirst({
          where: and(eq(workspaceMembers.userId, user.id), eq(workspaceMembers.role, 'owner')),
        });
        if (ownerMembership) {
          recoveryMatch = true;
        }
      }
    }
    if (!ok && !recoveryMatch) {
      throw new Error('Invalid email or password');
    }

    const membership = await this.db.query.workspaceMembers.findFirst({
      where: eq(workspaceMembers.userId, user.id),
      orderBy: [asc(workspaceMembers.createdAt)],
    });
    if (!membership) {
      throw new Error('No workspace assigned to this account');
    }

    const workspace = await this.db.query.workspaces.findFirst({
      where: eq(workspaces.id, membership.workspaceId),
    });
    if (!workspace) {
      throw new Error('No workspace assigned to this account');
    }

    const sessionToken = await this.createSession(user.id, membership.workspaceId);
    return {
      user: {
        userId: user.id,
        email: user.email,
        name: user.name,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        role: membership.role as WorkspaceRole,
        authProvider: user.authProvider,
        isPlus: Boolean(user.isPlus),
      },
      sessionToken,
    };
  }

  async createSession(userId: string, workspaceId: string): Promise<string> {
    const rawToken = generateRandomToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.db.insert(sessions).values({
      tokenHash,
      userId,
      workspaceId,
      expiresAt,
    });
    return rawToken;
  }

  setSessionCookie(c: Context, rawToken: string): void {
    setCookie(c, getSessionCookieName(this.isSecure), rawToken, {
      httpOnly: true,
      secure: this.isSecure,
      sameSite: 'Lax',
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
  }

  clearSessionCookie(c: Context): void {
    deleteCookie(c, getSessionCookieName(this.isSecure), { path: '/' });
  }

  // Invalidate ALL active sessions for the user on logout (per security guidelines)
  async logoutAllUserSessions(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  // Invalidate active sessions for a user in a specific workspace when removed from that workspace
  async invalidateUserWorkspaceSessions(userId: string, workspaceId: string): Promise<void> {
    await this.db
      .delete(sessions)
      .where(and(eq(sessions.userId, userId), eq(sessions.workspaceId, workspaceId)));
  }

  async switchSessionWorkspace(c: Context, userId: string, targetWorkspaceId: string): Promise<AuthUser | null> {
    const membership = await this.db.query.workspaceMembers.findFirst({
      where: and(
        eq(workspaceMembers.userId, userId),
        eq(workspaceMembers.workspaceId, targetWorkspaceId)
      ),
    });
    if (!membership) return null;

    const [user, workspace] = await Promise.all([
      this.db.query.users.findFirst({ where: eq(users.id, userId) }),
      this.db.query.workspaces.findFirst({ where: eq(workspaces.id, targetWorkspaceId) }),
    ]);
    if (!user || !workspace) return null;

    if (this.config.appMode === 'self-hosted') {
      const cookieToken = getCookie(c, getSessionCookieName(this.isSecure));
      if (cookieToken) {
        const tokenHash = sha256Hex(cookieToken);
        await this.db
          .update(sessions)
          .set({ workspaceId: targetWorkspaceId })
          .where(and(eq(sessions.tokenHash, tokenHash), eq(sessions.userId, userId)));
      }
    }

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      role: membership.role as WorkspaceRole,
      authProvider: user.authProvider,
      isPlus: Boolean(user.isPlus),
    };
  }

  async listUserWorkspaces(userId: string): Promise<UserWorkspaceSummary[]> {
    const rows = await this.db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        ownerId: workspaces.ownerId,
        role: workspaceMembers.role,
        createdAt: workspaces.createdAt,
        memberCount: sql<number>`(SELECT count(*)::int FROM workspace_members wm WHERE wm.workspace_id = ${workspaces.id})`,
        agentCount: sql<number>`(SELECT count(*)::int FROM agents a WHERE a.workspace_id = ${workspaces.id})`,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, userId))
      .orderBy(asc(workspaceMembers.createdAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      role: row.role as WorkspaceRole,
      isOwner: row.ownerId === userId,
      memberCount: row.memberCount ?? 1,
      agentCount: row.agentCount ?? 0,
      createdAt: row.createdAt,
    }));
  }

  async verifyClerkRequest(c: Context): Promise<ClerkIdentity | null> {
    if (this.config.appMode !== 'cloud') return null;
    const authHeader = c.req.header('authorization');
    if (!authHeader?.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;

    let sub: string | null = null;
    let claimEmail: string | null = null;
    let claimEmailVerified = false;
    let claimName: string | null = null;
    const authorizedParties = this.config.clerk?.authorizedParties;

    try {
      if (this.config.clerk?.secretKey && !this.config.clerk?.jwksUrl) {
        const verified = await verifyToken(token, {
          secretKey: this.config.clerk.secretKey,
          ...(authorizedParties && authorizedParties.length > 0 ? { authorizedParties } : {}),
        });
        sub = typeof verified.sub === 'string' ? verified.sub : null;
        claimEmail = typeof verified.email === 'string' ? verified.email : null;
        claimEmailVerified = verified.email_verified !== false;
        claimName = typeof verified.name === 'string' ? verified.name : null;
      } else if (this.jwks) {
        const { payload } = await jwtVerify(token, this.jwks, {
          issuer: this.clerkIssuer,
          algorithms: ['RS256'],
        });
        if (authorizedParties && authorizedParties.length > 0) {
          const azp = typeof payload.azp === 'string' ? payload.azp : '';
          if (!azp || !authorizedParties.includes(azp)) {
            return null;
          }
        }
        sub = typeof payload.sub === 'string' ? payload.sub : null;
        claimEmail = typeof payload.email === 'string' ? payload.email : null;
        claimEmailVerified = payload.email_verified !== false;
        claimName = typeof payload.name === 'string' ? payload.name : null;
      } else {
        return null;
      }
    } catch {
      return null;
    }

    if (!sub) return null;

    // Look up existing user first to avoid hitting Clerk API on every request
    const existingUser = await this.db.query.users.findFirst({
      where: and(eq(users.authProvider, 'clerk'), eq(users.externalAuthId, sub)),
    });
    if (existingUser) {
      return {
        sub,
        email: existingUser.email,
        name: existingUser.name,
      };
    }

    // First-time Clerk user: resolve verified email/name from Clerk Backend API if not verified in JWT
    let email = claimEmailVerified && claimEmail ? claimEmail.trim().toLowerCase() : '';
    let name = claimName?.trim() || '';

    if ((!email || !name) && this.clerkClient) {
      try {
        const clerkUser = await this.clerkClient.users.getUser(sub);
        const primaryEmailObj =
          clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId) ??
          clerkUser.emailAddresses[0];
        if (
          primaryEmailObj?.emailAddress &&
          (!primaryEmailObj.verification || primaryEmailObj.verification.status === 'verified')
        ) {
          email = primaryEmailObj.emailAddress.trim().toLowerCase();
        }
        const fullName = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ').trim();
        name = fullName || clerkUser.username || email.split('@')[0] || 'User';
      } catch {
        return null;
      }
    }

    if (!email) return null;
    if (!name) name = email.split('@')[0] || 'User';

    return { sub, email, name };
  }

  async ensureCloudUser(
    identity: ClerkIdentity,
    options: { autoProvisionWorkspace: boolean }
  ): Promise<typeof users.$inferSelect> {
    const existing = await this.db.query.users.findFirst({
      where: and(eq(users.authProvider, 'clerk'), eq(users.externalAuthId, identity.sub)),
    });
    if (existing) {
      if (options.autoProvisionWorkspace) {
        const existingMembership = await this.db.query.workspaceMembers.findFirst({
          where: eq(workspaceMembers.userId, existing.id),
        });
        if (!existingMembership) {
          await this.db.transaction(async (tx) => {
            const [ws] = await tx
              .insert(workspaces)
              .values({
                name: `${existing.name}'s Workspace`,
                ownerId: existing.id,
              })
              .returning();
            await tx.insert(workspaceMembers).values({
              workspaceId: ws!.id,
              userId: existing.id,
              role: 'owner',
            });
          });
        }
      }
      return existing;
    }

    return this.db.transaction(async (tx) => {
      // Re-check inside transaction for concurrent first requests
      const recheck = await tx.query.users.findFirst({
        where: and(eq(users.authProvider, 'clerk'), eq(users.externalAuthId, identity.sub)),
      });
      if (recheck) return recheck;

      const emailCollision = await tx.query.users.findFirst({
        where: eq(users.email, identity.email.toLowerCase()),
      });
      if (emailCollision) {
        throw new AuthConflictError('An account with this email already exists');
      }

      const [createdUser] = await tx
        .insert(users)
        .values({
          email: identity.email.toLowerCase(),
          name: identity.name,
          passwordHash: null,
          authProvider: 'clerk',
          externalAuthId: identity.sub,
        })
        .returning();

      if (options.autoProvisionWorkspace) {
        const [ws] = await tx
          .insert(workspaces)
          .values({
            name: `${identity.name}'s Workspace`,
            ownerId: createdUser!.id,
          })
          .returning();
        await tx.insert(workspaceMembers).values({
          workspaceId: ws!.id,
          userId: createdUser!.id,
          role: 'owner',
        });
      }

      return createdUser!;
    });
  }

  async resolveRequestUser(c: Context): Promise<AuthUser | null> {
    const requestedWorkspaceId = c.req.header('x-workspace-id')?.trim() || undefined;
    if (requestedWorkspaceId && !UUID_RE.test(requestedWorkspaceId)) {
      return null;
    }

    // Cloud Mode: Clerk Bearer JWT
    if (this.config.appMode === 'cloud') {
      const identity = await this.verifyClerkRequest(c);
      if (!identity) return null;

      let user: typeof users.$inferSelect;
      const autoProvision = c.req.query('noProvision') !== '1';
      try {
        user = await this.ensureCloudUser(identity, { autoProvisionWorkspace: autoProvision });
      } catch {
        return null;
      }

      const [row] = await this.db
        .select({
          workspaceId: workspaces.id,
          workspaceName: workspaces.name,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(
          requestedWorkspaceId
            ? and(
                eq(workspaceMembers.userId, user.id),
                eq(workspaceMembers.workspaceId, requestedWorkspaceId)
              )
            : eq(workspaceMembers.userId, user.id)
        )
        .orderBy(asc(workspaceMembers.createdAt))
        .limit(1);
      if (!row) return null;

      return {
        userId: user.id,
        email: user.email,
        name: user.name,
        workspaceId: row.workspaceId,
        workspaceName: row.workspaceName,
        role: row.role as WorkspaceRole,
        authProvider: user.authProvider,
        isPlus: Boolean(user.isPlus),
      };
    }

    // Self-Hosted Mode: HttpOnly Session Cookie (single joined query)
    const cookieToken = getCookie(c, getSessionCookieName(this.isSecure));
    if (!cookieToken) return null;

    const tokenHash = sha256Hex(cookieToken);
    const now = new Date();
    const [resolved] = await this.db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        authProvider: users.authProvider,
        isPlus: users.isPlus,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        role: workspaceMembers.role,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .innerJoin(
        workspaceMembers,
        and(
          eq(workspaceMembers.userId, sessions.userId),
          requestedWorkspaceId
            ? eq(workspaceMembers.workspaceId, requestedWorkspaceId)
            : eq(workspaceMembers.workspaceId, sessions.workspaceId)
        )
      )
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);
    if (!resolved) return null;

    return {
      userId: resolved.userId,
      email: resolved.email,
      name: resolved.name,
      workspaceId: resolved.workspaceId,
      workspaceName: resolved.workspaceName,
      role: resolved.role as WorkspaceRole,
      authProvider: resolved.authProvider,
      isPlus: Boolean(resolved.isPlus),
    };
  }

  async isWorkspacePlus(workspaceId: string): Promise<boolean> {
    if (this.config.appMode !== 'cloud') return true;
    const [row] = await this.db
      .select({ isPlus: users.isPlus })
      .from(workspaces)
      .innerJoin(users, eq(workspaces.ownerId, users.id))
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    return Boolean(row?.isPlus);
  }

  async resolveApiKey(
    c: Context
  ): Promise<{ keyId: string; workspaceId: string; scopes: string[] } | null> {
    const authHeader = c.req.header('authorization') ?? '';
    if (!authHeader.startsWith('Bearer amk_')) return null;
    const rawKey = authHeader.slice('Bearer '.length).trim();
    if (rawKey.length < 16) return null;
    const keyHash = sha256Hex(rawKey);
    const [row] = await this.db
      .select({
        id: apiKeys.id,
        workspaceId: apiKeys.workspaceId,
        scopes: apiKeys.scopes,
      })
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);
    if (!row) return null;
    void this.db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, row.id))
      .catch(() => undefined);
    return {
      keyId: row.id,
      workspaceId: row.workspaceId,
      scopes: Array.isArray(row.scopes) ? row.scopes : [],
    };
  }

  requireAuth(): MiddlewareHandler<{ Variables: { authUser: AuthUser } }> {
    return async (c, next) => {
      const user = await this.resolveRequestUser(c);
      if (!user) {
        return c.json({ error: 'Authentication required' }, 401);
      }
      c.set('authUser', user);
      return next();
    };
  }

  requireRole(...allowedRoles: WorkspaceRole[]): MiddlewareHandler<{ Variables: { authUser: AuthUser } }> {
    const allowed = new Set<WorkspaceRole>(allowedRoles);
    return async (c, next) => {
      const authUser = c.get('authUser');
      if (!authUser || !allowed.has(authUser.role)) {
        return c.json({ error: 'Insufficient permissions for this action' }, 403);
      }
      return next();
    };
  }
}
