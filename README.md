# Askmink (*by Synapside*)

Open-core, self-hostable embedded AI agent for **Sales** and **Technical Support** with Hybrid RAG (`pgvector` multi-dimension + `tsvector` RRF), Generative UI, No-Code HTTP Tool Builder (with immutable JWT `{{session.*}}` claims & Human-in-the-Loop confirmation), Remote MCP client, Native Scheduler (`.ics`), and a `< 10 KB` gzipped Shadow DOM widget.

> License: **FSL-1.1-MIT**

## Quickstart (`docker compose up`)

### One-command Quickstart (auto-generates secrets)

```bash
chmod +x scripts/quickstart.sh && ./scripts/quickstart.sh
```

### Manual Quickstart

1. Copy `.env.example` to `.env` and set strong random 64-char hex values for `ENCRYPTION_KEY` and `SESSION_SECRET` (or run `./scripts/quickstart.sh`).
2. Configure your Vercel AI Gateway token & default models (optional, BYOK keys can also be added in the UI):
   ```bash
   ./scripts/configure-ai-gateway.sh
   ```
3. Start PostgreSQL 18 (`pgvector`) + Askmink:
   ```bash
   docker compose up --build -d
   ```
   Migrations run automatically on server boot. Verify with `curl http://127.0.0.1:3000/health`.

## Headless API & Remote MCP Server

- Generate a Workspace API key (`amk_...`) in **Account Settings → Headless API Keys & MCP Server**.
- **OpenAPI 3.1 Spec**: `GET /api/openapi.json`
- **Headless REST API**: `/api/v1/agents`, `/api/v1/agents/:id/chat`, `/api/v1/agents/:id/knowledge/debug`, `/api/v1/agents/:id/leads`, `/api/v1/agents/:id/tickets`, `/api/v1/agents/:id/conversations` (`Authorization: Bearer amk_...`)
- **MCP Server (Streamable HTTP)**: `POST /api/mcp` (`Authorization: Bearer amk_...`)

## Admin Recovery (Self-Hosted)

If a self-hosted owner loses their password, set `ADMIN_RECOVERY_PASSWORD` (min 8 chars) in `.env`, restart the container, log in with that temporary password, change the password in **Profile**, and remove `ADMIN_RECOVERY_PASSWORD` from `.env`.

## Local Development (`pnpm`)

```bash
# Start PostgreSQL 18 + pgvector
docker compose up -d postgres

# Install dependencies & build
pnpm install
pnpm build

# Run API (port 3000) + Admin Web (port 5173) + Widget watcher
pnpm dev

# Run E2E tests against real PostgreSQL 18 + pgvector + pg-boss
pnpm test:e2e
```

## Coolify Deployment (`https://app.askmink.synapside.com/`)

1. Point Coolify to the `Dockerfile` in this repository (multi-stage Node 22 build bundling API + Admin SPA + `widget.js`).
2. Attach a PostgreSQL 18 service with `pgvector` enabled (`pgvector/pgvector:pg18`).
3. Configure environment variables (`DATABASE_URL`, `ENCRYPTION_KEY`, `SESSION_SECRET`, `APP_URL=https://app.askmink.synapside.com`, `APP_MODE=self-hosted` or `cloud` with Auth0 vars).
4. Healthcheck endpoint: `GET /health`.
