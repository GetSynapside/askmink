import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { createClerkClient, verifyToken } from '@clerk/backend';
import type { AskminkDb } from '@askmink/db';
import { agents, sessions, users, workspaceMembers, workspaces } from '@askmink/db';
import type { WorkspaceRole } from '@askmink/shared';
import { generateRandomToken, hashPassword, sha256Hex, verifyPassword } from '../crypto/encryption.js';
import type { AppConfig } from '../config.js';
import { CSRF_COOKIE_NAME } from '../security/middleware.js';

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  workspaceId: string;
  workspaceName: string;
  role: WorkspaceRole;
  authProvider: string;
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
    const existing = getCookie(c, CSRF_COOKIE_NAME);
    if (existing && existing.length >= 32) {
      return existing;
    }
    const token = generateRandomToken(32);
    setCookie(c, CSRF_COOKIE_NAME, token, {
      httpOnly: false, // Must be readable by SPA to echo in X-CSRF-Token (Double Submit Cookie)
      secure: this.isSecure,
      sameSite: 'Lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return token;
  }

  async isRegistrationOpen(): Promise<boolean> {
    if (this.config.appMode !== 'self-hosted') {
      return false;
    }
    if (this.config.nodeEnv === 'test' && this.config.allowMultiSignupInTest) {
      return true;
    }
    const [row] = await this.db.select({ count: sql<number>`count(*)::int` }).from(users);
    return (row?.count ?? 0) === 0;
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
    if (!ok) {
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
    };
  }

  async listUserWorkspaces(userId: string): Promise<UserWorkspaceSummary[]> {
    const memberships = await this.db.query.workspaceMembers.findMany({
      where: eq(workspaceMembers.userId, userId),
      orderBy: [asc(workspaceMembers.createdAt)],
    });
    if (memberships.length === 0) return [];

    const results: UserWorkspaceSummary[] = [];
    for (const m of memberships) {
      const [ws, memberCountRes, agentCountRes] = await Promise.all([
        this.db.query.workspaces.findFirst({ where: eq(workspaces.id, m.workspaceId) }),
        this.db
          .select({ count: sql<number>`count(*)::int` })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.workspaceId, m.workspaceId)),
        this.db
          .select({ count: sql<number>`count(*)::int` })
          .from(agents)
          .where(eq(agents.workspaceId, m.workspaceId)),
      ]);
      if (!ws) continue;
      results.push({
        id: ws.id,
        name: ws.name,
        role: m.role as WorkspaceRole,
        isOwner: ws.ownerId === userId,
        memberCount: memberCountRes[0]?.count ?? 1,
        agentCount: agentCountRes[0]?.count ?? 0,
        createdAt: ws.createdAt,
      });
    }
    return results;
  }

  async verifyClerkRequest(c: Context): Promise<ClerkIdentity | null> {
    if (this.config.appMode !== 'cloud') return null;
    const authHeader = c.req.header('authorization');
    if (!authHeader?.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;

    let sub: string | null = null;
    let claimEmail: string | null = null;
    let claimName: string | null = null;

    try {
      if (this.config.clerk?.secretKey && !this.config.clerk?.jwksUrl) {
        const verified = await verifyToken(token, {
          secretKey: this.config.clerk.secretKey,
        });
        sub = typeof verified.sub === 'string' ? verified.sub : null;
        claimEmail = typeof verified.email === 'string' ? verified.email : null;
        claimName = typeof verified.name === 'string' ? verified.name : null;
      } else if (this.jwks) {
        const { payload } = await jwtVerify(token, this.jwks, {
          issuer: this.clerkIssuer,
          algorithms: ['RS256'],
        });
        sub = typeof payload.sub === 'string' ? payload.sub : null;
        claimEmail = typeof payload.email === 'string' ? payload.email : null;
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

    // First-time Clerk user: resolve verified email/name from Clerk Backend API if not in JWT
    let email = claimEmail?.trim().toLowerCase() || '';
    let name = claimName?.trim() || '';

    if ((!email || !name) && this.clerkClient) {
      try {
        const clerkUser = await this.clerkClient.users.getUser(sub);
        const primaryEmailObj =
          clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId) ??
          clerkUser.emailAddresses[0];
        if (primaryEmailObj?.emailAddress) {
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
      try {
        user = await this.ensureCloudUser(identity, { autoProvisionWorkspace: true });
      } catch {
        return null;
      }

      let membership;
      if (requestedWorkspaceId) {
        // Strict tenant check: fail closed if user is not a member of requested workspace
        membership = await this.db.query.workspaceMembers.findFirst({
          where: and(
            eq(workspaceMembers.userId, user.id),
            eq(workspaceMembers.workspaceId, requestedWorkspaceId)
          ),
        });
        if (!membership) return null;
      } else {
        membership = await this.db.query.workspaceMembers.findFirst({
          where: eq(workspaceMembers.userId, user.id),
          orderBy: [asc(workspaceMembers.createdAt)],
        });
        if (!membership) return null;
      }

      const workspace = await this.db.query.workspaces.findFirst({
        where: eq(workspaces.id, membership.workspaceId),
      });
      if (!workspace) return null;

      return {
        userId: user.id,
        email: user.email,
        name: user.name,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        role: membership.role as WorkspaceRole,
        authProvider: user.authProvider,
      };
    }

    // Self-Hosted Mode: HttpOnly Session Cookie
    const cookieToken = getCookie(c, getSessionCookieName(this.isSecure));
    if (!cookieToken) return null;

    const tokenHash = sha256Hex(cookieToken);
    const now = new Date();
    const sessionRow = await this.db.query.sessions.findFirst({
      where: and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)),
    });
    if (!sessionRow) return null;

    const targetWorkspaceId = requestedWorkspaceId ?? sessionRow.workspaceId;
    const [user, membership] = await Promise.all([
      this.db.query.users.findFirst({
        where: eq(users.id, sessionRow.userId),
      }),
      this.db.query.workspaceMembers.findFirst({
        where: and(
          eq(workspaceMembers.userId, sessionRow.userId),
          eq(workspaceMembers.workspaceId, targetWorkspaceId)
        ),
      }),
    ]);
    if (!user || !membership) return null;

    const workspace = await this.db.query.workspaces.findFirst({
      where: eq(workspaces.id, membership.workspaceId),
    });
    if (!workspace) return null;

    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      role: membership.role as WorkspaceRole,
      authProvider: user.authProvider,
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
