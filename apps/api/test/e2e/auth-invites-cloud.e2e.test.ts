import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serve } from '@hono/node-server';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createAskminkApp, type AskminkAppContext } from '../../src/app.js';
import { extractClerkFrontendApi, loadConfig } from '../../src/config.js';

interface TestClient {
  cookies: Map<string, string>;
  csrfToken: string;
  bearerToken?: string;
  workspaceId?: string;
  fetchJson: (
    urlPath: string,
    opts?: { method?: string; body?: unknown; headers?: Record<string, string> }
  ) => Promise<{ status: number; data: any; headers: Headers }>;
}

function createTestClient(baseUrl: string): TestClient {
  const cookies = new Map<string, string>();
  let csrfToken = '';

  function captureCookies(res: Response) {
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const sc of setCookies) {
      const [pair] = sc.split(';');
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      if (value === '') cookies.delete(name);
      else cookies.set(name, value);
    }
  }

  function cookieHeader(): string {
    return Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  async function ensureCsrf() {
    if (csrfToken) return;
    const res = await fetch(`${baseUrl}/api/auth/csrf`);
    captureCookies(res);
    const body = (await res.json()) as { csrfToken: string };
    csrfToken = body.csrfToken;
  }

  const client: TestClient = {
    cookies,
    get csrfToken() {
      return csrfToken;
    },
    async fetchJson(urlPath, opts = {}) {
      const method = opts.method ?? 'GET';
      const headers: Record<string, string> = { ...(opts.headers ?? {}) };
      if (method !== 'GET' && method !== 'HEAD') {
        await ensureCsrf();
        headers['X-CSRF-Token'] = csrfToken;
      }
      if (client.bearerToken && !headers['Authorization']) {
        headers['Authorization'] = `Bearer ${client.bearerToken}`;
      }
      if (client.workspaceId && !headers['X-Workspace-Id']) {
        headers['X-Workspace-Id'] = client.workspaceId;
      }
      const ck = cookieHeader();
      if (ck) headers['Cookie'] = ck;

      let body: BodyInit | undefined;
      if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(opts.body);
      }

      const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body });
      captureCookies(res);
      const text = await res.text();
      let data: any = text;
      try {
        data = JSON.parse(text);
      } catch {
        // non-JSON
      }
      return { status: res.status, data, headers: res.headers };
    },
  };
  return client;
}

