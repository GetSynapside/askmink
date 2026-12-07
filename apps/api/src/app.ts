import cryptoNode from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import type { Pool } from 'pg';
import { createDb, createPool, runMigrations } from '@askmink/db';
import type { AppConfig } from './config.js';
import { CryptoService } from './crypto/encryption.js';
import { AuthService } from './auth/index.js';
import { createStorageAdapter } from './storage/index.js';
import { JobRunner } from './jobs/index.js';
import { AgentOrchestrator } from './ai/orchestrator.js';
import { csrfMiddleware, securityHeadersMiddleware } from './security/middleware.js';
import { registerRoutes } from './routes/index.js';

export interface AskminkAppContext {
  app: Hono;
  pool: Pool;
  jobs: JobRunner;
  close: () => Promise<void>;
}

export async function createAskminkApp(config: AppConfig): Promise<AskminkAppContext> {
  const pool = createPool(config.databaseUrl);
  await runMigrations(pool);
  const db = createDb(pool);

  const crypto = new CryptoService(config.encryptionKeyHex);
  const auth = new AuthService(db, config);
  const storage = createStorageAdapter(config.storageDriver, config.uploadDir);
  const jobs = new JobRunner(db, pool, crypto, storage, config);
  await jobs.start();

  const orchestrator = new AgentOrchestrator(db, pool, crypto, jobs, config);

  const app = new Hono();

  // Global security headers
  app.use('*', securityHeadersMiddleware(config));

  // Compress API JSON payloads and static assets (skip SSE streams)
  const gzipMiddleware = compress();
  app.use('*', async (c, next) => {
    if ((c.req.header('accept') ?? '').includes('text/event-stream')) {
      return next();
    }
    return gzipMiddleware(c, next);
  });

  // Strict CORS for Admin SPA (never wildcard *; dev Vite origins only outside production)
  // Widget API (/api/widget/*) enforces per-agent allowedDomains CORS in routes/index.ts.
  const isProd = config.nodeEnv === 'production';
  const configuredCorsOrigins = config.corsOrigin
    ? config.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const allowedAdminOrigins = new Set(
    [
      config.appUrl,
      ...configuredCorsOrigins,
      ...(!isProd ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : []),
    ].filter(Boolean)
  );
  const adminCors = cors({
    origin: (origin) => (origin && allowedAdminOrigins.has(origin) ? origin : ''),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'X-CSRF-Token', 'Authorization', 'X-Workspace-Id'],
  });
  app.use('/api/*', async (c, next) => {
    if (c.req.path.startsWith('/api/widget/')) {
      return next();
    }
    return adminCors(c, next);
  });

  // Body size limits before parsing JSON or multipart payloads (prevents OOM DoS)
  const uploadBodyLimit = bodyLimit({
    maxSize: 11 * 1024 * 1024,
    onError: (c) => c.json({ error: 'Upload payload exceeds maximum allowed size' }, 413),
  });
  const apiBodyLimit = bodyLimit({
    maxSize: 2 * 1024 * 1024,
    onError: (c) => c.json({ error: 'Request payload too large' }, 413),
  });
  app.use('/api/*', async (c, next) => {
    if (c.req.path.endsWith('/knowledge/upload')) {
      return uploadBodyLimit(c, next);
    }
    return apiBodyLimit(c, next);
  });

  // CSRF protection on all state-changing routes (excluding /api/widget/*)
  app.use('/api/*', csrfMiddleware(config));

  // Generic error handler — never expose SQL errors or stack traces to clients
  app.onError((err, c) => {
    console.error('[api:error]', err.message);
    return c.json({ error: 'Internal server error' }, 500);
  });

  registerRoutes(app, { db, pool, config, auth, crypto, storage, jobs, orchestrator });

  // Serve compiled widget bundle (/widget.js) with in-memory + ETag caching and permissive GET CORS
  const widgetDistCandidates = [
    path.resolve(process.cwd(), 'apps/api/public/widget/widget.js'),
    path.resolve(process.cwd(), 'public/widget/widget.js'),
    path.resolve(process.cwd(), '../widget/dist/widget.js'),
    path.resolve(process.cwd(), 'apps/widget/dist/widget.js'),
  ];
  let widgetCache: { filePath: string; mtimeMs: number; body: Uint8Array<ArrayBuffer>; etag: string } | null = null;
  const computeEtag = (buf: Uint8Array) =>
    `"${cryptoNode.createHash('sha256').update(buf).digest('hex').slice(0, 16)}"`;

  app.get('/widget.js', async (c) => {
    const found = widgetCache?.filePath ?? widgetDistCandidates.find((p) => fs.existsSync(p));
    if (!found) {
      return c.text('// widget.js not built yet. Run pnpm build.', 404);
    }
    if (!widgetCache || !isProd) {
      const stat = await fsp.stat(found).catch(() => null);
      if (!stat || !stat.isFile()) {
        widgetCache = null;
        return c.text('// widget.js not built yet. Run pnpm build.', 404);
      }
      if (!widgetCache || widgetCache.mtimeMs !== stat.mtimeMs) {
        const raw = await fsp.readFile(found);
        const body = new Uint8Array(raw);
        widgetCache = { filePath: found, mtimeMs: stat.mtimeMs, body, etag: computeEtag(body) };
      }
    }

    c.header('Content-Type', 'application/javascript; charset=utf-8');
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Cross-Origin-Resource-Policy', 'cross-origin');
    c.header(
      'Cache-Control',
      isProd ? 'public, max-age=300, stale-while-revalidate=3600' : 'no-cache'
    );
    c.header('ETag', widgetCache.etag);
    if (c.req.header('if-none-match') === widgetCache.etag) {
      return c.body(null, 304);
    }
    return c.body(widgetCache.body);
  });

  // Serve built Admin SPA in production with async I/O + in-memory ETag asset cache
  const webDistDir = [
    path.resolve(process.cwd(), 'apps/api/public/web'),
    path.resolve(process.cwd(), 'public/web'),
    path.resolve(process.cwd(), '../web/dist'),
  ].find((d) => fs.existsSync(path.join(d, 'index.html')));

  if (webDistDir) {
    const spaAssetCache = new Map<string, { body: Uint8Array<ArrayBuffer>; etag: string; contentType: string; isAsset: boolean; isHtml: boolean }>();
    const mimeMap: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.webp': 'image/webp',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.txt': 'text/plain; charset=utf-8',
      '.json': 'application/json',
    };

    app.get('*', async (c) => {
      if (c.req.path.startsWith('/api/')) {
        return c.json({ error: 'Not found' }, 404);
      }
      const reqRel = c.req.path === '/' ? 'index.html' : c.req.path.replace(/^\/+/, '');
      const hasDotSegment = reqRel.split('/').some((seg) => seg.startsWith('.'));
      const resolved = path.resolve(webDistDir, reqRel);
      let target = path.join(webDistDir, 'index.html');
      let isStaticFile = false;

      if (!hasDotSegment && !reqRel.endsWith('.map') && resolved.startsWith(webDistDir + path.sep)) {
        if (isProd && spaAssetCache.has(resolved)) {
          target = resolved;
          isStaticFile = true;
        } else {
          const st = await fsp.stat(resolved).catch(() => null);
          if (st?.isFile()) {
            target = resolved;
            isStaticFile = true;
          }
        }
      }

      let cached = isProd ? spaAssetCache.get(target) : undefined;
      if (!cached) {
        const raw = await fsp.readFile(target);
        const body = new Uint8Array(raw);
        const ext = path.extname(target);
        cached = {
          body,
          etag: computeEtag(body),
          contentType: mimeMap[ext] ?? 'application/octet-stream',
          isAsset: isStaticFile && reqRel.startsWith('assets/'),
          isHtml: ext === '.html',
        };
        if (isProd && spaAssetCache.size < 200) {
          spaAssetCache.set(target, cached);
        }
      }

      c.header('Content-Type', cached.contentType);
      c.header('ETag', cached.etag);
      if (cached.isAsset) {
        c.header('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (cached.isHtml) {
        c.header('Cache-Control', 'no-cache');
      }
      if (c.req.header('if-none-match') === cached.etag) {
        return c.body(null, 304);
      }
      return c.body(cached.body);
    });
  }

  return {
    app,
    pool,
    jobs,
    close: async () => {
      await jobs.stop();
      await pool.end();
    },
  };
}
