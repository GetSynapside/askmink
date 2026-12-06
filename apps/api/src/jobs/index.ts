import PgBoss from 'pg-boss';
import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Pool } from 'pg';
import type { AskminkDb } from '@askmink/db';
import {
  agents,
  knowledgeSources,
  outboundWebhooks,
  providerKeys,
  sessions,
  toolConfirmations,
  workspaces,
} from '@askmink/db';
import type { AIProvider, WebhookEvent } from '@askmink/shared';
import type { AppConfig } from '../config.js';
import { CryptoService, signHmacSha256 } from '../crypto/encryption.js';
import type { StorageAdapter } from '../storage/index.js';
import { crawlKnowledgeUrl, extractFileText, indexDocumentChunks } from '../rag/index.js';
import { safeFetch } from '../security/ssrf.js';
import { sendBookingEmailIfConfigured } from '../schedule/index.js';
import type { ResolvedProviderCredentials } from '../ai/providers.js';

export const QUEUE_KNOWLEDGE_INGEST = 'knowledge.ingest';
export const QUEUE_KNOWLEDGE_RESYNC_TICK = 'knowledge.resync.tick';
export const QUEUE_WEBHOOK_DELIVER = 'webhook.deliver';
export const QUEUE_BOOKING_EMAIL = 'email.booking';

export interface KnowledgeIngestJob {
  sourceId: string;
  workspaceId: string;
  agentId: string;
  crawlType?: 'url' | 'sitemap' | 'llms_txt';
  maxPages?: number;
  allowLoopbackForTest?: boolean;
}

export interface WebhookDeliverJob {
  webhookId: string;
  event: WebhookEvent;
  payload: Record<string, unknown>;
  allowLoopbackForTest?: boolean;
}

export interface BookingEmailJob {
  to: string;
  subject: string;
  text: string;
  icsContent: string;
}

