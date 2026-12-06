# Contributing to Askmink

Thank you for your interest in contributing to Askmink!

## Local Development

```bash
docker compose up -d postgres
cp .env.example .env
pnpm install
pnpm build
pnpm dev
```

## Checks Before Opening a PR

```bash
pnpm typecheck
pnpm build
pnpm test
```

## Pull Request Guidelines

- Keep changes focused and well-tested.
- Follow existing TypeScript, Zod, and Drizzle conventions.
- Update documentation if you add or change environment variables or API endpoints.
