import type { Context, MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import { getConnInfo } from '@hono/node-server/conninfo';
import crypto from 'node:crypto';
import type { AppConfig } from '../config.js';
import { verifyHmacSha256 } from '../crypto/encryption.js';

export const CSRF_HEADER_NAME = 'x-csrf-token';

export function getCsrfCookieName(isSecure: boolean): string {
  return isSecure ? '__Host-askmink_csrf' : 'askmink_csrf';
}

function buildAdminCsp(config?: AppConfig): string {
  if (config?.appMode === 'cloud' && config.clerk?.frontendApi) {
    const clerkOrigin = `https://${config.clerk.frontendApi}`;
    return [
      "default-src 'self'",
      `script-src 'self' ${clerkOrigin} https://challenges.cloudflare.com`,
      "style-src 'self' 'unsafe-inline'",
      `img-src 'self' data: https: https://img.clerk.com ${clerkOrigin}`,
      `connect-src 'self' ${clerkOrigin} https://clerk-telemetry.com`,
      `frame-src 'self' ${clerkOrigin} https://challenges.cloudflare.com`,
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; ') + ';';
  }
  return "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self';";
}

export function securityHeadersMiddleware(config?: AppConfig): MiddlewareHandler {
  const csp = buildAdminCsp(config);
  const isHttpsProd = Boolean(
    config?.nodeEnv === 'production' && config?.appUrl.startsWith('https://')
  );
  return async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (isHttpsProd) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Widget static bundle may be embedded from authorized domains; admin panel denies framing
    if (!c.req.path.startsWith('/widget') && !c.req.path.startsWith('/api/widget')) {
      c.header('X-Frame-Options', 'DENY');
      c.header('Content-Security-Policy', csp);
    }
    if (c.req.path.startsWith('/api/')) {
      c.header('Cache-Control', 'no-store');
    }
  };
}

// HMAC-signed Double Submit Cookie CSRF verification for all state-changing requests
export function csrfMiddleware(config: Pick<AppConfig, 'appUrl' | 'nodeEnv' | 'sessionSecret'>): MiddlewareHandler {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  const isSecure = config.appUrl.startsWith('https://') && config.nodeEnv === 'production';
  const cookieName = getCsrfCookieName(isSecure);

  return async (c, next) => {
    if (safeMethods.has(c.req.method)) {
      return next();
    }
    // Public widget endpoints use Origin allowlist + visitor/signature tokens + rate limiting
    // Headless API v1 and MCP endpoints use Bearer API keys (no session cookies)
    if (
      c.req.path.startsWith('/api/widget/') ||
      c.req.path.startsWith('/api/v1/') ||
      c.req.path === '/api/mcp'
    ) {
      return next();
    }

    const cookieToken = getCookie(c, cookieName);
    const headerToken = c.req.header(CSRF_HEADER_NAME);
    if (!cookieToken || !headerToken) {
      return c.json({ error: 'Invalid or missing CSRF token' }, 403);
    }
    const a = Buffer.from(cookieToken);
    const b = Buffer.from(headerToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return c.json({ error: 'Invalid or missing CSRF token' }, 403);
    }

    // Verify server HMAC signature to prevent cookie-fixation forgery across subdomains
    const dotIdx = cookieToken.indexOf('.');
    if (dotIdx <= 0) {
      return c.json({ error: 'Invalid or missing CSRF token' }, 403);
    }
    const nonce = cookieToken.slice(0, dotIdx);
    const sig = cookieToken.slice(dotIdx + 1);
    if (!verifyHmacSha256(config.sessionSecret, `csrf:${nonce}`, sig)) {
      return c.json({ error: 'Invalid or missing CSRF token' }, 403);
    }
    return next();
  };
}

export function resolveClientIp(c: Context, trustProxy = false): string {
  if (trustProxy) {
    const xff = c.req.header('x-forwarded-for');
    if (xff) {
      const parts = xff
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      // Rightmost entry is added by the immediate trusted reverse proxy
      const last = parts[parts.length - 1];
      if (last) return last;
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) return realIp;
  }
  try {
    const info = getConnInfo(c);
    if (info.remote.address) return info.remote.address;
  } catch {
    // Context may lack socket info in synthetic test requests
  }
  return 'unknown';
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  trustProxy?: boolean;
  keyPrefix?: string;
  keyFn?: (c: Context) => string;
}): MiddlewareHandler {
  const buckets = new Map<string, RateBucket>();
  const MAX_BUCKETS = 50_000;

  return async (c, next) => {
    const now = Date.now();
    const clientIp = resolveClientIp(c, options.trustProxy);
    const scope = options.keyPrefix ?? c.req.path;
    const key = options.keyFn ? options.keyFn(c) : `${clientIp}:${scope}`;

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (buckets.size >= MAX_BUCKETS) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
        // Evict oldest entries if still full under active flood
        while (buckets.size >= MAX_BUCKETS) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey === undefined) break;
          buckets.delete(oldestKey);
        }
      }
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    } else {
      existing.count += 1;
      if (existing.count > options.maxRequests) {
        c.header('Retry-After', String(Math.ceil((existing.resetAt - now) / 1000)));
        return c.json({ error: 'Rate limit exceeded. Please try again later.' }, 429);
      }
    }
    return next();
  };
}
