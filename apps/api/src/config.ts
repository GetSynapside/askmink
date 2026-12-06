import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load root .env if present
const rootEnv = path.resolve(process.cwd(), '../../.env');
const localEnv = path.resolve(process.cwd(), '.env');
if (fs.existsSync(localEnv)) {
  dotenv.config({ path: localEnv });
} else if (fs.existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv });
}

function resolveSecret(envName: string, minHexLen = 64): string {
  const value = process.env[envName];
  if (value && value.length >= minHexLen) {
    return value;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`Missing or weak required secret environment variable: ${envName}`);
  }
  // Safe ephemeral secret for dev/test only (never a hardcoded literal)
  console.warn(
    `[security] ${envName} not set. Generating ephemeral random secret for non-production instance.`
  );
  return crypto.randomBytes(32).toString('hex');
}

export function extractClerkFrontendApi(publishableKey?: string): string | undefined {
  if (!publishableKey) return undefined;
  const match = /^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/.exec(publishableKey.trim());
  if (!match?.[1]) return undefined;
  try {
    const decoded = Buffer.from(match[1], 'base64').toString('utf8').replace(/\$$/, '').trim();
    if (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(decoded)) {
      return decoded.toLowerCase();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export interface AppConfig {
  appMode: 'self-hosted' | 'cloud';
  nodeEnv: string;
  host: string;
  port: number;
  appUrl: string;
  corsOrigin: string;
  trustProxy: boolean;
  databaseUrl: string;
  encryptionKeyHex: string;
  sessionSecret: string;
  storageDriver: 'local' | 's3';
  uploadDir: string;
  aiGatewayApiKey?: string;
  aiGatewayBaseUrl: string;
  defaultChatModel: string;
  defaultEmbeddingModel: string;
  smtp?: {
    host: string;
    port: number;
    user: string;
    pass: string;
    from: string;
  };
  clerk?: {
    publishableKey: string;
    secretKey?: string;
    frontendApi?: string;
    jwksUrl?: string;
    issuer?: string;
    authorizedParties?: string[];
  };
  allowMockProvider: boolean;
  /** Optional temporary recovery password for self-hosted owner accounts */
  adminRecoveryPassword?: string;
  /** Test-only escape hatch for multi-user self-hosted E2E scenarios; always false in dev/prod */
  allowMultiSignupInTest?: boolean;
  pgbossSchema?: string;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const appMode = process.env.APP_MODE?.trim().toLowerCase() === 'cloud' ? 'cloud' : 'self-hosted';
  const clerkPublishableKey = (
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.VITE_CLERK_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const clerkSecretKey = (process.env.CLERK_SECRET_KEY || '').trim() || undefined;
  const clerkFrontendApi = extractClerkFrontendApi(clerkPublishableKey);

  if (appMode === 'cloud' && nodeEnv === 'production') {
    if (!clerkPublishableKey) {
      throw new Error(
        'Missing required CLERK_PUBLISHABLE_KEY (or VITE_CLERK_PUBLISHABLE_KEY) in cloud production mode'
      );
    }
    if (!clerkSecretKey) {
      throw new Error('Missing required CLERK_SECRET_KEY in cloud production mode');
    }
  }

  return {
    appMode,
    nodeEnv,
    host: process.env.HOST ?? '127.0.0.1',
    port: Number(process.env.PORT ?? 3000),
    appUrl: process.env.APP_URL ?? 'http://127.0.0.1:3000',
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://127.0.0.1:5173',
    trustProxy: process.env.TRUST_PROXY === 'true',
    databaseUrl,
    encryptionKeyHex: resolveSecret('ENCRYPTION_KEY', 64),
    sessionSecret: resolveSecret('SESSION_SECRET', 32),
    storageDriver: process.env.STORAGE_DRIVER === 's3' ? 's3' : 'local',
    uploadDir: path.resolve(process.env.UPLOAD_DIR ?? path.resolve(process.cwd(), '../../data/uploads')),
    aiGatewayApiKey: process.env.AI_GATEWAY_API_KEY || undefined,
    aiGatewayBaseUrl: process.env.AI_GATEWAY_BASE_URL || 'https://ai-gateway.vercel.sh/v1',
    defaultChatModel: process.env.DEFAULT_CHAT_MODEL || 'tencent/hy4-flash',
    defaultEmbeddingModel: process.env.DEFAULT_EMBEDDING_MODEL || 'alibaba/qwen3-embedding-0.6b',
    smtp: process.env.SMTP_HOST
      ? {
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT ?? 587),
          user: process.env.SMTP_USER ?? '',
          pass: process.env.SMTP_PASS ?? '',
          from: process.env.SMTP_FROM ?? 'Askmink <noreply@askmink.local>',
        }
      : undefined,
    clerk:
      appMode === 'cloud' && (clerkPublishableKey || clerkSecretKey)
        ? {
            publishableKey: clerkPublishableKey,
            secretKey: clerkSecretKey,
            frontendApi: clerkFrontendApi,
            jwksUrl: process.env.CLERK_JWKS_URL || undefined,
            issuer: process.env.CLERK_ISSUER || undefined,
            authorizedParties: process.env.CLERK_AUTHORIZED_PARTIES
              ? process.env.CLERK_AUTHORIZED_PARTIES.split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : undefined,
          }
        : undefined,
    allowMockProvider: nodeEnv === 'test' || process.env.ALLOW_MOCK_AI === 'true',
    adminRecoveryPassword: process.env.ADMIN_RECOVERY_PASSWORD?.trim() || undefined,
  };
}
