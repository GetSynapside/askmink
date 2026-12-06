import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { serve } from '@hono/node-server';
import { eq, sql } from 'drizzle-orm';
import { createDb, conversations, users, workspaces } from '@askmink/db';
import { createAskminkApp, type AskminkAppContext } from '../../src/app.js';
import { AuthService } from '../../src/auth/index.js';
import { loadConfig } from '../../src/config.js';

describe('Cloud Free Plan Quotas & Limits E2E', () => {
  let ctx: AskminkAppContext;
  let apiServer: ReturnType<typeof serve>;
  let baseUrl = '';
  const createdEmails: string[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_MOCK_AI = 'true';

    const config = {
      ...loadConfig(),
      nodeEnv: 'test' as const,
      appMode: 'cloud' as const,
      host: '127.0.0.1',
      port: 0,
      aiGatewayApiKey: undefined,
      allowMockProvider: true,
      pgbossSchema: 'pgboss_test',
      clerk: {
        publishableKey: 'pk_test_cloud_quota',
        secretKey: 'sk_test_cloud_quota',
      },
    };
    ctx = await createAskminkApp(config);
    apiServer = serve({ fetch: ctx.app.fetch, hostname: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => apiServer.once('listening', resolve));
    const addr = apiServer.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    if (ctx && createdEmails.length > 0) {
      const db = createDb(ctx.pool);
      for (const email of createdEmails) {
        const u = await db.query.users.findFirst({ where: eq(users.email, email) });
        if (u) {
          await db.delete(workspaces).where(eq(workspaces.ownerId, u.id));
          await db.delete(users).where(eq(users.id, u.id));
        }
      }
    }
    apiServer?.close();
    await ctx?.close();
  });

  it('enforces 3 team slots and 500 monthly non-playground conversations in Cloud Free mode, excluding Playground', async () => {
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const ownerEmail = `cloud-owner+${tag}@example.com`;
    const member1Email = `cloud-m1+${tag}@example.com`;
    const member2Email = `cloud-m2+${tag}@example.com`;
    const member3Email = `cloud-m3+${tag}@example.com`;
    createdEmails.push(ownerEmail, member1Email, member2Email, member3Email);

    const identities = new Map<string, { sub: string; email: string; name: string }>([
      ['tok-owner', { sub: `clerk_owner_${tag}`, email: ownerEmail, name: 'Cloud Owner' }],
      ['tok-m1', { sub: `clerk_m1_${tag}`, email: member1Email, name: 'Member One' }],
      ['tok-m2', { sub: `clerk_m2_${tag}`, email: member2Email, name: 'Member Two' }],
      ['tok-m3', { sub: `clerk_m3_${tag}`, email: member3Email, name: 'Member Three' }],
    ]);

    vi.spyOn(AuthService.prototype, 'verifyClerkRequest').mockImplementation(async (c) => {
      const authHeader = c.req.header('authorization') ?? '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const id = identities.get(token);
      if (!id) return null;
      return {
        sub: id.sub,
        email: id.email,
        name: id.name,
      };
    });

    let csrfCookie = '';
    let csrfToken = '';

    async function ensureCsrf() {
      if (csrfToken && csrfCookie) return;
      const res = await fetch(`${baseUrl}/api/auth/csrf`);
      const setCookies = res.headers.getSetCookie?.() ?? [];
      const first = setCookies[0]?.split(';')[0];
      if (first) csrfCookie = first;
      const body = (await res.json()) as { csrfToken: string };
      csrfToken = body.csrfToken;
    }

    async function authedJson(
      token: string,
      path: string,
      opts: { method?: string; body?: unknown; workspaceId?: string } = {}
    ) {
      const method = opts.method ?? 'GET';
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
      };
      if (method !== 'GET' && method !== 'HEAD') {
        await ensureCsrf();
        headers['X-CSRF-Token'] = csrfToken;
        if (csrfCookie) headers['Cookie'] = csrfCookie;
      }
      if (opts.workspaceId) headers['x-workspace-id'] = opts.workspaceId;
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
      const data = await res.json().catch(() => null);
      return { status: res.status, data };
    }

    // 1. Provision Cloud Free owner & check /api/account/quota
    const meRes = await authedJson('tok-owner', '/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.data.mode).toBe('cloud');
    expect(meRes.data.isPlus).toBe(false);
    const workspaceId = meRes.data.user.workspaceId as string;

    const quota1 = await authedJson('tok-owner', '/api/account/quota');
    expect(quota1.status).toBe(200);
    expect(quota1.data.quota.plan).toBe('free');

    const wsRes1 = await authedJson('tok-owner', '/api/account/workspace');
    expect(wsRes1.status).toBe(200);
    expect(wsRes1.data.workspace.plan).toBe('free');
    const wsPatch = await authedJson('tok-owner', '/api/account/workspace', {
      method: 'PATCH',
      body: { name: 'Renamed Cloud Workspace' },
    });
    expect(wsPatch.status).toBe(200);
    expect(wsPatch.data.workspace.name).toBe('Renamed Cloud Workspace');
    expect(quota1.data.quota.conversations).toEqual({
      used: 0,
      limit: 500,
      remaining: 500,
      excludesPlayground: true,
    });
    expect(quota1.data.quota.team).toEqual({
      members: 1,
      pendingInvitations: 0,
      usedSlots: 1,
      limit: 3,
      remaining: 2,
    });
    expect(new Date(quota1.data.quota.period.resetsAt).getUTCDate()).toBe(1);

    // 2. Team 3-user limit: 2nd & 3rd slots succeed, 4th slot is rejected with 403
    const inv1 = await authedJson('tok-owner', '/api/team/invitations', {
      method: 'POST',
      body: { email: member1Email, role: 'member', expiresInDays: 7 },
    });
    expect(inv1.status).toBe(201);

    const inv2 = await authedJson('tok-owner', '/api/team/invitations', {
      method: 'POST',
      body: { email: member2Email, role: 'member', expiresInDays: 7 },
    });
    expect(inv2.status).toBe(201);

    const inv3Blocked = await authedJson('tok-owner', '/api/team/invitations', {
      method: 'POST',
      body: { email: member3Email, role: 'member', expiresInDays: 7 },
    });
    expect(inv3Blocked.status).toBe(403);
    expect(String(inv3Blocked.data.error)).toContain('3 team members');

    const quotaAfterInvites = await authedJson('tok-owner', '/api/account/quota');
    expect(quotaAfterInvites.data.quota.team.usedSlots).toBe(3);
    expect(quotaAfterInvites.data.quota.team.remaining).toBe(0);

    // Accept inv1 as member1
    const accept1 = await authedJson('tok-m1', '/api/invitations/accept', {
      method: 'POST',
      body: { token: inv1.data.token },
    });
    expect(accept1.status).toBe(200);

    // 3. Create agent (with allowMockProvider=true) & verify Playground chats DO NOT count toward 500/month
    const agentRes = await authedJson('tok-owner', '/api/agents', {
      method: 'POST',
      body: {
        name: 'Quota Test Agent',
        allowedDomains: ['http://localhost:5173'],
      },
    });
    expect(agentRes.status).toBe(201);
    const agentId = agentRes.data.item.id as string;

    const pgChat = await authedJson('tok-owner', `/api/agents/${agentId}/playground/chat`, {
      method: 'POST',
      body: { message: 'Hello from playground', pageUrl: '/' },
    });
    expect(pgChat.status).toBe(200);

    const quotaAfterPlayground = await authedJson('tok-owner', '/api/account/quota');
    expect(quotaAfterPlayground.data.quota.conversations.used).toBe(0);

    // Overview endpoint also returns workspace quota
    const overviewRes = await authedJson('tok-owner', `/api/agents/${agentId}/overview`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.data.quota.conversations.used).toBe(0);
    expect(overviewRes.data.quota.conversations.limit).toBe(500);

    // 4. Widget chat increments count (1 / 500)
    const widgetChat1 = await fetch(`${baseUrl}/api/widget/${agentId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({ message: 'Hello from widget', pageUrl: '/' }),
    });
    expect(widgetChat1.status).toBe(200);

    const quotaAfterWidget = await authedJson('tok-owner', '/api/account/quota');
    expect(quotaAfterWidget.data.quota.conversations.used).toBe(1);
    expect(quotaAfterWidget.data.quota.conversations.remaining).toBe(499);

    // 5. Seed 499 more non-playground conversations to hit 500/500
    const db = createDb(ctx.pool);
    const values = Array.from({ length: 499 }, (_, i) => ({
      id: crypto.randomUUID(),
      workspaceId,
      agentId,
      pageUrl: `/p/${i}`,
      isPlayground: false,
    }));
    await db.insert(conversations).values(values);

    const quotaAtCap = await authedJson('tok-owner', '/api/account/quota');
    expect(quotaAtCap.data.quota.conversations.used).toBe(500);
    expect(quotaAtCap.data.quota.conversations.remaining).toBe(0);

    // New widget chat must be rejected with 429
    const widgetChatBlocked = await fetch(`${baseUrl}/api/widget/${agentId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({ message: 'Should be blocked', pageUrl: '/' }),
    });
    expect(widgetChatBlocked.status).toBe(429);
    const blockedBody = await widgetChatBlocked.json();
    expect(blockedBody.code).toBe('MONTHLY_CONVERSATION_LIMIT_REACHED');

    // Playground must STILL work at 500/500!
    const pgChatAtCap = await authedJson('tok-owner', `/api/agents/${agentId}/playground/chat`, {
      method: 'POST',
      body: { message: 'Playground still works at cap', pageUrl: '/' },
    });
    expect(pgChatAtCap.status).toBe(200);

    // 6. Upgrading owner to Plus unlocks unlimited team & conversations
    await db
      .update(users)
      .set({ isPlus: true })
      .where(sql`email = ${ownerEmail}`);

    const quotaPlus = await authedJson('tok-owner', '/api/account/quota');
    expect(quotaPlus.status).toBe(200);
    expect(quotaPlus.data.quota.plan).toBe('plus');
    expect(quotaPlus.data.quota.conversations.limit).toBeNull();
    expect(quotaPlus.data.quota.team.limit).toBeNull();

    const inv3Allowed = await authedJson('tok-owner', '/api/team/invitations', {
      method: 'POST',
      body: { email: member3Email, role: 'member', expiresInDays: 7 },
    });
    expect(inv3Allowed.status).toBe(201);

    const widgetChatPlus = await fetch(`${baseUrl}/api/widget/${agentId}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({ message: 'Now unlimited on Plus', pageUrl: '/' }),
    });
    expect(widgetChatPlus.status).toBe(200);
  });
});
