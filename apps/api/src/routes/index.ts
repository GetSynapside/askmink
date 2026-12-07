import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { and, asc, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import type { AskminkDb } from '@askmink/db';
import {
  agents,
  apiKeys,
  availabilityBlocks,
  availabilityRules,
  bookings,
  conversations,
  executionTraces,
  knowledgeChunks,
  knowledgeSources,
  leads,
  mcpServers,
  messages,
  outboundWebhooks,
  products,
  providerKeys,
  tickets,
  tools,
  usageEvents,
  users,
  workspaceInvitations,
  workspaceMembers,
  workspaces,
} from '@askmink/db';
import {
  AcceptInvitationCloudSchema,
  AcceptInvitationLocalSchema,
  AvailabilityBlockSchema,
  AvailabilityRuleSchema,
  ChangePasswordSchema,
  CreateAgentSchema,
  CreateApiKeySchema,
  CreateBookingSchema,
  CreateInvitationSchema,
  CreateKnowledgeTextSchema,
  CreateKnowledgeUrlSchema,
  CreateLeadSchema,
  CreateMcpServerSchema,
  CreateProductSchema,
  CreateProviderKeySchema,
  CreateTicketSchema,
  CreateToolSchema,
  CreateWebhookSchema,
  CreateWorkspaceSchema,
  DebugKnowledgeSchema,
  DEFAULT_SYSTEM_PROMPTS_BY_LANG,
  DEFAULT_WELCOME_BY_LANG,
  DiscoverProviderModelsSchema,
  FREE_PLAN_LIMITS,
  HumanReplySchema,
  LoginSchema,
  PreviewInvitationSchema,
  SignupSchema,
  TestToolSchema,
  UpdateAccountAiSettingsSchema,
  UpdateAccountProfileSchema,
  UpdateAccountSettingsSchema,
  UpdateAgentSchema,
  UpdateKnowledgeSourceSchema,
  UpdateMemberRoleSchema,
  UpdateProductSchema,
  UpdateProviderKeySchema,
  UpdateTicketSchema,
  UpdateToolSchema,
  UpdateWorkspaceSchema,
  WidgetChatRequestSchema,
  WidgetFeedbackSchema,
  WidgetHandoffSchema,
} from '@askmink/shared';
import type { AppConfig } from '../config.js';
import {
  AuthConflictError,
  RegistrationClosedError,
  type AuthService,
  type AuthUser,
} from '../auth/index.js';
import {
  CryptoService,
  generateRandomToken,
  hashPassword,
  sha256Hex,
  signHmacSha256,
  verifyHmacSha256,
  verifyPassword,
} from '../crypto/encryption.js';
import type { StorageAdapter } from '../storage/index.js';
import { validateKnowledgeUpload } from '../storage/index.js';
import type { JobRunner } from '../jobs/index.js';
import type { AgentOrchestrator } from '../ai/orchestrator.js';
import {
  SessionAuthRequiredError,
  ToolConfirmationError,
  invalidateMcpToolsCache,
} from '../ai/orchestrator.js';
import {
  checkEmbeddingModelMismatch,
  checkWorkspaceEmbeddingModelMismatch,
  hybridSearchKnowledge,
} from '../rag/index.js';
import { handleMcpJsonRpc } from '../mcp/server.js';
import { discoverProviderModels, getCatalogDetailsForModels } from '../ai/models.js';
import { executeHttpTool, listRemoteMcpTools } from '../tools/index.js';
import {
  BookingConflictError,
  createAtomicBooking,
  generateBookingIcs,
  getAvailableSlots,
} from '../schedule/index.js';
import { createRateLimiter } from '../security/middleware.js';
import { SsrfBlockedError } from '../security/ssrf.js';
import { assertMonthlyConversationQuota, getWorkspaceQuotaSummary } from '../quota.js';

export interface RouteDeps {
  db: AskminkDb;
  pool: Pool;
  config: AppConfig;
  auth: AuthService;
  crypto: CryptoService;
  storage: StorageAdapter;
  jobs: JobRunner;
  orchestrator: AgentOrchestrator;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function parseHttpOrigin(raw: string | undefined): URL | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.host || parsed.username || parsed.password) return null;
    if (parsed.origin.toLowerCase() !== trimmed.replace(/\/$/, '').toLowerCase()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isOriginAllowed(origin: string | undefined, allowedDomains: string[]): boolean {
  const parsedOrigin = parseHttpOrigin(origin);
  if (!parsedOrigin) return false;
  const normalizedOrigin = parsedOrigin.origin.toLowerCase();
  return allowedDomains.some((allowed) => {
    const normalizedAllowed = allowed.trim().replace(/\/$/, '').toLowerCase();
    return normalizedAllowed === normalizedOrigin;
  });
}

function isSameAppOrDevOrigin(
  origin: string | undefined,
  config: AppConfig,
  reqHost?: string | undefined
): boolean {
  const parsedOrigin = parseHttpOrigin(origin);
  if (!parsedOrigin) return false;
  const normalizedOrigin = parsedOrigin.origin.toLowerCase();

  const appCandidates = [
    config.appUrl,
    ...(config.corsOrigin ? config.corsOrigin.split(',').map((s) => s.trim()) : []),
    ...(config.nodeEnv !== 'production' ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : []),
  ].filter(Boolean);

  for (const candidate of appCandidates) {
    const parsedCandidate = parseHttpOrigin(candidate);
    if (parsedCandidate && parsedCandidate.origin.toLowerCase() === normalizedOrigin) {
      return true;
    }
  }

  // Only allow ephemeral loopback self-origin matching Host outside production (e.g. random-port E2E tests)
  if (config.nodeEnv !== 'production' && reqHost) {
    const hostLower = parsedOrigin.hostname.toLowerCase();
    const isLoopback = hostLower === '127.0.0.1' || hostLower === 'localhost';
    if (isLoopback && parsedOrigin.host.toLowerCase() === reqHost.trim().toLowerCase()) {
      return true;
    }
  }

  return false;
}

export function registerRoutes(app: Hono, deps: RouteDeps): void {
  const { db, pool, config, auth, crypto, storage, jobs, orchestrator } = deps;

  type WidgetResolvedEntry = {
    agent: typeof agents.$inferSelect;
    workspace: typeof workspaces.$inferSelect | null;
    expiresAt: number;
  };
  const WIDGET_META_TTL_MS = 15_000;
  const MAX_WIDGET_META_CACHE = 1_000;
  const widgetMetaCache = new Map<string, WidgetResolvedEntry>();
  const widgetReqContext = new WeakMap<object, WidgetResolvedEntry>();

  function invalidateWidgetMetaCache(agentId?: string, workspaceId?: string): void {
    if (!agentId && !workspaceId) {
      widgetMetaCache.clear();
      return;
    }
    if (agentId) widgetMetaCache.delete(agentId);
    if (workspaceId) {
      for (const [key, val] of widgetMetaCache.entries()) {
        if (val.agent.workspaceId === workspaceId) {
          widgetMetaCache.delete(key);
        }
      }
    }
  }

  async function resolveWidgetAgentAndWorkspace(agentId: string): Promise<WidgetResolvedEntry | null> {
    const now = Date.now();
    const cached = widgetMetaCache.get(agentId);
    if (cached && cached.expiresAt > now) {
      return cached;
    }
    const agent = await db.query.agents.findFirst({ where: eq(agents.id, agentId) });
    if (!agent) return null;
    const workspace =
      (await db.query.workspaces.findFirst({
        where: eq(workspaces.id, agent.workspaceId),
      })) ?? null;
    if (widgetMetaCache.size >= MAX_WIDGET_META_CACHE) {
      const oldest = widgetMetaCache.keys().next().value;
      if (oldest) widgetMetaCache.delete(oldest);
    }
    const entry: WidgetResolvedEntry = {
      agent,
      workspace,
      expiresAt: now + WIDGET_META_TTL_MS,
    };
    widgetMetaCache.set(agentId, entry);
    return entry;
  }

  function signConversationToken(conversationId: string, agentId: string, workspaceId: string): string {
    return signHmacSha256(config.sessionSecret, `conv:${conversationId}:${agentId}:${workspaceId}`);
  }

  function verifyConversationToken(
    token: string | undefined,
    conversationId: string,
    agentId: string,
    workspaceId: string
  ): boolean {
    if (!token) return false;
    return verifyHmacSha256(
      config.sessionSecret,
      `conv:${conversationId}:${agentId}:${workspaceId}`,
      token
    );
  }

  function signIcsToken(bookingId: string, agentId: string): string {
    return signHmacSha256(config.sessionSecret, `ics:${bookingId}:${agentId}`);
  }

  function verifyIcsToken(token: string | undefined, bookingId: string, agentId: string): boolean {
    if (!token) return false;
    return verifyHmacSha256(config.sessionSecret, `ics:${bookingId}:${agentId}`, token);
  }

  async function checkWidgetMonthlyQuota(workspaceId: string) {
    return assertMonthlyConversationQuota({ db, auth, config, workspaceId });
  }

  // Healthcheck
  app.get('/health', async (c) => {
    await pool.query('SELECT 1');
    return c.json({
      status: 'ok',
      mode: config.appMode,
      defaults: {
        chatModel: config.defaultChatModel ?? null,
        embeddingModel: config.defaultEmbeddingModel ?? null,
        gatewayConfigured: false,
      },
    });
  });

  // =========================================================================
  // Auth Routes
  // =========================================================================
  const authRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    trustProxy: config.trustProxy,
    keyPrefix: 'auth',
  });
  const loginRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
    trustProxy: config.trustProxy,
    keyPrefix: 'auth_login',
  });

  function maskEmailAddress(email: string): string {
    const atIndex = email.indexOf('@');
    if (atIndex <= 0) return email;
    const local = email.slice(0, atIndex);
    const domain = email.slice(atIndex + 1);
    const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${visible}***@${domain}`;
  }

  function resolveInviteBaseUrl(reqOrigin?: string): string {
    if (reqOrigin && isSameAppOrDevOrigin(reqOrigin, config)) {
      return reqOrigin.replace(/\/$/, '');
    }
    return config.appUrl.replace(/\/$/, '');
  }

  app.get('/api/auth/csrf', (c) => {
    const csrfToken = auth.issueCsrfCookie(c);
    return c.json({ csrfToken });
  });

  app.post('/api/auth/signup', authRateLimit, async (c) => {
    if (config.appMode === 'cloud') {
      return c.json({ error: 'Local password authentication is disabled in cloud mode' }, 403);
    }
    const parsed = SignupSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }
    try {
      const { user, sessionToken } = await auth.signupLocal(parsed.data);
      auth.setSessionCookie(c, sessionToken);
      return c.json({ user }, 201);
    } catch (err) {
      if (err instanceof RegistrationClosedError) {
        return c.json({ error: err.message, code: 'REGISTRATION_CLOSED' }, 403);
      }
      if (err instanceof AuthConflictError) {
        return c.json({ error: err.message }, 409);
      }
      return c.json({ error: (err as Error).message }, 409);
    }
  });

  app.post('/api/auth/login', loginRateLimit, async (c) => {
    if (config.appMode === 'cloud') {
      return c.json({ error: 'Local password authentication is disabled in cloud mode' }, 403);
    }
    const parsed = LoginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Invalid credentials' }, 400);
    }
    try {
      const { user, sessionToken } = await auth.loginLocal(parsed.data);
      auth.setSessionCookie(c, sessionToken);
      return c.json({ user });
    } catch {
      return c.json({ error: 'Invalid email or password' }, 401);
    }
  });

  app.post('/api/auth/logout', async (c) => {
    const user = await auth.resolveRequestUser(c);
    if (user) {
      await auth.logoutAllUserSessions(user.userId);
    }
    auth.clearSessionCookie(c);
    return c.json({ ok: true });
  });

  app.get('/api/auth/me', async (c) => {
    const user = await auth.resolveRequestUser(c);
    if (!user) return c.json({ user: null }, 401);
    const [userWorkspaces, workspacePlus] = await Promise.all([
      auth.listUserWorkspaces(user.userId),
      auth.isWorkspacePlus(user.workspaceId),
    ]);
    return c.json({
      user,
      workspaces: userWorkspaces,
      mode: config.appMode,
      isPlus: workspacePlus,
      planLimits: config.appMode === 'cloud' && !workspacePlus ? FREE_PLAN_LIMITS : null,
    });
  });

  app.get('/api/auth/session', async (c) => {
    const [user, registrationOpen] = await Promise.all([
      auth.resolveRequestUser(c),
      auth.isRegistrationOpen(),
    ]);
    const [userWorkspaces, workspacePlus] = user
      ? await Promise.all([
          auth.listUserWorkspaces(user.userId),
          auth.isWorkspacePlus(user.workspaceId),
        ])
      : [[], false];
    return c.json({
      authenticated: Boolean(user),
      user: user ?? null,
      workspaces: userWorkspaces,
      mode: config.appMode,
      isPlus: user ? workspacePlus : false,
      planLimits: user && config.appMode === 'cloud' && !workspacePlus ? FREE_PLAN_LIMITS : null,
      registrationOpen,
      clerkPublishableKey:
        config.appMode === 'cloud' ? config.clerk?.publishableKey || null : null,
    });
  });

  // =========================================================================
  // One-Time Invitation Redemption Routes (Cloud & Self-Hosted)
  // =========================================================================
  app.post('/api/invitations/preview', authRateLimit, async (c) => {
    const parsed = PreviewInvitationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ valid: false, reason: 'invalid', mode: config.appMode }, 400);
    }

    const tokenHash = sha256Hex(parsed.data.token);
    const invite = await db.query.workspaceInvitations.findFirst({
      where: eq(workspaceInvitations.tokenHash, tokenHash),
    });

    if (!invite) {
      return c.json({ valid: false, reason: 'not_found', mode: config.appMode });
    }
    if (invite.revokedAt) {
      return c.json({ valid: false, reason: 'revoked', mode: config.appMode });
    }
    if (invite.usedAt) {
      return c.json({ valid: false, reason: 'used', mode: config.appMode });
    }
    if (invite.expiresAt <= new Date()) {
      return c.json({ valid: false, reason: 'expired', mode: config.appMode });
    }

    const workspace = await db.query.workspaces.findFirst({
      where: eq(workspaces.id, invite.workspaceId),
    });
    if (!workspace) {
      return c.json({ valid: false, reason: 'not_found', mode: config.appMode });
    }

    return c.json({
      valid: true,
      workspaceName: workspace.name,
      role: invite.role,
      emailRestricted: Boolean(invite.email),
      maskedEmail: invite.email ? maskEmailAddress(invite.email) : null,
      expiresAt: invite.expiresAt,
      mode: config.appMode,
      clerkPublishableKey:
        config.appMode === 'cloud' ? config.clerk?.publishableKey || null : null,
    });
  });

  app.post('/api/invitations/accept', authRateLimit, async (c) => {
    const rawBody = await c.req.json().catch(() => null);

    // Cloud Mode: authenticated Clerk user redeems one-time invite
    if (config.appMode === 'cloud') {
      const parsed = AcceptInvitationCloudSchema.safeParse(rawBody);
      if (!parsed.success) {
        return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
      }
      const identity = await auth.verifyClerkRequest(c);
      if (!identity) {
        return c.json({ error: 'Please sign in with Clerk to accept this invitation' }, 401);
      }

      const tokenHash = sha256Hex(parsed.data.token);
      let user: typeof users.$inferSelect;
      try {
        user = await auth.ensureCloudUser(identity, { autoProvisionWorkspace: false });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 409);
      }

      try {
        const result = await db.transaction(async (tx) => {
          const invite = await tx.query.workspaceInvitations.findFirst({
            where: eq(workspaceInvitations.tokenHash, tokenHash),
          });
          if (!invite || invite.revokedAt) {
            return { status: 404 as const, error: 'Invitation is invalid or has been revoked' };
          }
          if (invite.usedAt) {
            return { status: 410 as const, error: 'This invitation link has already been used' };
          }
          if (invite.expiresAt <= new Date()) {
            return { status: 410 as const, error: 'This invitation link has expired' };
          }
          if (invite.email && invite.email.toLowerCase() !== user.email.toLowerCase()) {
            return {
              status: 403 as const,
              error: 'This invitation is restricted to a different email address',
            };
          }

          const existingMember = await tx.query.workspaceMembers.findFirst({
            where: and(
              eq(workspaceMembers.workspaceId, invite.workspaceId),
              eq(workspaceMembers.userId, user.id)
            ),
          });
          if (existingMember) {
            return { status: 409 as const, error: 'You are already a member of this workspace' };
          }

          const workspacePlus = await auth.isWorkspacePlus(invite.workspaceId);
          if (!workspacePlus) {
            const [memberCountRow] = await tx
              .select({ count: sql<number>`count(*)::int` })
              .from(workspaceMembers)
              .where(eq(workspaceMembers.workspaceId, invite.workspaceId));
            if ((memberCountRow?.count ?? 0) >= FREE_PLAN_LIMITS.maxTeamMembers) {
              return {
                status: 403 as const,
                error: `Free plan allows up to ${FREE_PLAN_LIMITS.maxTeamMembers} team members. Upgrade to Plus for unlimited team members.`,
              };
            }
          }

          // Atomic single-use consumption
          const [consumed] = await tx
            .update(workspaceInvitations)
            .set({ usedAt: new Date(), usedByUserId: user.id })
            .where(
              and(
                eq(workspaceInvitations.id, invite.id),
                isNull(workspaceInvitations.usedAt),
                isNull(workspaceInvitations.revokedAt),
                gt(workspaceInvitations.expiresAt, new Date())
              )
            )
            .returning();
          if (!consumed) {
            return { status: 410 as const, error: 'This invitation link has already been used' };
          }

          await tx.insert(workspaceMembers).values({
            workspaceId: consumed.workspaceId,
            userId: user.id,
            role: consumed.role,
          });

          const workspace = await tx.query.workspaces.findFirst({
            where: eq(workspaces.id, consumed.workspaceId),
          });

          return {
            status: 200 as const,
            user: {
              userId: user.id,
              email: user.email,
              name: user.name,
              workspaceId: consumed.workspaceId,
              workspaceName: workspace?.name ?? 'Workspace',
              role: consumed.role,
              authProvider: user.authProvider,
              isPlus: workspacePlus,
            },
          };
        });

        if (result.status !== 200) {
          return c.json({ error: result.error }, result.status);
        }

        const userWorkspaces = await auth.listUserWorkspaces(user.id);
        return c.json({ user: result.user, workspaces: userWorkspaces });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    }

    // Self-Hosted Mode: invited user creates a local account (or joins if already signed in)
    const parsed = AcceptInvitationLocalSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const tokenHash = sha256Hex(parsed.data.token);
    const emailLower = parsed.data.email.toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    const result = await db.transaction(async (tx) => {
      const invite = await tx.query.workspaceInvitations.findFirst({
        where: eq(workspaceInvitations.tokenHash, tokenHash),
      });
      if (!invite || invite.revokedAt) {
        return { status: 404 as const, error: 'Invitation is invalid or has been revoked' };
      }
      if (invite.usedAt) {
        return { status: 410 as const, error: 'This invitation link has already been used' };
      }
      if (invite.expiresAt <= new Date()) {
        return { status: 410 as const, error: 'This invitation link has expired' };
      }
      if (invite.email && invite.email.toLowerCase() !== emailLower) {
        return {
          status: 403 as const,
          error: 'This invitation is restricted to a different email address',
        };
      }

      const existingUser = await tx.query.users.findFirst({
        where: eq(users.email, emailLower),
      });
      if (existingUser) {
        return { status: 409 as const, error: 'An account with this email already exists' };
      }

      // Atomic single-use consumption before inserting user
      const [consumed] = await tx
        .update(workspaceInvitations)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(workspaceInvitations.id, invite.id),
            isNull(workspaceInvitations.usedAt),
            isNull(workspaceInvitations.revokedAt),
            gt(workspaceInvitations.expiresAt, new Date())
          )
        )
        .returning();
      if (!consumed) {
        return { status: 410 as const, error: 'This invitation link has already been used' };
      }

      const [createdUser] = await tx
        .insert(users)
        .values({
          name: parsed.data.name,
          email: emailLower,
          passwordHash,
          authProvider: 'local',
        })
        .returning();

      await tx
        .update(workspaceInvitations)
        .set({ usedByUserId: createdUser!.id })
        .where(eq(workspaceInvitations.id, consumed.id));

      await tx.insert(workspaceMembers).values({
        workspaceId: consumed.workspaceId,
        userId: createdUser!.id,
        role: consumed.role,
      });

      const workspace = await tx.query.workspaces.findFirst({
        where: eq(workspaces.id, consumed.workspaceId),
      });

      return {
        status: 201 as const,
        user: {
          userId: createdUser!.id,
          email: createdUser!.email,
          name: createdUser!.name,
          workspaceId: consumed.workspaceId,
          workspaceName: workspace?.name ?? 'Workspace',
          role: consumed.role,
          authProvider: 'local',
        },
      };
    });

    if (result.status !== 201) {
      return c.json({ error: result.error }, result.status);
    }

    const sessionToken = await auth.createSession(result.user.userId, result.user.workspaceId);
    auth.setSessionCookie(c, sessionToken);
    const userWorkspaces = await auth.listUserWorkspaces(result.user.userId);
    return c.json({ user: result.user, workspaces: userWorkspaces }, 201);
  });

  // =========================================================================
  // Authenticated Admin API (explicitly excludes /api/widget/* public routes)
  // =========================================================================
  const admin = new Hono<{ Variables: { authUser: AuthUser } }>();
  const adminRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 240,
    trustProxy: config.trustProxy,
    keyPrefix: 'admin',
  });
  const requireAdminAuth = auth.requireAuth();
  const requireAdminOrOwner = auth.requireRole('owner', 'admin');
  const requireOwner = auth.requireRole('owner');
  admin.use('*', async (c, next) => {
    if (c.req.path.startsWith('/api/widget/')) return next();
    return adminRateLimit(c, next);
  });
  admin.use('*', async (c, next) => {
    if (c.req.path.startsWith('/api/widget/')) return next();
    return requireAdminAuth(c, next);
  });

  // --- Workspaces & Team Management ---
  admin.get('/workspaces', async (c) => {
    const { userId, workspaceId } = c.get('authUser');
    const items = await auth.listUserWorkspaces(userId);
    return c.json({ items, activeWorkspaceId: workspaceId });
  });

  admin.post('/workspaces', async (c) => {
    if (config.appMode !== 'cloud') {
      return c.json({ error: 'Creating additional workspaces is only available in cloud mode' }, 403);
    }
    const { userId } = c.get('authUser');
    const parsed = CreateWorkspaceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const created = await db.transaction(async (tx) => {
      const [ws] = await tx
        .insert(workspaces)
        .values({
          name: parsed.data.name,
          ownerId: userId,
        })
        .returning();
      await tx.insert(workspaceMembers).values({
        workspaceId: ws!.id,
        userId,
        role: 'owner',
      });
      return ws!;
    });

    return c.json({
      workspace: {
        id: created.id,
        name: created.name,
        role: 'owner',
        isOwner: true,
        memberCount: 1,
        agentCount: 0,
        createdAt: created.createdAt,
      },
    }, 201);
  });

  admin.post('/workspaces/:workspaceId/switch', async (c) => {
    const { userId } = c.get('authUser');
    const targetWorkspaceId = c.req.param('workspaceId');
    if (!isUuid(targetWorkspaceId)) {
      return c.json({ error: 'Invalid workspace ID' }, 400);
    }
    const nextUser = await auth.switchSessionWorkspace(c, userId, targetWorkspaceId);
    if (!nextUser) {
      return c.json({ error: 'Workspace not found or access denied' }, 403);
    }
    const [userWorkspaces, workspacePlus] = await Promise.all([
      auth.listUserWorkspaces(userId),
      auth.isWorkspacePlus(targetWorkspaceId),
    ]);
    return c.json({
      user: { ...nextUser, isPlus: workspacePlus },
      workspaces: userWorkspaces,
      isPlus: workspacePlus,
      planLimits: config.appMode === 'cloud' && !workspacePlus ? FREE_PLAN_LIMITS : null,
    });
  });

  admin.get('/team/members', async (c) => {
    const { workspaceId, role: actorRole } = c.get('authUser');
    const rows = await db
      .select({
        membershipId: workspaceMembers.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        role: workspaceMembers.role,
        authProvider: users.authProvider,
        joinedAt: workspaceMembers.createdAt,
      })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(eq(workspaceMembers.workspaceId, workspaceId))
      .orderBy(asc(workspaceMembers.createdAt));

    return c.json({
      items: rows.map((r) => ({
        membershipId: r.membershipId,
        userId: r.userId,
        name: r.name,
        ...(actorRole === 'owner' || actorRole === 'admin' ? { email: r.email } : {}),
        maskedEmail: maskEmailAddress(r.email),
        role: r.role,
        authProvider: r.authProvider,
        joinedAt: r.joinedAt,
      })),
    });
  });

  admin.patch('/team/members/:userId/role', requireOwner, async (c) => {
    const { workspaceId, userId: actorId } = c.get('authUser');
    const targetUserId = c.req.param('userId');
    if (!isUuid(targetUserId)) {
      return c.json({ error: 'Invalid user ID' }, 400);
    }
    if (targetUserId === actorId) {
      return c.json({ error: 'Owner cannot change their own role' }, 400);
    }

    const parsed = UpdateMemberRoleSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const target = await db.query.workspaceMembers.findFirst({
      where: and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, targetUserId)
      ),
    });
    if (!target) {
      return c.json({ error: 'Member not found' }, 404);
    }
    if (target.role === 'owner') {
      return c.json({ error: 'Cannot change the workspace owner role' }, 403);
    }

    const [updated] = await db
      .update(workspaceMembers)
      .set({ role: parsed.data.role })
      .where(eq(workspaceMembers.id, target.id))
      .returning();

    return c.json({ member: { userId: targetUserId, role: updated!.role } });
  });

  admin.delete('/team/members/:userId', requireAdminOrOwner, async (c) => {
    const { workspaceId, userId: actorId, role: actorRole } = c.get('authUser');
    const targetUserId = c.req.param('userId');
    if (!isUuid(targetUserId)) {
      return c.json({ error: 'Invalid user ID' }, 400);
    }
    if (targetUserId === actorId) {
      return c.json({ error: 'You cannot remove yourself from the workspace' }, 400);
    }

    const target = await db.query.workspaceMembers.findFirst({
      where: and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, targetUserId)
      ),
    });
    if (!target) {
      return c.json({ error: 'Member not found' }, 404);
    }
    if (target.role === 'owner') {
      return c.json({ error: 'Cannot remove the workspace owner' }, 403);
    }
    if (actorRole === 'admin' && target.role === 'admin') {
      return c.json({ error: 'Only the workspace owner can remove an admin' }, 403);
    }

    await db.delete(workspaceMembers).where(eq(workspaceMembers.id, target.id));
    // Immediately invalidate all active sessions for the removed member in this workspace
    await auth.invalidateUserWorkspaceSessions(targetUserId, workspaceId);

    return c.json({ ok: true, userId: targetUserId });
  });

  admin.get('/team/invitations', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const rows = await db.query.workspaceInvitations.findMany({
      where: eq(workspaceInvitations.workspaceId, workspaceId),
      orderBy: [desc(workspaceInvitations.createdAt)],
    });
    const now = new Date();
    return c.json({
      items: rows.map((inv) => {
        const status = inv.revokedAt
          ? 'revoked'
          : inv.usedAt
            ? 'used'
            : inv.expiresAt <= now
              ? 'expired'
              : 'pending';
        // NEVER return tokenHash
        return {
          id: inv.id,
          email: inv.email ? maskEmailAddress(inv.email) : null,
          role: inv.role,
          status,
          expiresAt: inv.expiresAt,
          usedAt: inv.usedAt,
          revokedAt: inv.revokedAt,
          createdAt: inv.createdAt,
        };
      }),
    });
  });

  admin.post('/team/invitations', requireAdminOrOwner, async (c) => {
    const { workspaceId, userId, role: actorRole } = c.get('authUser');
    const parsed = CreateInvitationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }
    if (parsed.data.role === 'admin' && actorRole !== 'owner') {
      return c.json({ error: 'Only the workspace owner can invite admins' }, 403);
    }

    if (!(await auth.isWorkspacePlus(workspaceId))) {
      const [memberCountRow, inviteCountRow] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(workspaceMembers)
          .where(eq(workspaceMembers.workspaceId, workspaceId)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(workspaceInvitations)
          .where(
            and(
              eq(workspaceInvitations.workspaceId, workspaceId),
              isNull(workspaceInvitations.usedAt),
              isNull(workspaceInvitations.revokedAt),
              gt(workspaceInvitations.expiresAt, new Date())
            )
          ),
      ]);
      const totalTeamSlots = (memberCountRow[0]?.count ?? 0) + (inviteCountRow[0]?.count ?? 0);
      if (totalTeamSlots >= FREE_PLAN_LIMITS.maxTeamMembers) {
        return c.json(
          {
            error: `Free plan allows up to ${FREE_PLAN_LIMITS.maxTeamMembers} team members. Upgrade to Plus for unlimited team members.`,
          },
          403
        );
      }
    }

    const rawToken = generateRandomToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000);

    const [created] = await db
      .insert(workspaceInvitations)
      .values({
        workspaceId,
        tokenHash,
        email: parsed.data.email ?? null,
        role: parsed.data.role,
        invitedByUserId: userId,
        expiresAt,
      })
      .returning();

    const baseUrl = resolveInviteBaseUrl(c.req.header('origin'));
    const inviteUrl = `${baseUrl}/invite/${rawToken}`;

    return c.json(
      {
        invitation: {
          id: created!.id,
          email: created!.email ? maskEmailAddress(created!.email) : null,
          role: created!.role,
          status: 'pending',
          expiresAt: created!.expiresAt,
          createdAt: created!.createdAt,
        },
        inviteUrl,
        token: rawToken,
      },
      201
    );
  });

  admin.delete('/team/invitations/:invitationId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const invitationId = c.req.param('invitationId');
    if (!isUuid(invitationId)) {
      return c.json({ error: 'Invalid invitation ID' }, 400);
    }

    const [revoked] = await db
      .update(workspaceInvitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(workspaceInvitations.id, invitationId),
          eq(workspaceInvitations.workspaceId, workspaceId),
          isNull(workspaceInvitations.usedAt),
          isNull(workspaceInvitations.revokedAt)
        )
      )
      .returning({ id: workspaceInvitations.id });

    if (!revoked) {
      return c.json({ error: 'Pending invitation not found' }, 404);
    }
    return c.json({ ok: true, id: revoked.id });
  });

  // --- Global Account AI Settings & Provider Keys (BYOK) ---
  async function validateWorkspaceKeyRef(
    keyId: string | null | undefined,
    workspaceId: string,
    expectedPurpose: 'chat' | 'embedding'
  ): Promise<boolean> {
    if (!keyId) return true;
    const row = await db.query.providerKeys.findFirst({
      where: and(
        eq(providerKeys.id, keyId),
        eq(providerKeys.workspaceId, workspaceId),
        eq(providerKeys.purpose, expectedPurpose)
      ),
    });
    if (!row) return false;
    if (expectedPurpose === 'embedding' && row.provider === 'anthropic') {
      return false;
    }
    return true;
  }

  function sanitizeProviderKey(r: typeof providerKeys.$inferSelect) {
    const enabledModels =
      Array.isArray(r.enabledModels) && r.enabledModels.length > 0
        ? r.enabledModels
        : r.defaultModel
          ? [r.defaultModel]
          : [];
    return {
      id: r.id,
      provider: r.provider,
      purpose: r.purpose,
      label: r.label,
      keyLast4: r.keyLast4,
      baseUrl: r.baseUrl,
      defaultModel: r.defaultModel || enabledModels[0] || null,
      enabledModels,
      createdAt: r.createdAt,
    };
  }

  admin.get('/account/workspace', async (c) => {
    const { workspaceId, role } = c.get('authUser');
    const [workspaceRow, isPlus] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
      auth.isWorkspacePlus(workspaceId),
    ]);
    if (!workspaceRow) {
      return c.json({ error: 'Workspace not found' }, 404);
    }
    const plan = config.appMode !== 'cloud' ? 'self-hosted' : isPlus ? 'plus' : 'free';
    return c.json({
      workspace: {
        id: workspaceRow.id,
        name: workspaceRow.name,
        role,
        mode: config.appMode,
        isPlus,
        plan,
      },
    });
  });

  admin.patch('/account/workspace', requireAdminOrOwner, async (c) => {
    const { workspaceId, role } = c.get('authUser');
    const parsed = UpdateWorkspaceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }
    const [updated, isPlus] = await Promise.all([
      db
        .update(workspaces)
        .set({ name: parsed.data.name })
        .where(eq(workspaces.id, workspaceId))
        .returning(),
      auth.isWorkspacePlus(workspaceId),
    ]);
    const workspaceRow = updated[0];
    if (!workspaceRow) {
      return c.json({ error: 'Workspace not found' }, 404);
    }
    const plan = config.appMode !== 'cloud' ? 'self-hosted' : isPlus ? 'plus' : 'free';
    return c.json({
      workspace: {
        id: workspaceRow.id,
        name: workspaceRow.name,
        role,
        mode: config.appMode,
        isPlus,
        plan,
      },
    });
  });

  admin.get('/account/quota', async (c) => {
    const { workspaceId } = c.get('authUser');
    const [quota, agentCountRes] = await Promise.all([
      getWorkspaceQuotaSummary({ db, auth, config, workspaceId }),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(agents)
        .where(eq(agents.workspaceId, workspaceId)),
    ]);
    return c.json({
      quota,
      agentsCount: agentCountRes[0]?.count ?? 0,
    });
  });

  admin.get('/account/profile', async (c) => {
    const { userId, workspaceId, role } = c.get('authUser');
    const [userRow, workspaceRow, agentCountRes] = await Promise.all([
      db.query.users.findFirst({ where: eq(users.id, userId) }),
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(agents)
        .where(eq(agents.workspaceId, workspaceId)),
    ]);
    if (!userRow || !workspaceRow) {
      return c.json({ error: 'Account not found' }, 404);
    }

    return c.json({
      profile: {
        userId: userRow.id,
        name: userRow.name,
        email: userRow.email,
        authProvider: userRow.authProvider,
        createdAt: userRow.createdAt,
        workspaceId: workspaceRow.id,
        workspaceName: workspaceRow.name,
        role,
        agentsCount: agentCountRes[0]?.count ?? 0,
      },
    });
  });

  admin.patch('/account/profile', async (c) => {
    const { userId, workspaceId, role } = c.get('authUser');
    const parsed = UpdateAccountProfileSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const [updatedUser] = await db
      .update(users)
      .set({ name: parsed.data.name })
      .where(eq(users.id, userId))
      .returning();

    let updatedWorkspace = await db.query.workspaces.findFirst({
      where: eq(workspaces.id, workspaceId),
    });

    if (parsed.data.workspaceName && (role === 'owner' || role === 'admin')) {
      const [ws] = await db
        .update(workspaces)
        .set({ name: parsed.data.workspaceName })
        .where(eq(workspaces.id, workspaceId))
        .returning();
      if (ws) updatedWorkspace = ws;
    }

    if (!updatedUser || !updatedWorkspace) {
      return c.json({ error: 'Account not found' }, 404);
    }

    return c.json({
      profile: {
        userId: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        authProvider: updatedUser.authProvider,
        createdAt: updatedUser.createdAt,
        workspaceId: updatedWorkspace.id,
        workspaceName: updatedWorkspace.name,
        role,
      },
    });
  });

  admin.post('/account/change-password', async (c) => {
    const { userId, workspaceId } = c.get('authUser');
    const parsed = ChangePasswordSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const userRow = await db.query.users.findFirst({ where: eq(users.id, userId) });
    if (!userRow || !userRow.passwordHash || userRow.authProvider !== 'local') {
      return c.json({ error: 'Password change is only available for local accounts' }, 400);
    }

    const valid = await verifyPassword(parsed.data.currentPassword, userRow.passwordHash);
    if (!valid) {
      return c.json({ error: 'Current password is incorrect' }, 401);
    }

    const nextHash = await hashPassword(parsed.data.newPassword);
    await db.update(users).set({ passwordHash: nextHash }).where(eq(users.id, userId));
    // Revoke all previous sessions on password change and issue a fresh session for the active client
    await auth.logoutAllUserSessions(userId);
    const freshToken = await auth.createSession(userId, workspaceId);
    auth.setSessionCookie(c, freshToken);
    return c.json({ ok: true });
  });

  admin.get('/account/ai-settings', async (c) => {
    const { workspaceId } = c.get('authUser');
    const [workspace, rows] = await Promise.all([
      db.query.workspaces.findFirst({
        where: eq(workspaces.id, workspaceId),
      }),
      db.query.providerKeys.findMany({
        where: eq(providerKeys.workspaceId, workspaceId),
        orderBy: [desc(providerKeys.createdAt)],
      }),
    ]);

    const catalogEntries: Array<{ provider: any; modelId: string }> = [];
    for (const r of rows) {
      const models = new Set<string>(Array.isArray(r.enabledModels) ? r.enabledModels : []);
      if (r.defaultModel) models.add(r.defaultModel);
      for (const m of models) {
        catalogEntries.push({ provider: r.provider, modelId: m });
      }
    }
    const modelDetails = await getCatalogDetailsForModels(catalogEntries);

    return c.json({
      settings: {
        chatProviderKeyId: workspace?.chatProviderKeyId ?? null,
        chatModel: workspace?.chatModel || config.defaultChatModel || '',
        chatReasoningEffort: workspace?.chatReasoningEffort ?? null,
        embeddingProviderKeyId: workspace?.embeddingProviderKeyId ?? null,
        embeddingModel: workspace?.embeddingModel || config.defaultEmbeddingModel || '',
        gatewayConfigured: false,
        mockProviderEnabled: config.allowMockProvider,
        defaultChatModel: config.defaultChatModel ?? null,
        defaultEmbeddingModel: config.defaultEmbeddingModel ?? null,
      },
      // NEVER return encryptedApiKey or plaintext apiKey
      keys: rows.map(sanitizeProviderKey),
      modelDetails,
    });
  });

  admin.patch('/account/ai-settings', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const parsed = UpdateAccountAiSettingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const [chatKeyOk, embKeyOk, existingWorkspace] = await Promise.all([
      validateWorkspaceKeyRef(parsed.data.chatProviderKeyId, workspaceId, 'chat'),
      validateWorkspaceKeyRef(parsed.data.embeddingProviderKeyId, workspaceId, 'embedding'),
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
    ]);
    if (!chatKeyOk || !embKeyOk) {
      return c.json({ error: 'Provider key not found in account or incompatible purpose' }, 400);
    }
    if (!existingWorkspace) {
      return c.json({ error: 'Account workspace not found' }, 404);
    }

    // Block embedding model change without explicit reindex confirmation if chunks already exist in account
    if (parsed.data.embeddingModel && parsed.data.embeddingModel !== existingWorkspace.embeddingModel) {
      const mismatch = await checkWorkspaceEmbeddingModelMismatch(
        db,
        workspaceId,
        parsed.data.embeddingModel
      );
      if (mismatch.hasIndexedChunks && !parsed.data.confirmReindex) {
        return c.json(
          {
            error: 'EMBEDDING_REINDEX_REQUIRED',
            message: `This account has ${mismatch.chunkCount} chunks indexed with "${mismatch.currentModel}". Confirm reindex to switch to "${parsed.data.embeddingModel}".`,
            currentModel: mismatch.currentModel,
            chunkCount: mismatch.chunkCount,
          },
          409
        );
      }
    }

    const { confirmReindex, ...patch } = parsed.data;
    const workspacePatch: Partial<typeof workspaces.$inferInsert> = {};
    if (patch.chatProviderKeyId !== undefined) workspacePatch.chatProviderKeyId = patch.chatProviderKeyId;
    if (patch.chatModel !== undefined) workspacePatch.chatModel = patch.chatModel;
    if (patch.chatReasoningEffort !== undefined) {
      workspacePatch.chatReasoningEffort = patch.chatReasoningEffort;
    }
    if (patch.embeddingProviderKeyId !== undefined) {
      workspacePatch.embeddingProviderKeyId = patch.embeddingProviderKeyId;
    }
    if (patch.embeddingModel !== undefined) workspacePatch.embeddingModel = patch.embeddingModel;

    let updated = existingWorkspace;
    if (Object.keys(workspacePatch).length > 0) {
      const [row] = await db
        .update(workspaces)
        .set(workspacePatch)
        .where(eq(workspaces.id, workspaceId))
        .returning();
      if (row) updated = row;

      // Sync global chat/embedding model labels onto workspace agents that inherit global settings
      if (patch.chatModel !== undefined || patch.chatReasoningEffort !== undefined) {
        const agentSyncPatch: Partial<typeof agents.$inferInsert> = { updatedAt: new Date() };
        if (patch.chatModel !== undefined) agentSyncPatch.chatModel = patch.chatModel;
        if (patch.chatReasoningEffort !== undefined) {
          agentSyncPatch.chatReasoningEffort = patch.chatReasoningEffort;
        }
        await db
          .update(agents)
          .set(agentSyncPatch)
          .where(and(eq(agents.workspaceId, workspaceId), isNull(agents.chatProviderKeyId)));
      }
      if (patch.embeddingModel !== undefined) {
        await db
          .update(agents)
          .set({ embeddingModel: patch.embeddingModel, updatedAt: new Date() })
          .where(and(eq(agents.workspaceId, workspaceId), isNull(agents.embeddingProviderKeyId)));
      }
    }

    // If embedding model changed with confirmReindex, enqueue re-indexing of all sources in workspace
    if (
      confirmReindex &&
      parsed.data.embeddingModel &&
      parsed.data.embeddingModel !== existingWorkspace.embeddingModel
    ) {
      const sources = await db.query.knowledgeSources.findMany({
        where: eq(knowledgeSources.workspaceId, workspaceId),
      });
      for (const s of sources) {
        await jobs.enqueueKnowledgeIngest({ sourceId: s.id, workspaceId, agentId: s.agentId });
      }
    }

    invalidateWidgetMetaCache(undefined, workspaceId);

    return c.json({
      settings: {
        chatProviderKeyId: updated.chatProviderKeyId ?? null,
        chatModel: updated.chatModel,
        chatReasoningEffort: updated.chatReasoningEffort ?? null,
        embeddingProviderKeyId: updated.embeddingProviderKeyId ?? null,
        embeddingModel: updated.embeddingModel,
        gatewayConfigured: false,
        mockProviderEnabled: config.allowMockProvider,
        defaultChatModel: config.defaultChatModel ?? null,
        defaultEmbeddingModel: config.defaultEmbeddingModel ?? null,
      },
    });
  });

  // --- Global Account Settings (Allowed Domains for all agents) ---
  admin.get('/account/settings', async (c) => {
    const { workspaceId } = c.get('authUser');
    const [workspace, workspaceAgents] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
      db.query.agents.findMany({
        where: eq(agents.workspaceId, workspaceId),
        columns: { allowedDomains: true },
      }),
    ]);

    const workspaceDomains = Array.isArray(workspace?.allowedDomains)
      ? workspace.allowedDomains
      : [];
    const effectiveDomains =
      workspaceDomains.length > 0
        ? workspaceDomains
        : Array.from(
            new Set(
              workspaceAgents.flatMap((a) =>
                Array.isArray(a.allowedDomains) ? a.allowedDomains : []
              )
            )
          );

    return c.json({
      settings: {
        allowedDomains: effectiveDomains,
      },
    });
  });

  admin.patch('/account/settings', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const parsed = UpdateAccountSettingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const normalizedDomains = Array.from(
      new Set(parsed.data.allowedDomains.map((d) => d.trim()).filter(Boolean))
    );

    const [updatedWorkspace] = await db
      .update(workspaces)
      .set({ allowedDomains: normalizedDomains })
      .where(eq(workspaces.id, workspaceId))
      .returning();

    if (!updatedWorkspace) {
      return c.json({ error: 'Account workspace not found' }, 404);
    }

    await db
      .update(agents)
      .set({ allowedDomains: normalizedDomains, updatedAt: new Date() })
      .where(eq(agents.workspaceId, workspaceId));

    invalidateWidgetMetaCache(undefined, workspaceId);

    return c.json({
      settings: {
        allowedDomains: updatedWorkspace.allowedDomains ?? [],
      },
    });
  });

  admin.get('/provider-keys', async (c) => {
    const { workspaceId } = c.get('authUser');
    const rows = await db.query.providerKeys.findMany({
      where: eq(providerKeys.workspaceId, workspaceId),
      orderBy: [desc(providerKeys.createdAt)],
    });
    // NEVER return encryptedApiKey or plaintext apiKey
    return c.json({
      items: rows.map(sanitizeProviderKey),
    });
  });

  admin.post('/provider-keys/discover-models', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const parsed = DiscoverProviderModelsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    let resolvedApiKey = parsed.data.apiKey?.trim() || '';
    let resolvedBaseUrl = parsed.data.baseUrl?.trim() || null;
    let resolvedProvider = parsed.data.provider;
    let resolvedPurpose = parsed.data.purpose;

    if (parsed.data.keyId) {
      const existing = await db.query.providerKeys.findFirst({
        where: and(
          eq(providerKeys.id, parsed.data.keyId),
          eq(providerKeys.workspaceId, workspaceId)
        ),
      });
      if (!existing) {
        return c.json({ error: 'Provider key not found in account' }, 404);
      }
      // Never allow overriding provider or baseUrl on a stored keyId (prevents decrypted key exfiltration)
      resolvedApiKey = crypto.decrypt(existing.encryptedApiKey);
      resolvedBaseUrl = existing.baseUrl;
      resolvedProvider = existing.provider as typeof resolvedProvider;
      resolvedPurpose = existing.purpose as typeof resolvedPurpose;
    }

    if (!resolvedApiKey) {
      return c.json({ error: 'API key or keyId is required to list models' }, 400);
    }

    try {
      const result = await discoverProviderModels({
        provider: resolvedProvider,
        purpose: resolvedPurpose,
        apiKey: resolvedApiKey,
        baseUrl: resolvedBaseUrl,
        allowLoopbackForTest:
          config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
      });
      return c.json(result);
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        return c.json({ error: err.message, code: 'SSRF_BLOCKED' }, 403);
      }
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  admin.post('/provider-keys', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const parsed = CreateProviderKeySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }
    if (parsed.data.provider === 'mock' && !config.allowMockProvider) {
      return c.json({ error: 'Mock provider is not allowed in this environment' }, 400);
    }
    if (parsed.data.provider === 'anthropic' && parsed.data.purpose === 'embedding') {
      return c.json(
        { error: 'Anthropic does not support embeddings. Please choose another provider for embeddings.' },
        400
      );
    }
    const encryptedApiKey = crypto.encrypt(parsed.data.apiKey);
    const keyLast4 = parsed.data.apiKey.slice(-4);
    const normalizedEnabled = Array.from(
      new Set(
        (parsed.data.enabledModels || [])
          .map((m) => m.trim())
          .filter(Boolean)
      )
    );
    const resolvedDefaultModel =
      parsed.data.defaultModel?.trim() || normalizedEnabled[0] || null;
    if (resolvedDefaultModel && !normalizedEnabled.includes(resolvedDefaultModel)) {
      normalizedEnabled.unshift(resolvedDefaultModel);
    }

    const [created] = await db
      .insert(providerKeys)
      .values({
        workspaceId,
        provider: parsed.data.provider,
        purpose: parsed.data.purpose,
        label: parsed.data.label,
        encryptedApiKey,
        keyLast4,
        baseUrl: parsed.data.baseUrl || null,
        defaultModel: resolvedDefaultModel,
        enabledModels: normalizedEnabled,
      })
      .returning();

    if (parsed.data.activate === true && created) {
      if (parsed.data.purpose === 'chat') {
        const patch: Partial<typeof workspaces.$inferInsert> = {
          chatProviderKeyId: created.id,
        };
        if (resolvedDefaultModel) {
          patch.chatModel = resolvedDefaultModel;
        }
        await db.update(workspaces).set(patch).where(eq(workspaces.id, workspaceId));
        if (resolvedDefaultModel) {
          await db
            .update(agents)
            .set({ chatModel: resolvedDefaultModel, updatedAt: new Date() })
            .where(and(eq(agents.workspaceId, workspaceId), isNull(agents.chatProviderKeyId)));
        }
      } else {
        const patch: Partial<typeof workspaces.$inferInsert> = {
          embeddingProviderKeyId: created.id,
        };
        if (resolvedDefaultModel) {
          patch.embeddingModel = resolvedDefaultModel;
        }
        await db.update(workspaces).set(patch).where(eq(workspaces.id, workspaceId));
        if (resolvedDefaultModel) {
          await db
            .update(agents)
            .set({ embeddingModel: resolvedDefaultModel, updatedAt: new Date() })
            .where(and(eq(agents.workspaceId, workspaceId), isNull(agents.embeddingProviderKeyId)));
        }
      }
      invalidateWidgetMetaCache(undefined, workspaceId);
    }

    return c.json({ item: sanitizeProviderKey(created!) }, 201);
  });

  admin.patch('/provider-keys/:id', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const id = c.req.param('id');
    if (!isUuid(id)) {
      return c.json({ error: 'Invalid provider key ID' }, 400);
    }
    const parsed = UpdateProviderKeySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const existing = await db.query.providerKeys.findFirst({
      where: and(eq(providerKeys.id, id), eq(providerKeys.workspaceId, workspaceId)),
    });
    if (!existing) {
      return c.json({ error: 'Provider key not found in account' }, 404);
    }

    const normalizedNextBaseUrl =
      parsed.data.baseUrl !== undefined ? (parsed.data.baseUrl ? parsed.data.baseUrl : null) : undefined;
    if (
      normalizedNextBaseUrl !== undefined &&
      normalizedNextBaseUrl !== existing.baseUrl &&
      parsed.data.apiKey === undefined
    ) {
      return c.json(
        { error: 'Please re-enter apiKey when changing the provider baseUrl' },
        400
      );
    }

    const patch: Partial<typeof providerKeys.$inferInsert> = {};
    if (parsed.data.label !== undefined) {
      patch.label = parsed.data.label;
    }
    if (parsed.data.apiKey !== undefined) {
      patch.encryptedApiKey = crypto.encrypt(parsed.data.apiKey);
      patch.keyLast4 = parsed.data.apiKey.slice(-4);
    }
    if (normalizedNextBaseUrl !== undefined) {
      patch.baseUrl = normalizedNextBaseUrl;
    }
    if (parsed.data.enabledModels !== undefined) {
      const normalized = Array.from(
        new Set(parsed.data.enabledModels.map((m) => m.trim()).filter(Boolean))
      );
      patch.enabledModels = normalized;
      patch.defaultModel = parsed.data.defaultModel?.trim() || normalized[0] || null;
    } else if (parsed.data.defaultModel !== undefined) {
      patch.defaultModel = parsed.data.defaultModel.trim();
    }

    const [updated] = await db
      .update(providerKeys)
      .set(patch)
      .where(and(eq(providerKeys.id, id), eq(providerKeys.workspaceId, workspaceId)))
      .returning();

    return c.json({ item: sanitizeProviderKey(updated!) });
  });

  admin.delete('/provider-keys/:id', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const id = c.req.param('id');
    if (!isUuid(id)) {
      return c.json({ error: 'Invalid provider key ID' }, 400);
    }
    await db
      .delete(providerKeys)
      .where(and(eq(providerKeys.id, id), eq(providerKeys.workspaceId, workspaceId)));
    return c.json({ ok: true });
  });

  // --- Agents ---
  admin.get('/agents', async (c) => {
    const { workspaceId } = c.get('authUser');
    const [workspace, rows] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
      db.query.agents.findMany({
        where: eq(agents.workspaceId, workspaceId),
        orderBy: [desc(agents.createdAt)],
      }),
    ]);
    const wsDomains = Array.isArray(workspace?.allowedDomains) ? workspace.allowedDomains : [];
    return c.json({
      items: rows.map(({ widgetJwtSecretEncrypted: _s, ...safe }) => ({
        ...safe,
        hasCustomChatConfig: Boolean(safe.chatProviderKeyId),
        hasCustomEmbeddingConfig: Boolean(safe.embeddingProviderKeyId),
        chatProviderKeyId: safe.chatProviderKeyId ?? workspace?.chatProviderKeyId ?? null,
        chatModel: safe.chatProviderKeyId ? safe.chatModel : (workspace?.chatModel ?? safe.chatModel),
        chatReasoningEffort: safe.chatProviderKeyId
          ? (safe.chatReasoningEffort ?? null)
          : (workspace?.chatReasoningEffort ?? safe.chatReasoningEffort ?? null),
        embeddingProviderKeyId: safe.embeddingProviderKeyId ?? workspace?.embeddingProviderKeyId ?? null,
        embeddingModel: safe.embeddingProviderKeyId
          ? safe.embeddingModel
          : (workspace?.embeddingModel ?? safe.embeddingModel),
        allowedDomains: wsDomains.length > 0 ? wsDomains : safe.allowedDomains,
      })),
    });
  });

  admin.post('/agents', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const rawBody = await c.req.json().catch(() => null);
    const parsed = CreateAgentSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }
    const workspace = await db.query.workspaces.findFirst({
      where: eq(workspaces.id, workspaceId),
    });
    const wsDomains = Array.isArray(workspace?.allowedDomains) ? workspace.allowedDomains : [];
    const rawObj =
      rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {};
    const hasExplicitDomains = Array.isArray(rawObj.allowedDomains);
    const resolvedDomains =
      wsDomains.length > 0 && !hasExplicitDomains
        ? wsDomains
        : !hasExplicitDomains && config.nodeEnv === 'production'
          ? []
          : parsed.data.allowedDomains;

    const hasCustomSystemPrompt =
      typeof rawObj.systemPrompt === 'string' && rawObj.systemPrompt.trim().length > 0;
    const hasCustomWelcomeMessage =
      typeof rawObj.welcomeMessage === 'string' && rawObj.welcomeMessage.trim().length > 0;

    const resolvedSystemPrompt = hasCustomSystemPrompt
      ? parsed.data.systemPrompt
      : DEFAULT_SYSTEM_PROMPTS_BY_LANG[parsed.data.defaultLanguage];
    const resolvedWelcomeMessage = hasCustomWelcomeMessage
      ? parsed.data.welcomeMessage
      : DEFAULT_WELCOME_BY_LANG[parsed.data.defaultLanguage];

    const [chatKeyOk, embKeyOk] = await Promise.all([
      validateWorkspaceKeyRef(parsed.data.chatProviderKeyId, workspaceId, 'chat'),
      validateWorkspaceKeyRef(parsed.data.embeddingProviderKeyId, workspaceId, 'embedding'),
    ]);
    if (!chatKeyOk || !embKeyOk) {
      return c.json({ error: 'Provider key not found in account or incompatible purpose' }, 400);
    }

    const isPlus = await auth.isWorkspacePlus(workspaceId);
    const widgetJwtSecret = generateRandomToken(32);
    const [created] = await db
      .insert(agents)
      .values({
        workspaceId,
        ...parsed.data,
        showBranding: isPlus ? parsed.data.showBranding : true,
        systemPrompt: resolvedSystemPrompt,
        welcomeMessage: resolvedWelcomeMessage,
        allowedDomains: resolvedDomains,
        chatProviderKeyId: parsed.data.chatProviderKeyId ?? null,
        embeddingProviderKeyId: parsed.data.embeddingProviderKeyId ?? null,
        chatModel: parsed.data.chatModel ?? (workspace?.chatModel || config.defaultChatModel || ''),
        chatReasoningEffort:
          parsed.data.chatReasoningEffort ??
          (parsed.data.chatProviderKeyId ? null : (workspace?.chatReasoningEffort ?? null)),
        embeddingModel:
          parsed.data.embeddingModel ??
          (workspace?.embeddingModel || config.defaultEmbeddingModel || ''),
        widgetJwtSecretEncrypted: crypto.encrypt(widgetJwtSecret),
      })
      .returning();
    const { widgetJwtSecretEncrypted: _s, ...safe } = created!;
    return c.json({ item: safe, widgetJwtSecretOnce: widgetJwtSecret }, 201);
  });

  admin.get('/agents/:agentId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!isUuid(agentId)) return c.json({ error: 'Agent not found' }, 404);
    const [workspace, row] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
      db.query.agents.findFirst({
        where: and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)),
      }),
    ]);
    if (!row) return c.json({ error: 'Agent not found' }, 404);
    const wsDomains = Array.isArray(workspace?.allowedDomains) ? workspace.allowedDomains : [];
    const { widgetJwtSecretEncrypted: _s, ...safe } = row;
    return c.json({
      item: {
        ...safe,
        hasCustomChatConfig: Boolean(safe.chatProviderKeyId),
        hasCustomEmbeddingConfig: Boolean(safe.embeddingProviderKeyId),
        chatProviderKeyId: safe.chatProviderKeyId ?? workspace?.chatProviderKeyId ?? null,
        chatModel: safe.chatProviderKeyId ? safe.chatModel : (workspace?.chatModel ?? safe.chatModel),
        chatReasoningEffort: safe.chatProviderKeyId
          ? (safe.chatReasoningEffort ?? null)
          : (workspace?.chatReasoningEffort ?? safe.chatReasoningEffort ?? null),
        embeddingProviderKeyId: safe.embeddingProviderKeyId ?? workspace?.embeddingProviderKeyId ?? null,
        embeddingModel: safe.embeddingProviderKeyId
          ? safe.embeddingModel
          : (workspace?.embeddingModel ?? safe.embeddingModel),
        allowedDomains: wsDomains.length > 0 ? wsDomains : safe.allowedDomains,
      },
    });
  });

  admin.patch('/agents/:agentId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!isUuid(agentId)) return c.json({ error: 'Agent not found' }, 404);
    const parsed = UpdateAgentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }
    const [existing, workspace, chatKeyOk, embKeyOk] = await Promise.all([
      db.query.agents.findFirst({
        where: and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)),
      }),
      db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) }),
      validateWorkspaceKeyRef(parsed.data.chatProviderKeyId, workspaceId, 'chat'),
      validateWorkspaceKeyRef(parsed.data.embeddingProviderKeyId, workspaceId, 'embedding'),
    ]);
    if (!existing) return c.json({ error: 'Agent not found' }, 404);
    if (!chatKeyOk || !embKeyOk) {
      return c.json({ error: 'Provider key not found in account or incompatible purpose' }, 400);
    }

    const currentEffectiveEmbModel = existing.embeddingProviderKeyId
      ? existing.embeddingModel
      : (workspace?.embeddingModel ?? existing.embeddingModel);
    const nextEmbeddingModel =
      parsed.data.embeddingProviderKeyId === null
        ? (workspace?.embeddingModel || currentEffectiveEmbModel)
        : (parsed.data.embeddingModel ?? currentEffectiveEmbModel);
    const embeddingModelChanged = nextEmbeddingModel !== currentEffectiveEmbModel;
    const nextEffectiveEmbKeyId =
      parsed.data.embeddingProviderKeyId === undefined
        ? (existing.embeddingProviderKeyId ?? workspace?.embeddingProviderKeyId ?? null)
        : (parsed.data.embeddingProviderKeyId ?? workspace?.embeddingProviderKeyId ?? null);
    const embeddingKeyChanged =
      parsed.data.embeddingProviderKeyId !== undefined &&
      nextEffectiveEmbKeyId !==
        (existing.embeddingProviderKeyId ?? workspace?.embeddingProviderKeyId ?? null);

    if (embeddingModelChanged) {
      const mismatch = await checkEmbeddingModelMismatch(db, agentId, nextEmbeddingModel);
      if (mismatch.hasIndexedChunks && !parsed.data.confirmReindex) {
        return c.json(
          {
            error: 'EMBEDDING_REINDEX_REQUIRED',
            message: `This agent has ${mismatch.chunkCount} chunks indexed with "${mismatch.currentModel}". Confirm reindex to switch to "${nextEmbeddingModel}".`,
            currentModel: mismatch.currentModel,
            chunkCount: mismatch.chunkCount,
          },
          409
        );
      }
    }

    const isPlus = await auth.isWorkspacePlus(workspaceId);
    const { confirmReindex, ...agentPatch } = parsed.data;
    if (!isPlus) {
      agentPatch.showBranding = true;
    }
    const [updated] = await db
      .update(agents)
      .set({ ...agentPatch, updatedAt: new Date() })
      .where(and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)))
      .returning();

    if (confirmReindex && (embeddingModelChanged || embeddingKeyChanged)) {
      await db
        .delete(knowledgeChunks)
        .where(and(eq(knowledgeChunks.agentId, agentId), eq(knowledgeChunks.workspaceId, workspaceId)));
      const sources = await db.query.knowledgeSources.findMany({
        where: and(eq(knowledgeSources.agentId, agentId), eq(knowledgeSources.workspaceId, workspaceId)),
      });
      for (const s of sources) {
        await jobs.enqueueKnowledgeIngest({ sourceId: s.id, workspaceId, agentId });
      }
    }

    invalidateWidgetMetaCache(agentId, workspaceId);

    const { widgetJwtSecretEncrypted: _s, ...safe } = updated!;
    return c.json({
      item: {
        ...safe,
        hasCustomChatConfig: Boolean(safe.chatProviderKeyId),
        hasCustomEmbeddingConfig: Boolean(safe.embeddingProviderKeyId),
        chatProviderKeyId: safe.chatProviderKeyId ?? workspace?.chatProviderKeyId ?? null,
        chatModel: safe.chatProviderKeyId ? safe.chatModel : (workspace?.chatModel ?? safe.chatModel),
        chatReasoningEffort: safe.chatProviderKeyId
          ? (safe.chatReasoningEffort ?? null)
          : (workspace?.chatReasoningEffort ?? safe.chatReasoningEffort ?? null),
        embeddingProviderKeyId: safe.embeddingProviderKeyId ?? workspace?.embeddingProviderKeyId ?? null,
        embeddingModel: safe.embeddingProviderKeyId
          ? safe.embeddingModel
          : (workspace?.embeddingModel ?? safe.embeddingModel),
      },
    });
  });

  admin.delete('/agents/:agentId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!isUuid(agentId)) return c.json({ error: 'Agent not found' }, 404);
    const [deleted] = await db
      .delete(agents)
      .where(and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)))
      .returning({ id: agents.id });
    if (!deleted) return c.json({ error: 'Agent not found' }, 404);
    invalidateWidgetMetaCache(agentId, workspaceId);
    return c.json({ ok: true, id: deleted.id });
  });

  admin.post('/agents/:agentId/rotate-jwt-secret', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!isUuid(agentId)) return c.json({ error: 'Agent not found' }, 404);
    const newSecret = generateRandomToken(32);
    const [updated] = await db
      .update(agents)
      .set({ widgetJwtSecretEncrypted: crypto.encrypt(newSecret), updatedAt: new Date() })
      .where(and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)))
      .returning();
    if (!updated) return c.json({ error: 'Agent not found' }, 404);
    invalidateWidgetMetaCache(agentId, workspaceId);
    return c.json({ widgetJwtSecretOnce: newSecret });
  });

  // Helper to verify agent ownership
  async function assertAgentOwner(agentId: string, workspaceId: string) {
    if (!isUuid(agentId)) return undefined;
    return db.query.agents.findFirst({
      where: and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)),
    });
  }

  // --- Overview / Metering Dashboard ---
  admin.get('/agents/:agentId/overview', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const agent = await assertAgentOwner(agentId, workspaceId);
    if (!agent) return c.json({ error: 'Agent not found' }, 404);

    const [
      aggRes,
      recentBookings,
      recentTickets,
      recentConversations,
      recentLeads,
      workspaceRow,
      keysCountRes,
      quota,
    ] = await Promise.all([
      pool.query(
        `SELECT
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2) AS conv_count,
          (SELECT count(*)::int FROM tickets WHERE agent_id = $1 AND workspace_id = $2 AND status = 'open') AS open_ticket_count,
          (SELECT count(*)::int FROM bookings WHERE agent_id = $1 AND workspace_id = $2 AND status = 'confirmed') AS booking_count,
          (SELECT count(*)::int FROM leads WHERE agent_id = $1 AND workspace_id = $2) AS lead_count,
          (SELECT count(*)::int FROM knowledge_sources WHERE agent_id = $1 AND workspace_id = $2) AS kb_total,
          (SELECT count(*)::int FROM knowledge_sources WHERE agent_id = $1 AND workspace_id = $2 AND status = 'ready') AS kb_ready,
          (SELECT coalesce(sum(chunk_count), 0)::int FROM knowledge_sources WHERE agent_id = $1 AND workspace_id = $2) AS kb_chunks,
          (SELECT count(*)::int FROM usage_events WHERE agent_id = $1 AND workspace_id = $2) AS usage_turns,
          (SELECT coalesce(sum(tokens_estimated), 0)::int FROM usage_events WHERE agent_id = $1 AND workspace_id = $2) AS usage_tokens,
          (SELECT coalesce(sum(input_tokens), 0)::int FROM usage_events WHERE agent_id = $1 AND workspace_id = $2) AS usage_input_tokens,
          (SELECT coalesce(sum(output_tokens), 0)::int FROM usage_events WHERE agent_id = $1 AND workspace_id = $2) AS usage_output_tokens,
          (SELECT coalesce(sum(thinking_tokens), 0)::int FROM usage_events WHERE agent_id = $1 AND workspace_id = $2) AS usage_thinking_tokens,
          (SELECT coalesce(sum(tool_calls_count), 0)::int FROM usage_events WHERE agent_id = $1 AND workspace_id = $2) AS usage_tool_calls,
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating IS NOT NULL) AS rating_count,
          (SELECT coalesce(round(avg(rating)::numeric, 1), 0)::float FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating IS NOT NULL) AS rating_avg,
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating = 1) AS rating_1,
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating = 2) AS rating_2,
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating = 3) AS rating_3,
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating = 4) AS rating_4,
          (SELECT count(*)::int FROM conversations WHERE agent_id = $1 AND workspace_id = $2 AND rating = 5) AS rating_5`,
        [agentId, workspaceId]
      ),
      db.query.bookings.findMany({
        where: and(eq(bookings.agentId, agentId), eq(bookings.workspaceId, workspaceId), eq(bookings.status, 'confirmed')),
        orderBy: [desc(bookings.startsAt)],
        limit: 5,
      }),
      db.query.tickets.findMany({
        where: and(eq(tickets.agentId, agentId), eq(tickets.workspaceId, workspaceId)),
        orderBy: [desc(tickets.createdAt)],
        limit: 5,
      }),
      db.query.conversations.findMany({
        where: and(eq(conversations.agentId, agentId), eq(conversations.workspaceId, workspaceId)),
        orderBy: [desc(conversations.updatedAt)],
        limit: 4,
      }),
      db.query.leads.findMany({
        where: and(eq(leads.agentId, agentId), eq(leads.workspaceId, workspaceId)),
        orderBy: [desc(leads.createdAt)],
        limit: 4,
      }),
      db.query.workspaces.findFirst({
        where: eq(workspaces.id, workspaceId),
        columns: {
          chatModel: true,
          embeddingModel: true,
        },
      }),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(providerKeys)
        .where(eq(providerKeys.workspaceId, workspaceId)),
      getWorkspaceQuotaSummary({ db, auth, config, workspaceId }),
    ]);

    const agg = aggRes.rows[0] ?? {};
    return c.json({
      kpis: {
        conversations: agg.conv_count ?? 0,
        openTickets: agg.open_ticket_count ?? 0,
        bookings: agg.booking_count ?? 0,
        leads: agg.lead_count ?? 0,
      },
      knowledge: {
        total: agg.kb_total ?? 0,
        ready: agg.kb_ready ?? 0,
        chunks: agg.kb_chunks ?? 0,
      },
      usage: {
        turns: agg.usage_turns ?? 0,
        tokens: agg.usage_tokens ?? 0,
        inputTokens: agg.usage_input_tokens ?? 0,
        outputTokens: agg.usage_output_tokens ?? 0,
        thinkingTokens: agg.usage_thinking_tokens ?? 0,
        toolCalls: agg.usage_tool_calls ?? 0,
      },
      ratings: {
        count: agg.rating_count ?? 0,
        average: Number(agg.rating_avg ?? 0),
        distribution: {
          1: agg.rating_1 ?? 0,
          2: agg.rating_2 ?? 0,
          3: agg.rating_3 ?? 0,
          4: agg.rating_4 ?? 0,
          5: agg.rating_5 ?? 0,
        },
      },
      quota,
      upcomingBookings: recentBookings,
      recentTickets,
      recentConversations,
      recentLeads,
      aiStatus: {
        gateway: false,
        keys: keysCountRes[0]?.count ?? 0,
        chatModel: agent.chatProviderKeyId ? agent.chatModel : (workspaceRow?.chatModel ?? agent.chatModel),
        embeddingModel: agent.embeddingProviderKeyId
          ? agent.embeddingModel
          : (workspaceRow?.embeddingModel ?? agent.embeddingModel),
      },
    });
  });

  // --- Knowledge Base (Files, URLs/Sitemap/llms.txt, Manual Text/Q&A) ---
  admin.get('/agents/:agentId/knowledge', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const isSummary = c.req.query('summary') === '1';
    const items = await db.query.knowledgeSources.findMany({
      where: and(eq(knowledgeSources.agentId, agentId), eq(knowledgeSources.workspaceId, workspaceId)),
      orderBy: [desc(knowledgeSources.createdAt)],
      ...(isSummary ? { columns: { rawContent: false } } : {}),
    });
    return c.json({ items });
  });

  admin.get('/agents/:agentId/knowledge/:sourceId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const sourceId = c.req.param('sourceId');
    if (!isUuid(agentId) || !isUuid(sourceId)) return c.json({ error: 'Source not found' }, 404);
    const item = await db.query.knowledgeSources.findFirst({
      where: and(
        eq(knowledgeSources.id, sourceId),
        eq(knowledgeSources.agentId, agentId),
        eq(knowledgeSources.workspaceId, workspaceId)
      ),
    });
    if (!item) return c.json({ error: 'Source not found' }, 404);
    return c.json({ item, source: item });
  });

  async function assertKnowledgeLimit(workspaceId: string): Promise<string | null> {
    if (await auth.isWorkspacePlus(workspaceId)) return null;
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(knowledgeSources)
      .where(eq(knowledgeSources.workspaceId, workspaceId));
    if ((row?.count ?? 0) >= FREE_PLAN_LIMITS.maxKnowledgeSources) {
      return `Free plan allows up to ${FREE_PLAN_LIMITS.maxKnowledgeSources} knowledge sources. Upgrade to Plus for unlimited knowledge.`;
    }
    return null;
  }

  async function ensureEmbeddingConfigured(agentId: string): Promise<string | null> {
    try {
      await jobs.resolveEmbeddingCredentials(agentId);
      return null;
    } catch (err) {
      return (
        (err as Error).message ||
        'No embedding provider key configured. Add an Embedding BYOK key in Account Settings.'
      );
    }
  }

  admin.post('/agents/:agentId/knowledge/text', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const embErr = await ensureEmbeddingConfigured(agentId);
    if (embErr) return c.json({ error: embErr }, 400);
    const limitErr = await assertKnowledgeLimit(workspaceId);
    if (limitErr) return c.json({ error: limitErr }, 403);
    const parsed = CreateKnowledgeTextSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    const [source] = await db
      .insert(knowledgeSources)
      .values({
        workspaceId,
        agentId,
        type: 'text',
        title: parsed.data.title,
        sourceUrl: parsed.data.sourceUrl || null,
        rawContent: parsed.data.content,
        status: 'pending',
      })
      .returning();

    await jobs.enqueueKnowledgeIngest({ sourceId: source!.id, workspaceId, agentId });
    return c.json({ item: source }, 201);
  });

  admin.post('/agents/:agentId/knowledge/url', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const embErr = await ensureEmbeddingConfigured(agentId);
    if (embErr) return c.json({ error: embErr }, 400);
    const limitErr = await assertKnowledgeLimit(workspaceId);
    if (limitErr) return c.json({ error: limitErr }, 403);
    const parsed = CreateKnowledgeUrlSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    const [source] = await db
      .insert(knowledgeSources)
      .values({
        workspaceId,
        agentId,
        type: parsed.data.crawlType,
        title: parsed.data.title || parsed.data.url,
        sourceUrl: parsed.data.url,
        syncInterval: parsed.data.syncInterval,
        maxPages: parsed.data.maxPages,
        status: 'pending',
      })
      .returning();

    await jobs.enqueueKnowledgeIngest({
      sourceId: source!.id,
      workspaceId,
      agentId,
      crawlType: parsed.data.crawlType,
      maxPages: parsed.data.maxPages,
    });
    return c.json({ item: source }, 201);
  });

  admin.post('/agents/:agentId/knowledge/upload', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const embErr = await ensureEmbeddingConfigured(agentId);
    if (embErr) return c.json({ error: embErr }, 400);
    const limitErr = await assertKnowledgeLimit(workspaceId);
    if (limitErr) return c.json({ error: limitErr }, 403);

    const body = await c.req.parseBody();
    const file = body['file'];
    if (!(file instanceof File)) {
      return c.json({ error: 'Missing file field in multipart upload' }, 400);
    }

    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      const validated = validateKnowledgeUpload(file.name, buffer);
      const storageKey = await storage.save(validated.buffer, validated.extension);
      const [source] = await db
        .insert(knowledgeSources)
        .values({
          workspaceId,
          agentId,
          type: 'file',
          title: validated.originalName,
          storageKey,
          status: 'pending',
        })
        .returning();

      await jobs.enqueueKnowledgeIngest({ sourceId: source!.id, workspaceId, agentId });
      return c.json({ item: source }, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  admin.patch('/agents/:agentId/knowledge/:sourceId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const sourceId = c.req.param('sourceId');
    if (!(await assertAgentOwner(agentId, workspaceId))) {
      return c.json({ error: 'Agent not found' }, 404);
    }
    if (!isUuid(sourceId)) {
      return c.json({ error: 'Source not found' }, 404);
    }

    const parsed = UpdateKnowledgeSourceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const { title, content, sourceUrl, syncInterval } = parsed.data;
    if (
      title === undefined &&
      content === undefined &&
      sourceUrl === undefined &&
      syncInterval === undefined
    ) {
      return c.json({ error: 'At least one field must be provided' }, 400);
    }

    const existing = await db.query.knowledgeSources.findFirst({
      where: and(
        eq(knowledgeSources.id, sourceId),
        eq(knowledgeSources.agentId, agentId),
        eq(knowledgeSources.workspaceId, workspaceId)
      ),
    });
    if (!existing) {
      return c.json({ error: 'Source not found' }, 404);
    }

    if (content !== undefined && existing.type !== 'text') {
      return c.json({ error: 'Content can only be edited for text knowledge sources' }, 400);
    }

    if (
      sourceUrl === '' &&
      (existing.type === 'url' || existing.type === 'sitemap' || existing.type === 'llms_txt')
    ) {
      return c.json({ error: 'sourceUrl cannot be empty for URL knowledge sources' }, 400);
    }

    const nextTitle = title ?? existing.title;
    const nextRawContent = content !== undefined ? content : existing.rawContent;
    const nextSourceUrl =
      sourceUrl === undefined ? existing.sourceUrl : sourceUrl === '' ? null : sourceUrl;

    const needsReingest =
      nextTitle !== existing.title ||
      nextRawContent !== existing.rawContent ||
      nextSourceUrl !== existing.sourceUrl;

    if (needsReingest) {
      const embErr = await ensureEmbeddingConfigured(agentId);
      if (embErr) return c.json({ error: embErr }, 400);
    }

    const updateSet: Partial<typeof knowledgeSources.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (title !== undefined) updateSet.title = title;
    if (content !== undefined) updateSet.rawContent = content;
    if (sourceUrl !== undefined) updateSet.sourceUrl = nextSourceUrl;
    if (syncInterval !== undefined) updateSet.syncInterval = syncInterval;
    if (needsReingest) {
      updateSet.status = 'pending';
      updateSet.errorMessage = null;
    }

    const [updated] = await db
      .update(knowledgeSources)
      .set(updateSet)
      .where(
        and(
          eq(knowledgeSources.id, existing.id),
          eq(knowledgeSources.agentId, agentId),
          eq(knowledgeSources.workspaceId, workspaceId)
        )
      )
      .returning();

    if (needsReingest && updated) {
      await jobs.enqueueKnowledgeIngest({
        sourceId: updated.id,
        workspaceId,
        agentId,
        ...(updated.type === 'url' || updated.type === 'sitemap' || updated.type === 'llms_txt'
          ? {
              crawlType: updated.type,
              allowLoopbackForTest:
                config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
            }
          : {}),
      });
    }

    return c.json({ item: updated, source: updated });
  });

  admin.post('/agents/:agentId/knowledge/:sourceId/resync', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const sourceId = c.req.param('sourceId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    if (!isUuid(sourceId)) return c.json({ error: 'Source not found' }, 404);

    const existing = await db.query.knowledgeSources.findFirst({
      where: and(
        eq(knowledgeSources.id, sourceId),
        eq(knowledgeSources.agentId, agentId),
        eq(knowledgeSources.workspaceId, workspaceId)
      ),
    });
    if (!existing) return c.json({ error: 'Source not found' }, 404);

    const embErr = await ensureEmbeddingConfigured(agentId);
    if (embErr) return c.json({ error: embErr }, 400);

    const [updated] = await db
      .update(knowledgeSources)
      .set({ status: 'pending', errorMessage: null, updatedAt: new Date() })
      .where(eq(knowledgeSources.id, existing.id))
      .returning();

    await jobs.enqueueKnowledgeIngest({
      sourceId: existing.id,
      workspaceId,
      agentId,
      ...(existing.type === 'url' || existing.type === 'sitemap' || existing.type === 'llms_txt'
        ? {
            crawlType: existing.type,
            maxPages: existing.maxPages ?? 10,
            allowLoopbackForTest:
              config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
          }
        : {}),
    });

    return c.json({ item: updated });
  });

  admin.post('/agents/:agentId/knowledge/debug', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = DebugKnowledgeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    try {
      const embeddingCreds = await jobs.resolveEmbeddingCredentials(agentId);
      const chunks = await hybridSearchKnowledge({
        pool,
        workspaceId,
        agentId,
        query: parsed.data.query,
        embeddingCreds,
        config,
        topK: parsed.data.limit,
      });
      return c.json({ query: parsed.data.query, chunks });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  admin.delete('/agents/:agentId/knowledge/:sourceId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const sourceId = c.req.param('sourceId');
    if (!isUuid(agentId) || !isUuid(sourceId)) {
      return c.json({ error: 'Source not found' }, 404);
    }
    const source = await db.query.knowledgeSources.findFirst({
      where: and(
        eq(knowledgeSources.id, sourceId),
        eq(knowledgeSources.agentId, agentId),
        eq(knowledgeSources.workspaceId, workspaceId)
      ),
    });
    if (!source) return c.json({ error: 'Source not found' }, 404);
    if (source.storageKey) {
      await storage.delete(source.storageKey).catch(() => undefined);
    }
    await db.delete(knowledgeSources).where(eq(knowledgeSources.id, source.id));
    return c.json({ ok: true });
  });

  // --- HTTP Tool Builder & Test Tool ---
  admin.get('/agents/:agentId/tools', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const rows = await db.query.tools.findMany({
      where: and(eq(tools.agentId, agentId), eq(tools.workspaceId, workspaceId)),
      orderBy: [desc(tools.createdAt)],
    });
    return c.json({
      items: rows.map(({ headersEncrypted, ...safe }) => ({
        ...safe,
        hasHeaders: Boolean(headersEncrypted),
      })),
    });
  });

  admin.post('/agents/:agentId/tools', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = CreateToolSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    const { headers, ...rest } = parsed.data;
    const headersEncrypted = Object.keys(headers).length > 0 ? crypto.encryptJson(headers) : null;
    const [created] = await db
      .insert(tools)
      .values({ workspaceId, agentId, ...rest, headersEncrypted })
      .returning();
    const { headersEncrypted: _h, ...safe } = created!;
    return c.json({ item: { ...safe, hasHeaders: Boolean(_h) } }, 201);
  });

  admin.patch('/agents/:agentId/tools/:toolId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const toolId = c.req.param('toolId');
    if (!isUuid(agentId) || !isUuid(toolId)) return c.json({ error: 'Tool not found' }, 404);
    const parsed = UpdateToolSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    const { headers, ...rest } = parsed.data;
    const patch: Record<string, unknown> = { ...rest };
    if (headers) {
      patch.headersEncrypted = Object.keys(headers).length > 0 ? crypto.encryptJson(headers) : null;
    }
    const [updated] = await db
      .update(tools)
      .set(patch)
      .where(
        and(
          eq(tools.id, toolId),
          eq(tools.agentId, agentId),
          eq(tools.workspaceId, workspaceId)
        )
      )
      .returning();
    if (!updated) return c.json({ error: 'Tool not found' }, 404);
    const { headersEncrypted: _h, ...safe } = updated;
    return c.json({ item: { ...safe, hasHeaders: Boolean(_h) } });
  });

  admin.delete('/agents/:agentId/tools/:toolId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const toolId = c.req.param('toolId');
    if (!isUuid(agentId) || !isUuid(toolId)) return c.json({ error: 'Tool not found' }, 404);
    await db
      .delete(tools)
      .where(
        and(
          eq(tools.id, toolId),
          eq(tools.agentId, agentId),
          eq(tools.workspaceId, workspaceId)
        )
      );
    return c.json({ ok: true });
  });

  admin.post('/agents/:agentId/tools/:toolId/test', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const toolId = c.req.param('toolId');
    if (!isUuid(agentId) || !isUuid(toolId)) return c.json({ error: 'Tool not found' }, 404);
    const parsed = TestToolSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);

    const toolRow = await db.query.tools.findFirst({
      where: and(
        eq(tools.id, toolId),
        eq(tools.agentId, agentId),
        eq(tools.workspaceId, workspaceId)
      ),
    });
    if (!toolRow) return c.json({ error: 'Tool not found' }, 404);

    try {
      const headers = toolRow.headersEncrypted
        ? crypto.decryptJson<Record<string, string>>(toolRow.headersEncrypted)
        : {};
      const result = await executeHttpTool({
        method: toolRow.method,
        url: toolRow.url,
        headers,
        parameters: toolRow.parameters ?? [],
        llmArgs: parsed.data.args,
        sessionClaims: parsed.data.mockSession ?? null,
        allowLoopbackForTest: config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
      });
      return c.json({ result });
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        return c.json({ error: err.message, code: 'SSRF_BLOCKED' }, 403);
      }
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  // --- MCP Servers ---
  admin.get('/agents/:agentId/mcp-servers', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const rows = await db.query.mcpServers.findMany({
      where: and(eq(mcpServers.agentId, agentId), eq(mcpServers.workspaceId, workspaceId)),
    });
    return c.json({
      items: rows.map(({ headersEncrypted, ...safe }) => ({
        ...safe,
        hasHeaders: Boolean(headersEncrypted),
      })),
    });
  });

  admin.post('/agents/:agentId/mcp-servers', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = CreateMcpServerSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    const { headers, ...rest } = parsed.data;
    const [created] = await db
      .insert(mcpServers)
      .values({
        workspaceId,
        agentId,
        ...rest,
        headersEncrypted: Object.keys(headers).length > 0 ? crypto.encryptJson(headers) : null,
      })
      .returning();
    invalidateMcpToolsCache(created!.id);
    const { headersEncrypted: _h, ...safe } = created!;
    return c.json({ item: { ...safe, hasHeaders: Boolean(_h) } }, 201);
  });

  admin.post('/agents/:agentId/mcp-servers/:serverId/discover', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const serverId = c.req.param('serverId');
    if (!isUuid(agentId) || !isUuid(serverId)) return c.json({ error: 'MCP server not found' }, 404);
    const server = await db.query.mcpServers.findFirst({
      where: and(
        eq(mcpServers.id, serverId),
        eq(mcpServers.agentId, agentId),
        eq(mcpServers.workspaceId, workspaceId)
      ),
    });
    if (!server) return c.json({ error: 'MCP server not found' }, 404);
    try {
      invalidateMcpToolsCache(server.id);
      const headers = server.headersEncrypted
        ? crypto.decryptJson<Record<string, string>>(server.headersEncrypted)
        : {};
      const remoteTools = await listRemoteMcpTools(
        server.url,
        headers,
        config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1'
      );
      return c.json({ tools: remoteTools });
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        return c.json({ error: err.message, code: 'SSRF_BLOCKED' }, 403);
      }
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  admin.delete('/agents/:agentId/mcp-servers/:serverId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const serverId = c.req.param('serverId');
    if (!isUuid(agentId) || !isUuid(serverId)) return c.json({ error: 'MCP server not found' }, 404);
    await db
      .delete(mcpServers)
      .where(
        and(
          eq(mcpServers.id, serverId),
          eq(mcpServers.agentId, agentId),
          eq(mcpServers.workspaceId, workspaceId)
        )
      );
    invalidateMcpToolsCache(serverId);
    return c.json({ ok: true });
  });

  // --- Products / Checkout Cards ---
  admin.get('/agents/:agentId/products', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const items = await db.query.products.findMany({
      where: and(eq(products.agentId, agentId), eq(products.workspaceId, workspaceId)),
      orderBy: [desc(products.createdAt)],
    });
    return c.json({ items });
  });

  admin.post('/agents/:agentId/products', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = CreateProductSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    const [created] = await db
      .insert(products)
      .values({ workspaceId, agentId, ...parsed.data, imageUrl: parsed.data.imageUrl || null })
      .returning();
    return c.json({ item: created }, 201);
  });

  admin.patch('/agents/:agentId/products/:productId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const productId = c.req.param('productId');
    if (!isUuid(agentId) || !isUuid(productId)) return c.json({ error: 'Product not found' }, 404);
    const parsed = UpdateProductSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);
    const [updated] = await db
      .update(products)
      .set(parsed.data)
      .where(
        and(
          eq(products.id, productId),
          eq(products.agentId, agentId),
          eq(products.workspaceId, workspaceId)
        )
      )
      .returning();
    if (!updated) return c.json({ error: 'Product not found' }, 404);
    return c.json({ item: updated });
  });

  admin.delete('/agents/:agentId/products/:productId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const productId = c.req.param('productId');
    if (!isUuid(agentId) || !isUuid(productId)) return c.json({ error: 'Product not found' }, 404);
    await db
      .delete(products)
      .where(
        and(
          eq(products.id, productId),
          eq(products.agentId, agentId),
          eq(products.workspaceId, workspaceId)
        )
      );
    return c.json({ ok: true });
  });

  // --- Native Schedule (Availability Rules, Blocks, Bookings) ---
  admin.get('/agents/:agentId/schedule', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const [rules, blocks, bookingRows] = await Promise.all([
      db.query.availabilityRules.findMany({
        where: and(eq(availabilityRules.agentId, agentId), eq(availabilityRules.workspaceId, workspaceId)),
      }),
      db.query.availabilityBlocks.findMany({
        where: and(eq(availabilityBlocks.agentId, agentId), eq(availabilityBlocks.workspaceId, workspaceId)),
      }),
      db.query.bookings.findMany({
        where: and(eq(bookings.agentId, agentId), eq(bookings.workspaceId, workspaceId)),
        orderBy: [desc(bookings.startsAt)],
      }),
    ]);
    return c.json({ rules, blocks, bookings: bookingRows });
  });

  admin.post('/agents/:agentId/availability-rules', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = AvailabilityRuleSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    const [created] = await db
      .insert(availabilityRules)
      .values({ workspaceId, agentId, ...parsed.data })
      .returning();
    return c.json({ item: created }, 201);
  });

  admin.delete('/agents/:agentId/availability-rules/:ruleId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const ruleId = c.req.param('ruleId');
    if (!isUuid(agentId) || !isUuid(ruleId)) return c.json({ error: 'Rule not found' }, 404);
    await db
      .delete(availabilityRules)
      .where(
        and(
          eq(availabilityRules.id, ruleId),
          eq(availabilityRules.agentId, agentId),
          eq(availabilityRules.workspaceId, workspaceId)
        )
      );
    return c.json({ ok: true });
  });

  admin.post('/agents/:agentId/availability-blocks', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = AvailabilityBlockSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);
    const [created] = await db
      .insert(availabilityBlocks)
      .values({
        workspaceId,
        agentId,
        startsAt: new Date(parsed.data.startsAt),
        endsAt: new Date(parsed.data.endsAt),
        reason: parsed.data.reason,
      })
      .returning();
    return c.json({ item: created }, 201);
  });

  admin.post('/agents/:agentId/bookings/:bookingId/cancel', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const bookingId = c.req.param('bookingId');
    if (!isUuid(agentId) || !isUuid(bookingId)) return c.json({ error: 'Booking not found' }, 404);
    await db
      .update(bookings)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(bookings.id, bookingId),
          eq(bookings.agentId, agentId),
          eq(bookings.workspaceId, workspaceId)
        )
      );
    return c.json({ ok: true });
  });

  admin.delete('/agents/:agentId/bookings/:bookingId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const bookingId = c.req.param('bookingId');
    if (!isUuid(agentId) || !isUuid(bookingId)) return c.json({ error: 'Booking not found' }, 404);
    await db
      .delete(bookings)
      .where(
        and(
          eq(bookings.id, bookingId),
          eq(bookings.agentId, agentId),
          eq(bookings.workspaceId, workspaceId)
        )
      );
    return c.json({ ok: true });
  });

  // --- Playground & Inbox ---
  admin.post('/agents/:agentId/playground/chat', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = WidgetChatRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    try {
      const result = await orchestrator.runChatTurn({
        agentId,
        workspaceId,
        ...parsed.data,
        isPlayground: true,
        allowLoopbackForTest: config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
      });
      return c.json(result);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  admin.get('/agents/:agentId/conversations', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const statusFilter = c.req.query('status');
    const rawLimit = Number(c.req.query('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 100) : 100;
    const conditions = [
      eq(conversations.agentId, agentId),
      eq(conversations.workspaceId, workspaceId),
    ];
    if (statusFilter && ['resolved_ai', 'ticket_open', 'lead_booked'].includes(statusFilter)) {
      conditions.push(eq(conversations.status, statusFilter));
    }
    const items = await db.query.conversations.findMany({
      where: and(...conditions),
      orderBy: [desc(conversations.updatedAt)],
      limit,
    });
    return c.json({ items });
  });

  admin.get('/conversations/:conversationId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const conversationId = c.req.param('conversationId');
    if (!isUuid(conversationId)) return c.json({ error: 'Conversation not found' }, 404);
    const conv = await db.query.conversations.findFirst({
      where: and(
        eq(conversations.id, conversationId),
        eq(conversations.workspaceId, workspaceId)
      ),
    });
    if (!conv) return c.json({ error: 'Conversation not found' }, 404);
    const [msgRows, traceRows, ticketRows, leadRows, bookingRows] = await Promise.all([
      db.query.messages.findMany({
        where: and(eq(messages.conversationId, conv.id), eq(messages.workspaceId, workspaceId)),
        orderBy: [messages.createdAt],
        columns: { parts: false },
      }),
      db.query.executionTraces.findMany({
        where: and(eq(executionTraces.conversationId, conv.id), eq(executionTraces.workspaceId, workspaceId)),
        orderBy: [executionTraces.createdAt],
      }),
      db.query.tickets.findMany({
        where: and(eq(tickets.conversationId, conv.id), eq(tickets.workspaceId, workspaceId)),
        orderBy: [desc(tickets.createdAt)],
      }),
      db.query.leads.findMany({
        where: and(eq(leads.conversationId, conv.id), eq(leads.workspaceId, workspaceId)),
        orderBy: [desc(leads.createdAt)],
      }),
      db.query.bookings.findMany({
        where: and(eq(bookings.conversationId, conv.id), eq(bookings.workspaceId, workspaceId)),
        orderBy: [desc(bookings.startsAt)],
      }),
    ]);
    return c.json({
      conversation: conv,
      messages: msgRows,
      traces: traceRows,
      tickets: ticketRows,
      leads: leadRows,
      bookings: bookingRows,
    });
  });

  admin.post('/conversations/:conversationId/messages', async (c) => {
    const { workspaceId, name: actorName } = c.get('authUser');
    const conversationId = c.req.param('conversationId');
    if (!isUuid(conversationId)) return c.json({ error: 'Conversation not found' }, 404);
    const parsed = HumanReplySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    const conv = await db.query.conversations.findFirst({
      where: and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)),
    });
    if (!conv) return c.json({ error: 'Conversation not found' }, 404);

    const [created] = await db
      .insert(messages)
      .values({
        workspaceId,
        conversationId: conv.id,
        role: 'human',
        content: parsed.data.content,
        senderName: actorName,
      })
      .returning();

    const nextStatus = parsed.data.resolve ? 'resolved_ai' : 'human_active';
    await db
      .update(conversations)
      .set({
        status: nextStatus,
        messageCount: conv.messageCount + 1,
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, conv.id));

    return c.json({ message: created, status: nextStatus }, 201);
  });

  // --- Data Export (CSV / JSON) ---
  function escapeCsvCell(val: unknown): string {
    const raw = val === null || val === undefined ? '' : String(val);
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (/[",\n\r]/.test(neutralized)) {
      return `"${neutralized.replace(/"/g, '""')}"`;
    }
    return neutralized;
  }

  admin.get('/agents/:agentId/export/:resource', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const resource = c.req.param('resource');
    const format = c.req.query('format') === 'json' ? 'json' : 'csv';
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);

    let rows: Array<Record<string, unknown>> = [];
    if (resource === 'leads') {
      rows = await db.query.leads.findMany({
        where: and(eq(leads.agentId, agentId), eq(leads.workspaceId, workspaceId)),
        orderBy: [desc(leads.createdAt)],
        limit: 5000,
      });
    } else if (resource === 'tickets') {
      rows = await db.query.tickets.findMany({
        where: and(eq(tickets.agentId, agentId), eq(tickets.workspaceId, workspaceId)),
        orderBy: [desc(tickets.createdAt)],
        limit: 5000,
      });
    } else if (resource === 'conversations') {
      rows = await db.query.conversations.findMany({
        where: and(eq(conversations.agentId, agentId), eq(conversations.workspaceId, workspaceId)),
        orderBy: [desc(conversations.updatedAt)],
        limit: 5000,
      });
    } else if (resource === 'bookings') {
      rows = await db.query.bookings.findMany({
        where: and(eq(bookings.agentId, agentId), eq(bookings.workspaceId, workspaceId)),
        orderBy: [desc(bookings.startsAt)],
        limit: 5000,
      });
    } else {
      return c.json({ error: 'Unsupported export resource' }, 400);
    }

    if (format === 'json') {
      c.header('Content-Disposition', `attachment; filename="${resource}-${agentId.slice(0, 8)}.json"`);
      return c.json({ resource, count: rows.length, items: rows });
    }

    const columns = rows.length > 0 ? Object.keys(rows[0]!) : ['id'];
    const lines = [columns.join(',')];
    for (const row of rows) {
      lines.push(
        columns
          .map((col) => {
            const v = row[col];
            const serialized =
              v instanceof Date ? v.toISOString() : v && typeof v === 'object' ? JSON.stringify(v) : v;
            return escapeCsvCell(serialized);
          })
          .join(',')
      );
    }
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="${resource}-${agentId.slice(0, 8)}.csv"`);
    return c.body(lines.join('\n'));
  });

  // --- Headless API Keys ---
  admin.get('/api-keys', async (c) => {
    const { workspaceId } = c.get('authUser');
    const items = await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        scopes: apiKeys.scopes,
        lastUsedAt: apiKeys.lastUsedAt,
        revokedAt: apiKeys.revokedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .where(and(eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
      .orderBy(desc(apiKeys.createdAt));
    return c.json({ items });
  });

  admin.post('/api-keys', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const parsed = CreateApiKeySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    const rawKey = `amk_${generateRandomToken(24)}`;
    const keyHash = sha256Hex(rawKey);
    const keyPrefix = rawKey.slice(0, 12);

    const [created] = await db
      .insert(apiKeys)
      .values({
        workspaceId,
        name: parsed.data.name,
        keyPrefix,
        keyHash,
        scopes: parsed.data.scopes,
      })
      .returning({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        scopes: apiKeys.scopes,
        createdAt: apiKeys.createdAt,
      });

    return c.json({ item: created, apiKeyOnce: rawKey }, 201);
  });

  admin.delete('/api-keys/:keyId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const keyId = c.req.param('keyId');
    if (!isUuid(keyId)) return c.json({ error: 'API key not found' }, 404);
    const [revoked] = await db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.workspaceId, workspaceId), isNull(apiKeys.revokedAt)))
      .returning({ id: apiKeys.id });
    if (!revoked) return c.json({ error: 'API key not found' }, 404);
    return c.json({ ok: true });
  });

  // --- Tickets & Leads ---
  admin.get('/agents/:agentId/tickets', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const rawLimit = Number(c.req.query('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 200;
    const items = await db.query.tickets.findMany({
      where: and(eq(tickets.agentId, agentId), eq(tickets.workspaceId, workspaceId)),
      orderBy: [desc(tickets.createdAt)],
      limit,
    });
    return c.json({ items });
  });

  admin.patch('/agents/:agentId/tickets/:ticketId', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const ticketId = c.req.param('ticketId');
    if (!isUuid(agentId) || !isUuid(ticketId)) return c.json({ error: 'Ticket not found' }, 404);
    const parsed = UpdateTicketSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);
    const [updated] = await db
      .update(tickets)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(
        and(
          eq(tickets.id, ticketId),
          eq(tickets.agentId, agentId),
          eq(tickets.workspaceId, workspaceId)
        )
      )
      .returning();
    if (!updated) return c.json({ error: 'Ticket not found' }, 404);
    return c.json({ item: updated });
  });

  admin.get('/agents/:agentId/leads', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const rawLimit = Number(c.req.query('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 200;
    const items = await db.query.leads.findMany({
      where: and(eq(leads.agentId, agentId), eq(leads.workspaceId, workspaceId)),
      orderBy: [desc(leads.createdAt)],
      limit,
    });
    return c.json({ items });
  });

  admin.get('/agents/:agentId/ratings', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const rawLimit = Number(c.req.query('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 200;

    const [items, summaryRes] = await Promise.all([
      db.query.conversations.findMany({
        where: and(
          eq(conversations.agentId, agentId),
          eq(conversations.workspaceId, workspaceId),
          isNotNull(conversations.rating)
        ),
        orderBy: [desc(conversations.updatedAt)],
        limit,
        columns: {
          id: true,
          status: true,
          language: true,
          pageUrl: true,
          visitorEmail: true,
          messageCount: true,
          rating: true,
          ratingComment: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      pool.query(
        `SELECT
          count(*)::int AS count,
          coalesce(round(avg(rating)::numeric, 1), 0)::float AS average,
          count(*) FILTER (WHERE rating = 1)::int AS r1,
          count(*) FILTER (WHERE rating = 2)::int AS r2,
          count(*) FILTER (WHERE rating = 3)::int AS r3,
          count(*) FILTER (WHERE rating = 4)::int AS r4,
          count(*) FILTER (WHERE rating = 5)::int AS r5
        FROM conversations
        WHERE agent_id = $1 AND workspace_id = $2 AND rating IS NOT NULL`,
        [agentId, workspaceId]
      ),
    ]);

    const row = summaryRes.rows[0] ?? {};
    return c.json({
      items,
      summary: {
        count: row.count ?? 0,
        average: Number(row.average ?? 0),
        distribution: {
          1: row.r1 ?? 0,
          2: row.r2 ?? 0,
          3: row.r3 ?? 0,
          4: row.r4 ?? 0,
          5: row.r5 ?? 0,
        },
      },
    });
  });

  // --- Outbound Webhooks ---
  admin.get('/agents/:agentId/webhooks', async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const rows = await db.query.outboundWebhooks.findMany({
      where: and(eq(outboundWebhooks.agentId, agentId), eq(outboundWebhooks.workspaceId, workspaceId)),
    });
    return c.json({
      items: rows.map(({ secretEncrypted: _s, ...safe }) => safe),
    });
  });

  admin.post('/agents/:agentId/webhooks', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = CreateWebhookSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    const [created] = await db
      .insert(outboundWebhooks)
      .values({
        workspaceId,
        agentId,
        url: parsed.data.url,
        secretEncrypted: crypto.encrypt(parsed.data.secret),
        events: parsed.data.events,
        active: parsed.data.active,
      })
      .returning();
    const { secretEncrypted: _s, ...safe } = created!;
    return c.json({ item: safe }, 201);
  });

  admin.delete('/agents/:agentId/webhooks/:webhookId', requireAdminOrOwner, async (c) => {
    const { workspaceId } = c.get('authUser');
    const agentId = c.req.param('agentId');
    const webhookId = c.req.param('webhookId');
    if (!isUuid(agentId) || !isUuid(webhookId)) return c.json({ error: 'Webhook not found' }, 404);
    await db
      .delete(outboundWebhooks)
      .where(
        and(
          eq(outboundWebhooks.id, webhookId),
          eq(outboundWebhooks.agentId, agentId),
          eq(outboundWebhooks.workspaceId, workspaceId)
        )
      );
    return c.json({ ok: true });
  });

  app.route('/api', admin);

  // =========================================================================
  // Public Widget API (Dynamic CORS Allowlist per Agent + Rate Limiting)
  // =========================================================================
  const widgetRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    trustProxy: config.trustProxy,
    keyPrefix: 'widget',
  });
  const widgetActionRateLimit = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 15,
    trustProxy: config.trustProxy,
    keyPrefix: 'widget_action',
  });

  app.use('/api/widget/:agentId/*', widgetRateLimit, async (c, next) => {
    const agentId = c.req.param('agentId');
    if (!agentId || !isUuid(agentId)) return c.json({ error: 'Agent not found' }, 404);
    const resolved = await resolveWidgetAgentAndWorkspace(agentId);
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent, workspace } = resolved;
    widgetReqContext.set(c.req.raw, resolved);

    const origin = c.req.header('origin');
    const reqHost = c.req.header('host');
    const wsDomains = Array.isArray(workspace?.allowedDomains) ? workspace.allowedDomains : [];
    const allowed = wsDomains.length > 0 ? wsDomains : (agent.allowedDomains ?? []);
    // If Origin header is sent (browser cross-origin request), strictly enforce allowlist + same-app origin
    if (origin) {
      if (!isOriginAllowed(origin, allowed) && !isSameAppOrDevOrigin(origin, config, reqHost)) {
        return c.json({ error: 'Origin not allowed for this agent' }, 403);
      }
      c.header('Access-Control-Allow-Origin', origin);
      c.header('Vary', 'Origin');
      c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      c.header('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (c.req.method === 'OPTIONS') {
      return c.body(null, 204);
    }
    return next();
  });

  async function assertWidgetConversationOwnership(
    agentId: string,
    workspaceId: string,
    conversationId: string | undefined,
    conversationToken: string | undefined
  ): Promise<{ ok: true } | { ok: false; status: 403; error: string }> {
    if (!conversationId) return { ok: true };
    if (!verifyConversationToken(conversationToken, conversationId, agentId, workspaceId)) {
      return { ok: false, status: 403, error: 'Invalid or missing conversation token' };
    }
    const existing = await db.query.conversations.findFirst({
      where: and(
        eq(conversations.id, conversationId),
        eq(conversations.agentId, agentId),
        eq(conversations.workspaceId, workspaceId)
      ),
      columns: { id: true },
    });
    if (!existing) {
      return { ok: false, status: 403, error: 'Conversation not found for this agent' };
    }
    return { ok: true };
  }

  app.get('/api/widget/:agentId/config', async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    return c.json({
      id: agent.id,
      name: agent.name,
      defaultLanguage: agent.defaultLanguage,
      welcomeMessage: agent.welcomeMessage,
      starterPrompts: agent.starterPrompts ?? [],
      primaryColor: agent.primaryColor,
      showBranding: agent.showBranding,
      requireSignedSession: agent.requireSignedSession,
      widgetConfig: {
        position: agent.widgetConfig?.position ?? 'bottom-right',
        theme: agent.widgetConfig?.theme ?? 'light',
        launcherStyle: agent.widgetConfig?.launcherStyle ?? 'icon',
        launcherIcon: agent.widgetConfig?.launcherIcon ?? 'sparkles',
        launcherLabel: agent.widgetConfig?.launcherLabel ?? '',
        cornerStyle: agent.widgetConfig?.cornerStyle ?? 'rounded',
      },
    });
  });

  app.get('/api/widget/:agentId/conversations/:conversationId', async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const conversationId = c.req.param('conversationId');
    const token = c.req.query('token') ?? c.req.header('x-conversation-token');
    if (!isUuid(conversationId)) return c.json({ error: 'Conversation not found' }, 404);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      conversationId,
      token
    );
    if (!convCheck.ok) return c.json({ error: convCheck.error }, convCheck.status);

    const conv = await db.query.conversations.findFirst({
      where: and(eq(conversations.id, conversationId), eq(conversations.agentId, agent.id)),
      columns: { id: true, status: true, rating: true, handoffRequestedAt: true },
    });
    if (!conv) return c.json({ error: 'Conversation not found' }, 404);

    const msgRows = await db.query.messages.findMany({
      where: and(eq(messages.conversationId, conv.id), eq(messages.workspaceId, agent.workspaceId)),
      orderBy: [messages.createdAt],
      columns: { id: true, role: true, content: true, parts: true, feedback: true, senderName: true, createdAt: true },
    });

    return c.json({ conversation: conv, messages: msgRows });
  });

  app.post('/api/widget/:agentId/feedback', widgetActionRateLimit, async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const parsed = WidgetFeedbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid feedback payload' }, 400);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      parsed.data.conversationId,
      parsed.data.conversationToken
    );
    if (!convCheck.ok) return c.json({ error: convCheck.error }, convCheck.status);

    if (parsed.data.messageId && parsed.data.feedback) {
      await db
        .update(messages)
        .set({ feedback: parsed.data.feedback })
        .where(
          and(
            eq(messages.id, parsed.data.messageId),
            eq(messages.conversationId, parsed.data.conversationId),
            eq(messages.workspaceId, agent.workspaceId)
          )
        );
    }

    if (parsed.data.rating !== undefined) {
      await db
        .update(conversations)
        .set({
          rating: parsed.data.rating,
          ratingComment: parsed.data.ratingComment ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(eq(conversations.id, parsed.data.conversationId), eq(conversations.workspaceId, agent.workspaceId))
        );
    }

    return c.json({ ok: true });
  });

  app.post('/api/widget/:agentId/handoff', widgetActionRateLimit, async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const parsed = WidgetHandoffSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid handoff payload' }, 400);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      parsed.data.conversationId,
      parsed.data.conversationToken
    );
    if (!convCheck.ok) return c.json({ error: convCheck.error }, convCheck.status);

    await db
      .update(conversations)
      .set({
        status: 'handoff_requested',
        handoffRequestedAt: new Date(),
        ...(parsed.data.visitorEmail ? { visitorEmail: parsed.data.visitorEmail } : {}),
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, parsed.data.conversationId));

    if (parsed.data.visitorEmail) {
      const [ticket] = await db
        .insert(tickets)
        .values({
          workspaceId: agent.workspaceId,
          agentId: agent.id,
          conversationId: parsed.data.conversationId,
          visitorEmail: parsed.data.visitorEmail,
          subject: 'Human support requested',
          summary: parsed.data.reason || 'Visitor requested human handoff from chat widget.',
          priority: 'high',
        })
        .returning();
      if (ticket) {
        await jobs.enqueueWebhookEvent({
          workspaceId: agent.workspaceId,
          agentId: agent.id,
          event: 'ticket.created',
          payload: { ticketId: ticket.id, subject: ticket.subject, priority: ticket.priority },
          allowLoopbackForTest: config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
        });
      }
    }

    return c.json({ ok: true, status: 'handoff_requested' });
  });

  app.post('/api/widget/:agentId/chat', async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent, workspace } = resolved;

    const parsed = WidgetChatRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid chat payload' }, 400);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      parsed.data.conversationId,
      parsed.data.conversationToken
    );
    if (!convCheck.ok) {
      return c.json({ error: convCheck.error }, convCheck.status);
    }

    if (!parsed.data.conversationId) {
      const quotaCheck = await checkWidgetMonthlyQuota(agent.workspaceId);
      if (!quotaCheck.allowed) {
        return c.json(
          {
            error:
              'This assistant has reached its monthly free conversation limit. Upgrade to Askmink Plus for unlimited conversations.',
            code: 'MONTHLY_CONVERSATION_LIMIT_REACHED',
            resetsAt: quotaCheck.resetsAt.toISOString(),
            used: quotaCheck.used,
            limit: quotaCheck.limit,
          },
          429
        );
      }
    }

    const accept = c.req.header('accept') ?? '';
    const allowLoopback = config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1';

    if (accept.includes('text/event-stream')) {
      return streamSSE(c, async (stream) => {
        try {
          const result = await orchestrator.runChatTurn({
            agentId: agent.id,
            workspaceId: agent.workspaceId,
            ...parsed.data,
            requireSignedSession: agent.requireSignedSession,
            allowLoopbackForTest: allowLoopback,
            prefetchedAgent: agent,
            prefetchedWorkspace: workspace,
          });
          const conversationToken = signConversationToken(
            result.conversationId,
            agent.id,
            agent.workspaceId
          );
          await stream.writeSSE({
            event: 'meta',
            data: JSON.stringify({
              conversationId: result.conversationId,
              conversationToken,
              language: result.language,
            }),
          });
          await stream.writeSSE({ event: 'text', data: JSON.stringify({ text: result.text }) });
          if (result.citations.length > 0) {
            await stream.writeSSE({ event: 'citations', data: JSON.stringify({ citations: result.citations }) });
          }
          for (const card of result.cards) {
            await stream.writeSSE({ event: 'card', data: JSON.stringify({ card }) });
          }
          await stream.writeSSE({ event: 'done', data: JSON.stringify({ messageId: result.messageId }) });
        } catch (err) {
          await stream.writeSSE({ event: 'error', data: JSON.stringify({ error: (err as Error).message }) });
        }
      });
    }

    try {
      const result = await orchestrator.runChatTurn({
        agentId: agent.id,
        workspaceId: agent.workspaceId,
        ...parsed.data,
        requireSignedSession: agent.requireSignedSession,
        allowLoopbackForTest: allowLoopback,
        prefetchedAgent: agent,
        prefetchedWorkspace: workspace,
      });
      const conversationToken = signConversationToken(
        result.conversationId,
        agent.id,
        agent.workspaceId
      );
      return c.json({
        conversationId: result.conversationId,
        conversationToken,
        messageId: result.messageId,
        language: result.language,
        text: result.text,
        citations: result.citations,
        cards: result.cards,
      });
    } catch (err) {
      if (err instanceof SessionAuthRequiredError) {
        return c.json({ error: err.message }, 401);
      }
      if (err instanceof ToolConfirmationError) {
        return c.json({ error: err.message }, 403);
      }
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.get('/api/widget/:agentId/slots', async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const slots = await getAvailableSlots({ db, agentId: agent.id, daysAhead: 7 });
    return c.json({ slots });
  });

  app.post('/api/widget/:agentId/bookings', widgetActionRateLimit, async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const parsed = CreateBookingSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      parsed.data.conversationId,
      parsed.data.conversationToken
    );
    if (!convCheck.ok) {
      return c.json({ error: convCheck.error }, convCheck.status);
    }

    if (!parsed.data.conversationId) {
      const quotaCheck = await checkWidgetMonthlyQuota(agent.workspaceId);
      if (!quotaCheck.allowed) {
        return c.json(
          {
            error:
              'This assistant has reached its monthly free conversation limit. Upgrade to Askmink Plus for unlimited conversations.',
            code: 'MONTHLY_CONVERSATION_LIMIT_REACHED',
            resetsAt: quotaCheck.resetsAt.toISOString(),
            used: quotaCheck.used,
            limit: quotaCheck.limit,
          },
          429
        );
      }
    }

    try {
      const booking = await createAtomicBooking(db, {
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        conversationId: parsed.data.conversationId,
        visitorName: parsed.data.visitorName,
        visitorEmail: parsed.data.visitorEmail,
        startsAt: new Date(parsed.data.startsAt),
        endsAt: new Date(parsed.data.endsAt),
        timezone: parsed.data.timezone,
        notes: parsed.data.notes,
      });

      const ics = generateBookingIcs({
        id: booking.id,
        agentName: agent.name,
        visitorName: booking.visitorName,
        visitorEmail: booking.visitorEmail,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        notes: booking.notes,
      });

      await Promise.all([
        jobs.enqueueWebhookEvent({
          workspaceId: agent.workspaceId,
          agentId: agent.id,
          event: 'booking.created',
          payload: {
            bookingId: booking.id,
            visitorName: booking.visitorName,
            visitorEmail: booking.visitorEmail,
            startsAt: booking.startsAt.toISOString(),
            endsAt: booking.endsAt.toISOString(),
          },
          allowLoopbackForTest: config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
        }),
        jobs.enqueueBookingEmail({
          to: booking.visitorEmail,
          subject: `Booking confirmed with ${agent.name.replace(/[\r\n]+/g, ' ')}`,
          text: `Your meeting is confirmed for ${booking.startsAt.toISOString()}.`,
          icsContent: ics,
        }),
      ]);

      const icsToken = signIcsToken(booking.id, agent.id);
      return c.json(
        {
          booking,
          icsDownloadUrl: `/api/widget/${agent.id}/bookings/${booking.id}/ics?token=${icsToken}`,
        },
        201
      );
    } catch (err) {
      if (err instanceof BookingConflictError) {
        return c.json({ error: err.message, code: 'BOOKING_CONFLICT' }, 409);
      }
      return c.json({ error: (err as Error).message }, 400);
    }
  });

  app.get('/api/widget/:agentId/bookings/:bookingId/ics', async (c) => {
    const bookingId = c.req.param('bookingId');
    if (!isUuid(bookingId)) return c.json({ error: 'Booking not found' }, 404);

    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;

    const token = c.req.query('token');
    const hasValidToken = verifyIcsToken(token, bookingId, agent.id);
    if (!hasValidToken) {
      const authUser = await auth.resolveRequestUser(c);
      if (!authUser || authUser.workspaceId !== agent.workspaceId) {
        return c.json({ error: 'Invalid or missing calendar token' }, 403);
      }
    }

    const booking = await db.query.bookings.findFirst({
      where: and(
        eq(bookings.id, bookingId),
        eq(bookings.agentId, agent.id),
        eq(bookings.workspaceId, agent.workspaceId)
      ),
    });
    if (!booking) return c.json({ error: 'Booking not found' }, 404);

    const ics = generateBookingIcs({
      id: booking.id,
      agentName: agent.name,
      visitorName: booking.visitorName,
      visitorEmail: booking.visitorEmail,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      notes: booking.notes,
    });
    c.header('Content-Type', 'text/calendar; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="askmink-booking-${booking.id.slice(0, 8)}.ics"`);
    return c.body(ics);
  });

  app.post('/api/widget/:agentId/tickets', widgetActionRateLimit, async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const parsed = CreateTicketSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      parsed.data.conversationId,
      parsed.data.conversationToken
    );
    if (!convCheck.ok) {
      return c.json({ error: convCheck.error }, convCheck.status);
    }

    if (!parsed.data.conversationId) {
      const quotaCheck = await checkWidgetMonthlyQuota(agent.workspaceId);
      if (!quotaCheck.allowed) {
        return c.json(
          {
            error:
              'This assistant has reached its monthly free conversation limit. Upgrade to Askmink Plus for unlimited conversations.',
            code: 'MONTHLY_CONVERSATION_LIMIT_REACHED',
            resetsAt: quotaCheck.resetsAt.toISOString(),
            used: quotaCheck.used,
            limit: quotaCheck.limit,
          },
          429
        );
      }
    }

    let ticketConversationId = parsed.data.conversationId ?? null;
    if (!ticketConversationId) {
      const [createdConv] = await db
        .insert(conversations)
        .values({
          workspaceId: agent.workspaceId,
          agentId: agent.id,
          visitorEmail: parsed.data.visitorEmail,
          status: 'ticket_open',
        })
        .returning({ id: conversations.id });
      ticketConversationId = createdConv?.id ?? null;
    }

    const [ticket] = await db
      .insert(tickets)
      .values({
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        conversationId: ticketConversationId,
        visitorEmail: parsed.data.visitorEmail,
        subject: parsed.data.subject,
        summary: parsed.data.summary,
        priority: parsed.data.priority,
        status: 'open',
      })
      .returning();

    await jobs.enqueueWebhookEvent({
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      event: 'ticket.created',
      payload: {
        ticketId: ticket!.id,
        visitorEmail: ticket!.visitorEmail,
        subject: ticket!.subject,
        summary: ticket!.summary,
      },
      allowLoopbackForTest: config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
    });

    return c.json({ ticket }, 201);
  });

  app.post('/api/widget/:agentId/leads', widgetActionRateLimit, async (c) => {
    const resolved =
      widgetReqContext.get(c.req.raw) ??
      (await resolveWidgetAgentAndWorkspace(c.req.param('agentId')));
    if (!resolved) return c.json({ error: 'Agent not found' }, 404);
    const { agent } = resolved;
    const parsed = CreateLeadSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);

    const convCheck = await assertWidgetConversationOwnership(
      agent.id,
      agent.workspaceId,
      parsed.data.conversationId,
      parsed.data.conversationToken
    );
    if (!convCheck.ok) {
      return c.json({ error: convCheck.error }, convCheck.status);
    }

    if (!parsed.data.conversationId) {
      const quotaCheck = await checkWidgetMonthlyQuota(agent.workspaceId);
      if (!quotaCheck.allowed) {
        return c.json(
          {
            error:
              'This assistant has reached its monthly free conversation limit. Upgrade to Askmink Plus for unlimited conversations.',
            code: 'MONTHLY_CONVERSATION_LIMIT_REACHED',
            resetsAt: quotaCheck.resetsAt.toISOString(),
            used: quotaCheck.used,
            limit: quotaCheck.limit,
          },
          429
        );
      }
    }

    let leadConversationId = parsed.data.conversationId ?? null;
    if (!leadConversationId) {
      const [createdConv] = await db
        .insert(conversations)
        .values({
          workspaceId: agent.workspaceId,
          agentId: agent.id,
          visitorEmail: parsed.data.email,
          status: 'lead_booked',
        })
        .returning({ id: conversations.id });
      leadConversationId = createdConv?.id ?? null;
    }

    const [lead] = await db
      .insert(leads)
      .values({
        workspaceId: agent.workspaceId,
        agentId: agent.id,
        conversationId: leadConversationId,
        name: parsed.data.name,
        email: parsed.data.email,
        interest: parsed.data.interest,
        metadata: parsed.data.metadata,
      })
      .returning();

    await jobs.enqueueWebhookEvent({
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      event: 'lead.captured',
      payload: { leadId: lead!.id, name: lead!.name, email: lead!.email, interest: lead!.interest },
      allowLoopbackForTest: config.nodeEnv === 'test' && c.req.header('x-test-allow-loopback') === '1',
    });

    return c.json({ lead }, 201);
  });

  // =========================================================================
  // Headless API v1 + OpenAPI 3.1 + Remote MCP Server (Bearer amk_...)
  // =========================================================================
  app.get('/api/openapi.json', (c) => {
    return c.json({
      openapi: '3.1.0',
      info: {
        title: 'Askmink Headless API',
        version: '0.1.0',
        description: 'Programmatic API & MCP Server for Askmink AI Sales and Support Agents.',
      },
      servers: [{ url: config.appUrl }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'amk_...' },
        },
      },
      security: [{ bearerAuth: [] }],
      paths: {
        '/api/v1/agents': { get: { summary: 'List workspace agents' } },
        '/api/v1/agents/{agentId}/chat': { post: { summary: 'Run a chat turn with an agent' } },
        '/api/v1/agents/{agentId}/knowledge/debug': { post: { summary: 'Debug hybrid RAG retrieval' } },
        '/api/v1/agents/{agentId}/leads': { get: { summary: 'List captured leads' } },
        '/api/v1/agents/{agentId}/tickets': { get: { summary: 'List support tickets' } },
        '/api/v1/agents/{agentId}/conversations': { get: { summary: 'List conversations' } },
        '/api/mcp': { post: { summary: 'Model Context Protocol (JSON-RPC 2.0) endpoint' } },
      },
    });
  });

  const v1 = new Hono<{ Variables: { apiKey: { keyId: string; workspaceId: string; scopes: string[] } } }>();
  v1.use('*', async (c, next) => {
    const resolved = await auth.resolveApiKey(c);
    if (!resolved) return c.json({ error: 'Unauthorized: Bearer amk_... API key required' }, 401);
    c.set('apiKey', resolved);
    return next();
  });

  v1.get('/agents', async (c) => {
    const { workspaceId, scopes } = c.get('apiKey');
    if (!scopes.includes('read')) return c.json({ error: 'Missing read scope' }, 403);
    const items = await db.query.agents.findMany({
      where: eq(agents.workspaceId, workspaceId),
      columns: { widgetJwtSecretEncrypted: false },
    });
    return c.json({ items });
  });

  v1.post('/agents/:agentId/chat', async (c) => {
    const { workspaceId, scopes } = c.get('apiKey');
    if (!scopes.includes('chat')) return c.json({ error: 'Missing chat scope' }, 403);
    const agentId = c.req.param('agentId');
    if (!isUuid(agentId)) return c.json({ error: 'Agent not found' }, 404);
    const agent = await db.query.agents.findFirst({
      where: and(eq(agents.id, agentId), eq(agents.workspaceId, workspaceId)),
    });
    if (!agent) return c.json({ error: 'Agent not found' }, 404);
    const parsed = WidgetChatRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid chat payload' }, 400);
    const result = await orchestrator.runChatTurn({
      agentId: agent.id,
      workspaceId,
      ...parsed.data,
      requireSignedSession: false,
      prefetchedAgent: agent,
    });
    return c.json({
      conversationId: result.conversationId,
      messageId: result.messageId,
      language: result.language,
      text: result.text,
      citations: result.citations,
      cards: result.cards,
    });
  });

  v1.post('/agents/:agentId/knowledge/debug', async (c) => {
    const { workspaceId, scopes } = c.get('apiKey');
    if (!scopes.includes('read')) return c.json({ error: 'Missing read scope' }, 403);
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const parsed = DebugKnowledgeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Validation failed' }, 400);
    const embeddingCreds = await jobs.resolveEmbeddingCredentials(agentId);
    const chunks = await hybridSearchKnowledge({
      pool,
      workspaceId,
      agentId,
      query: parsed.data.query,
      embeddingCreds,
      config,
      topK: parsed.data.limit,
    });
    return c.json({ query: parsed.data.query, chunks });
  });

  v1.get('/agents/:agentId/leads', async (c) => {
    const { workspaceId, scopes } = c.get('apiKey');
    if (!scopes.includes('read')) return c.json({ error: 'Missing read scope' }, 403);
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const items = await db.query.leads.findMany({
      where: and(eq(leads.agentId, agentId), eq(leads.workspaceId, workspaceId)),
      orderBy: [desc(leads.createdAt)],
      limit: 200,
    });
    return c.json({ items });
  });

  v1.get('/agents/:agentId/tickets', async (c) => {
    const { workspaceId, scopes } = c.get('apiKey');
    if (!scopes.includes('read')) return c.json({ error: 'Missing read scope' }, 403);
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const items = await db.query.tickets.findMany({
      where: and(eq(tickets.agentId, agentId), eq(tickets.workspaceId, workspaceId)),
      orderBy: [desc(tickets.createdAt)],
      limit: 200,
    });
    return c.json({ items });
  });

  v1.get('/agents/:agentId/conversations', async (c) => {
    const { workspaceId, scopes } = c.get('apiKey');
    if (!scopes.includes('read')) return c.json({ error: 'Missing read scope' }, 403);
    const agentId = c.req.param('agentId');
    if (!(await assertAgentOwner(agentId, workspaceId))) return c.json({ error: 'Agent not found' }, 404);
    const items = await db.query.conversations.findMany({
      where: and(eq(conversations.agentId, agentId), eq(conversations.workspaceId, workspaceId)),
      orderBy: [desc(conversations.updatedAt)],
      limit: 100,
    });
    return c.json({ items });
  });

  app.route('/api/v1', v1);

  app.post('/api/mcp', (c) => handleMcpJsonRpc(c, { db, pool, config, auth, jobs, orchestrator }));
  app.get('/api/mcp', (c) =>
    c.json({ name: 'askmink-mcp', transport: 'streamable-http', endpoint: `${config.appUrl}/api/mcp` })
  );
}