function uniqueSuffix(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe('Dual-Mode Auth: Closed Self-Hosted Signup, One-Time Invitations, RBAC & Clerk Cloud Multi-Tenancy', () => {
  let selfCtx: AskminkAppContext;
  let selfServer: ReturnType<typeof serve>;
  let selfBaseUrl = '';

  let cloudCtx: AskminkAppContext;
  let cloudServer: ReturnType<typeof serve>;
  let cloudBaseUrl = '';

  let jwksServer: http.Server;
  let jwksUrl = '';
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  const mockIssuer = 'https://mock-clerk.accounts.dev';
  const mockPublishableKey = `pk_test_${Buffer.from('mock-clerk.accounts.dev$').toString('base64')}`;

  async function signMockClerkJwt(claims: { sub: string; email: string; name: string }): Promise<string> {
    return new SignJWT({ email: claims.email, name: claims.name })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-clerk-kid' })
      .setIssuer(mockIssuer)
      .setSubject(claims.sub)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
  }

  beforeAll(async () => {
    const kp = await generateKeyPair('RS256');
    privateKey = kp.privateKey;
    const publicJwk = await exportJWK(kp.publicKey);
    publicJwk.kid = 'test-clerk-kid';
    publicJwk.alg = 'RS256';
    publicJwk.use = 'sig';

    jwksServer = http.createServer((req, res) => {
      if (req.url === '/.well-known/jwks.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ keys: [publicJwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
    const jwksAddr = jwksServer.address() as { port: number };
    jwksUrl = `http://127.0.0.1:${jwksAddr.port}/.well-known/jwks.json`;

    const baseCfg = loadConfig();

    // Self-hosted instance with strict closed registration after 1st user
    selfCtx = await createAskminkApp({
      ...baseCfg,
      appMode: 'self-hosted',
      nodeEnv: 'test',
      host: '127.0.0.1',
      port: 0,
      aiGatewayApiKey: undefined,
      allowMockProvider: true,
      allowMultiSignupInTest: false,
      pgbossSchema: 'pgboss_auth_self_test',
    });
    selfServer = serve({ fetch: selfCtx.app.fetch, hostname: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => selfServer.once('listening', resolve));
    const selfAddr = selfServer.address() as { port: number };
    selfBaseUrl = `http://127.0.0.1:${selfAddr.port}`;

    // Cloud instance with Clerk JWT verification via local mock JWKS on 127.0.0.1
    cloudCtx = await createAskminkApp({
      ...baseCfg,
      appMode: 'cloud',
      nodeEnv: 'test',
      host: '127.0.0.1',
      port: 0,
      aiGatewayApiKey: undefined,
      allowMockProvider: true,
      clerk: {
        publishableKey: mockPublishableKey,
        frontendApi: extractClerkFrontendApi(mockPublishableKey),
        jwksUrl,
        issuer: mockIssuer,
      },
      pgbossSchema: 'pgboss_auth_cloud_test',
    });
    cloudServer = serve({ fetch: cloudCtx.app.fetch, hostname: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => cloudServer.once('listening', resolve));
    const cloudAddr = cloudServer.address() as { port: number };
    cloudBaseUrl = `http://127.0.0.1:${cloudAddr.port}`;
  }, 30_000);

  afterAll(async () => {
    selfServer?.close();
    cloudServer?.close();
    jwksServer?.close();
    await selfCtx?.close();
    await cloudCtx?.close();
  });

  it('Self-Hosted: closes public signup after first user, enforces one-time invitations, RBAC, and immediate session invalidation', async () => {
    const suffix = uniqueSuffix();
    const owner = createTestClient(selfBaseUrl);
    const outsider = createTestClient(selfBaseUrl);
    const invited = createTestClient(selfBaseUrl);

    // Ensure at least one owner exists (first-run bootstrap or login via existing owner if DB already populated)
    const sessionBefore = await owner.fetchJson('/api/auth/session');
    expect(sessionBefore.status).toBe(200);
    expect(sessionBefore.data.mode).toBe('self-hosted');
    expect(sessionBefore.data.clerkPublishableKey).toBeNull();

    // Create a clean owner directly via DB-free bootstrap if DB was empty, or via temporary bootstrap check
    if (sessionBefore.data.registrationOpen) {
      const firstSignup = await owner.fetchJson('/api/auth/signup', {
        method: 'POST',
        body: {
          name: 'Initial Admin',
          email: `initial-${suffix}@example.com`,
          password: 'StrongPassword#1234',
          workspaceName: 'SelfHosted HQ',
        },
      });
      expect(firstSignup.status).toBe(201);
    } else {
      // Seed an owner for this test workspace directly in DB via pool so we can test invite & RBAC cleanly
      const ownerEmail = `owner-${suffix}@example.com`;
      const { hashPassword } = await import('../../src/crypto/encryption.js');
      const pwHash = await hashPassword('StrongPassword#1234');
      const userRes = await selfCtx.pool.query(
        `INSERT INTO users (email, name, password_hash, auth_provider) VALUES ($1, $2, $3, 'local') RETURNING id`,
        [ownerEmail, 'Owner User', pwHash]
      );
      const userId = userRes.rows[0].id;
      const wsRes = await selfCtx.pool.query(
        `INSERT INTO workspaces (name, owner_id) VALUES ($1, $2) RETURNING id`,
        ['SelfHosted HQ', userId]
      );
      await selfCtx.pool.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
        [wsRes.rows[0].id, userId]
      );
      const loginRes = await owner.fetchJson('/api/auth/login', {
        method: 'POST',
        body: { email: ownerEmail, password: 'StrongPassword#1234' },
      });
      expect(loginRes.status).toBe(200);
    }

    // Public signup MUST now be closed
    const sessionAfter = await outsider.fetchJson('/api/auth/session');
    expect(sessionAfter.data.registrationOpen).toBe(false);

    const blockedSignup = await outsider.fetchJson('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Uninvited User',
        email: `uninvited-${suffix}@example.com`,
        password: 'StrongPassword#1234',
      },
    });
    expect(blockedSignup.status).toBe(403);
    expect(blockedSignup.data.code).toBe('REGISTRATION_CLOSED');

    // Owner creates an email-restricted one-time invite
    const targetEmail = `member-${suffix}@example.com`;
    const createInv = await owner.fetchJson('/api/team/invitations', {
      method: 'POST',
      body: { email: targetEmail, role: 'member', expiresInDays: 7 },
    });
    expect(createInv.status).toBe(201);
    expect(createInv.data.inviteUrl).toContain(`/invite/${createInv.data.token}`);
    const inviteToken = createInv.data.token as string;

    // Preview returns valid workspace metadata
    const preview = await invited.fetchJson('/api/invitations/preview', {
      method: 'POST',
      body: { token: inviteToken },
    });
    expect(preview.status).toBe(200);
    expect(preview.data.valid).toBe(true);
    expect(preview.data.role).toBe('member');
    expect(preview.data.emailRestricted).toBe(true);

    // Wrong email must be rejected without consuming the token
    const wrongEmailAccept = await invited.fetchJson('/api/invitations/accept', {
      method: 'POST',
      body: {
        token: inviteToken,
        name: 'Wrong Person',
        email: `wrong-${suffix}@example.com`,
        password: 'StrongPassword#1234',
      },
    });
    expect(wrongEmailAccept.status).toBe(403);

    // Correct email accepts the invite
    const acceptRes = await invited.fetchJson('/api/invitations/accept', {
      method: 'POST',
      body: {
        token: inviteToken,
        name: 'Invited Member',
        email: targetEmail,
        password: 'StrongPassword#1234',
      },
    });
    expect(acceptRes.status).toBe(201);
    expect(acceptRes.data.user.role).toBe('member');
    const invitedUserId = acceptRes.data.user.userId as string;

    // Reusing the same one-time invite token MUST fail (410 Gone)
    const reuseRes = await outsider.fetchJson('/api/invitations/accept', {
      method: 'POST',
      body: {
        token: inviteToken,
        name: 'Replay Attacker',
        email: targetEmail,
        password: 'StrongPassword#1234',
      },
    });
    expect(reuseRes.status).toBe(410);

    // RBAC: member cannot create invitations or update global settings
    const memberCreateInv = await invited.fetchJson('/api/team/invitations', {
      method: 'POST',
      body: { role: 'member' },
    });
    expect(memberCreateInv.status).toBe(403);

    const memberPatchSettings = await invited.fetchJson('/api/account/settings', {
      method: 'PATCH',
      body: { allowedDomains: ['https://evil.example'] },
    });
    expect(memberPatchSettings.status).toBe(403);

    // Owner creates and revokes an open invitation
    const openInv = await owner.fetchJson('/api/team/invitations', {
      method: 'POST',
      body: { role: 'member' },
    });
    expect(openInv.status).toBe(201);
    const revokeRes = await owner.fetchJson(`/api/team/invitations/${openInv.data.invitation.id}`, {
      method: 'DELETE',
    });
    expect(revokeRes.status).toBe(200);
    const revokedPreview = await outsider.fetchJson('/api/invitations/preview', {
      method: 'POST',
      body: { token: openInv.data.token },
    });
    expect(revokedPreview.data.valid).toBe(false);
    expect(revokedPreview.data.reason).toBe('revoked');

    // Owner removes member -> member's active session is immediately invalidated
    const memberMeBefore = await invited.fetchJson('/api/auth/me');
    expect(memberMeBefore.status).toBe(200);

    const removeRes = await owner.fetchJson(`/api/team/members/${invitedUserId}`, {
      method: 'DELETE',
    });
    expect(removeRes.status).toBe(200);

    const memberMeAfter = await invited.fetchJson('/api/auth/me');
    expect(memberMeAfter.status).toBe(401);
  });

  it('Cloud (Clerk): disables local auth, isolates tenants per user, blocks cross-tenant X-Workspace-Id spoofing, and supports one-time cross-tenant invitations', async () => {
    const suffix = uniqueSuffix();
    const userA = createTestClient(cloudBaseUrl);
    const userB = createTestClient(cloudBaseUrl);

    // Verify Cloud CSP allows exact Clerk frontend API origin and disables local signup/login
    const sessionAnon = await userA.fetchJson('/api/auth/session');
    expect(sessionAnon.status).toBe(200);
    expect(sessionAnon.data.mode).toBe('cloud');
    expect(sessionAnon.data.clerkPublishableKey).toBe(mockPublishableKey);
    expect(sessionAnon.headers.get('content-security-policy')).toContain(
      'https://mock-clerk.accounts.dev'
    );

    const localSignupBlocked = await userA.fetchJson('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Local Blocked',
        email: `blocked-${suffix}@example.com`,
        password: 'StrongPassword#1234',
      },
    });
    expect(localSignupBlocked.status).toBe(403);

    const localLoginBlocked = await userA.fetchJson('/api/auth/login', {
      method: 'POST',
      body: { email: `blocked-${suffix}@example.com`, password: 'StrongPassword#1234' },
    });
    expect(localLoginBlocked.status).toBe(403);

    // Authenticate Clerk User A & User B with RS256 JWTs
    userA.bearerToken = await signMockClerkJwt({
      sub: `user_clerk_a_${suffix}`,
      email: `clerk-a-${suffix}@example.com`,
      name: 'Clerk Alice',
    });
    userB.bearerToken = await signMockClerkJwt({
      sub: `user_clerk_b_${suffix}`,
      email: `clerk-b-${suffix}@example.com`,
      name: 'Clerk Bob',
    });

    const meA = await userA.fetchJson('/api/auth/me');
    const meB = await userB.fetchJson('/api/auth/me');
    expect(meA.status).toBe(200);
    expect(meB.status).toBe(200);
    const wsA = meA.data.user.workspaceId as string;
    const wsB = meB.data.user.workspaceId as string;
    expect(wsA).not.toBe(wsB);

    // User A creates an agent in Tenant A
    const createAgentA = await userA.fetchJson('/api/agents', {
      method: 'POST',
      body: { name: 'Tenant A Agent' },
    });
    expect(createAgentA.status).toBe(201);

    // User B tries to spoof X-Workspace-Id = wsA -> MUST fail closed (401)
    const spoofRes = await userB.fetchJson('/api/agents', {
      headers: { 'X-Workspace-Id': wsA },
    });
    expect(spoofRes.status).toBe(401);

    // User A generates an open one-time invite link for Tenant A
    const inviteRes = await userA.fetchJson('/api/team/invitations', {
      method: 'POST',
      body: { role: 'member' },
    });
    expect(inviteRes.status).toBe(201);
    const token = inviteRes.data.token as string;

    // User B accepts the invite into Tenant A
    const acceptB = await userB.fetchJson('/api/invitations/accept', {
      method: 'POST',
      body: { token },
    });
    expect(acceptB.status).toBe(200);
    expect(acceptB.data.user.workspaceId).toBe(wsA);
    expect(acceptB.data.workspaces.length).toBeGreaterThanOrEqual(2);

    // Now User B can legitimately access Tenant A's agents via X-Workspace-Id = wsA
    userB.workspaceId = wsA;
    const agentsInA = await userB.fetchJson('/api/agents');
    expect(agentsInA.status).toBe(200);
    expect(agentsInA.data.items.some((a: any) => a.name === 'Tenant A Agent')).toBe(true);

    // Reusing the same invite link fails
    const userC = createTestClient(cloudBaseUrl);
    userC.bearerToken = await signMockClerkJwt({
      sub: `user_clerk_c_${suffix}`,
      email: `clerk-c-${suffix}@example.com`,
      name: 'Clerk Charlie',
    });
    const replayC = await userC.fetchJson('/api/invitations/accept', {
      method: 'POST',
      body: { token },
    });
    expect(replayC.status).toBe(410);
  });
});