export class JobRunner {
  private boss: PgBoss;
  private started = false;
  private cleanupTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly db: AskminkDb,
    private readonly pool: Pool,
    private readonly crypto: CryptoService,
    private readonly storage: StorageAdapter,
    private readonly config: AppConfig
  ) {
    this.boss = new PgBoss({
      connectionString: config.databaseUrl,
      schema: config.pgbossSchema ?? 'pgboss',
    });
  }

  async start(): Promise<void> {
    if (this.started) return;
    await this.boss.start();
    await this.boss.createQueue(QUEUE_KNOWLEDGE_INGEST);
    await this.boss.createQueue(QUEUE_KNOWLEDGE_RESYNC_TICK);
    await this.boss.createQueue(QUEUE_WEBHOOK_DELIVER);
    await this.boss.createQueue(QUEUE_BOOKING_EMAIL);

    await this.boss.work<KnowledgeIngestJob>(QUEUE_KNOWLEDGE_INGEST, async (jobs) => {
      for (const job of jobs) {
        await this.handleKnowledgeIngest(job.data);
      }
    });

    await this.boss.work(QUEUE_KNOWLEDGE_RESYNC_TICK, async () => {
      await this.enqueueDueKnowledgeResyncs();
    });

    if (this.config.nodeEnv !== 'test') {
      await this.boss.schedule(QUEUE_KNOWLEDGE_RESYNC_TICK, '0 * * * *').catch(() => undefined);
    }

    await this.boss.work<WebhookDeliverJob>(QUEUE_WEBHOOK_DELIVER, async (jobs) => {
      for (const job of jobs) {
        await this.handleWebhookDeliver(job.data);
      }
    });

    await this.boss.work<BookingEmailJob>(QUEUE_BOOKING_EMAIL, async (jobs) => {
      for (const job of jobs) {
        await sendBookingEmailIfConfigured(this.config, job.data);
      }
    });

    this.started = true;
    await this.cleanupExpiredAuthRecords().catch(() => undefined);
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpiredAuthRecords().catch(() => undefined);
    }, 60 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  private async cleanupExpiredAuthRecords(): Promise<void> {
    const now = new Date();
    await Promise.all([
      this.db.delete(sessions).where(lt(sessions.expiresAt, now)),
      this.db.delete(toolConfirmations).where(lt(toolConfirmations.expiresAt, now)),
    ]);
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
    await this.boss.stop({ graceful: true, timeout: 5000 });
    this.started = false;
  }

  async enqueueDueKnowledgeResyncs(): Promise<number> {
    const dueSources = await this.db.query.knowledgeSources.findMany({
      where: and(
        inArray(knowledgeSources.syncInterval, ['daily', 'weekly']),
        inArray(knowledgeSources.type, ['url', 'sitemap', 'llms_txt']),
        eq(knowledgeSources.status, 'ready')
      ),
    });
    const nowMs = Date.now();
    let enqueued = 0;
    for (const src of dueSources) {
      const intervalMs = src.syncInterval === 'weekly' ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
      const lastMs = src.lastSyncedAt ? src.lastSyncedAt.getTime() : src.updatedAt.getTime();
      if (nowMs - lastMs >= intervalMs) {
        await this.enqueueKnowledgeIngest({
          sourceId: src.id,
          workspaceId: src.workspaceId,
          agentId: src.agentId,
          crawlType: src.type as 'url' | 'sitemap' | 'llms_txt',
          maxPages: src.maxPages ?? 10,
        });
        enqueued += 1;
      }
    }
    return enqueued;
  }

  async enqueueKnowledgeIngest(data: KnowledgeIngestJob): Promise<string | null> {
    return this.boss.send(QUEUE_KNOWLEDGE_INGEST, data, { retryLimit: 2, retryDelay: 5 });
  }

  async enqueueWebhookEvent(params: {
    workspaceId: string;
    agentId: string;
    event: WebhookEvent;
    payload: Record<string, unknown>;
    allowLoopbackForTest?: boolean;
  }): Promise<void> {
    const hooks = await this.db.query.outboundWebhooks.findMany({
      where: and(
        eq(outboundWebhooks.workspaceId, params.workspaceId),
        eq(outboundWebhooks.agentId, params.agentId),
        eq(outboundWebhooks.active, true)
      ),
    });

    for (const hook of hooks) {
      if (hook.events.includes(params.event)) {
        await this.boss.send(
          QUEUE_WEBHOOK_DELIVER,
          {
            webhookId: hook.id,
            event: params.event,
            payload: params.payload,
            allowLoopbackForTest: params.allowLoopbackForTest,
          } satisfies WebhookDeliverJob,
          { retryLimit: 3, retryDelay: 5 }
        );
      }
    }
  }

  async enqueueBookingEmail(data: BookingEmailJob): Promise<void> {
    if (!this.config.smtp) return;
    await this.boss.send(QUEUE_BOOKING_EMAIL, data, { retryLimit: 2, retryDelay: 10 });
  }

  async resolveEmbeddingCredentials(
    agentId: string,
    prefetched?: {
      agent?: typeof agents.$inferSelect;
      workspace?: typeof workspaces.$inferSelect | null;
    }
  ): Promise<ResolvedProviderCredentials> {
    const agent =
      prefetched?.agent ??
      (await this.db.query.agents.findFirst({ where: eq(agents.id, agentId) }));
    if (!agent) throw new Error('Agent not found');

    const workspace =
      prefetched && 'workspace' in prefetched
        ? prefetched.workspace
        : await this.db.query.workspaces.findFirst({
            where: eq(workspaces.id, agent.workspaceId),
          });

    const preferredKeyId = agent.embeddingProviderKeyId || workspace?.embeddingProviderKeyId;
    if (preferredKeyId) {
      const keyRow = await this.db.query.providerKeys.findFirst({
        where: and(
          eq(providerKeys.id, preferredKeyId),
          eq(providerKeys.workspaceId, agent.workspaceId),
          eq(providerKeys.purpose, 'embedding')
        ),
      });
      if (keyRow) {
        const model =
          (agent.embeddingProviderKeyId
            ? agent.embeddingModel
            : workspace?.embeddingModel || agent.embeddingModel) ||
          keyRow.defaultModel ||
          this.config.defaultEmbeddingModel;
        if (!model) {
          throw new Error(
            'No embedding model configured. Select an embedding model in Account Settings.'
          );
        }
        return {
          provider: keyRow.provider as AIProvider,
          apiKey: this.crypto.decrypt(keyRow.encryptedApiKey),
          baseUrl: keyRow.baseUrl,
          model,
        };
      }
    }

    const activeModel =
      (agent.embeddingProviderKeyId
        ? agent.embeddingModel
        : workspace?.embeddingModel || agent.embeddingModel) || this.config.defaultEmbeddingModel;

    if (this.config.allowMockProvider) {
      return {
        provider: 'mock',
        apiKey: 'mock',
        model: activeModel || 'mock-embedding',
      };
    }

    throw new Error('No embedding provider key configured for this account');
  }

  async handleKnowledgeIngest(job: KnowledgeIngestJob): Promise<void> {
    const source = await this.db.query.knowledgeSources.findFirst({
      where: and(
        eq(knowledgeSources.id, job.sourceId),
        eq(knowledgeSources.workspaceId, job.workspaceId),
        eq(knowledgeSources.agentId, job.agentId)
      ),
    });
    if (!source) return;

    await this.db
      .update(knowledgeSources)
      .set({ status: 'processing', errorMessage: null, updatedAt: new Date() })
      .where(eq(knowledgeSources.id, source.id));

    try {
      const embeddingCreds = await this.resolveEmbeddingCredentials(job.agentId);
      let documents: Array<{ title: string; url?: string; content: string }> = [];

      if (source.type === 'text') {
        documents = [
          {
            title: source.title,
            url: source.sourceUrl ?? undefined,
            content: source.rawContent ?? '',
          },
        ];
      } else if (source.type === 'file' && source.storageKey) {
        const buffer = await this.storage.read(source.storageKey);
        const ext = source.storageKey.slice(source.storageKey.lastIndexOf('.')).toLowerCase();
        const text = await extractFileText(buffer, ext);
        documents = [{ title: source.title, content: text }];
      } else if (
        (source.type === 'url' || source.type === 'sitemap' || source.type === 'llms_txt') &&
        source.sourceUrl
      ) {
        documents = await crawlKnowledgeUrl(
          source.sourceUrl,
          job.crawlType ?? (source.type as 'url' | 'sitemap' | 'llms_txt'),
          job.maxPages ?? 10,
          job.allowLoopbackForTest ?? false
        );
      }

      await indexDocumentChunks({
        db: this.db,
        pool: this.pool,
        workspaceId: job.workspaceId,
        agentId: job.agentId,
        sourceId: source.id,
        documents,
        embeddingCreds,
        config: this.config,
      });

      await this.db
        .update(knowledgeSources)
        .set({ lastSyncedAt: new Date(), updatedAt: new Date() })
        .where(eq(knowledgeSources.id, source.id));
    } catch (err) {
      await this.db
        .update(knowledgeSources)
        .set({
          status: 'error',
          errorMessage: (err as Error).message.slice(0, 500),
          updatedAt: new Date(),
        })
        .where(eq(knowledgeSources.id, source.id));
    }
  }

  async handleWebhookDeliver(job: WebhookDeliverJob): Promise<void> {
    const hook = await this.db.query.outboundWebhooks.findFirst({
      where: eq(outboundWebhooks.id, job.webhookId),
    });
    if (!hook || !hook.active) return;

    const secret = this.crypto.decrypt(hook.secretEncrypted);
    const body = JSON.stringify({
      event: job.event,
      timestamp: new Date().toISOString(),
      data: job.payload,
    });
    const signature = signHmacSha256(secret, body);

    const res = await safeFetch(hook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Askmink-Event': job.event,
        'X-Askmink-Signature': `sha256=${signature}`,
      },
      body,
      timeoutMs: 10_000,
      maxBytes: 64 * 1024,
      allowLoopbackForTest: job.allowLoopbackForTest ?? false,
    });

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Webhook delivery failed with HTTP ${res.status}`);
    }
  }
}
