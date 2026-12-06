import type { Context } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { AskminkDb } from '@askmink/db';
import type { Pool } from 'pg';
import { agents, conversations, leads, products, tickets } from '@askmink/db';
import type { AppConfig } from '../config.js';
import type { AuthService } from '../auth/index.js';
import type { JobRunner } from '../jobs/index.js';
import type { AgentOrchestrator } from '../ai/orchestrator.js';
import { hybridSearchKnowledge } from '../rag/index.js';
import { assertMonthlyConversationQuota } from '../quota.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
  {
    name: 'list_agents',
    description: 'List all AI agents in the authenticated workspace.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'ask_agent',
    description: 'Send a message to an Askmink agent and receive an answer with RAG citations.',
    inputSchema: {
      type: 'object',
      required: ['agentId', 'message'],
      properties: {
        agentId: { type: 'string', description: 'UUID of the agent' },
        message: { type: 'string', description: 'User question or prompt' },
        conversationId: { type: 'string', description: 'Optional existing conversation UUID' },
      },
    },
  },
  {
    name: 'search_knowledge',
    description: 'Search an agent knowledge base using hybrid vector + full-text RRF search.',
    inputSchema: {
      type: 'object',
      required: ['agentId', 'query'],
      properties: {
        agentId: { type: 'string', description: 'UUID of the agent' },
        query: { type: 'string', description: 'Search query' },
        limit: { type: 'number', description: 'Max chunks to return (1-20, default 6)' },
      },
    },
  },
  {
    name: 'list_products',
    description: 'List active products configured on an agent.',
    inputSchema: {
      type: 'object',
      required: ['agentId'],
      properties: {
        agentId: { type: 'string', description: 'UUID of the agent' },
      },
    },
  },
  {
    name: 'create_lead',
    description: 'Capture a sales lead for an agent.',
    inputSchema: {
      type: 'object',
      required: ['agentId', 'email'],
      properties: {
        agentId: { type: 'string' },
        email: { type: 'string' },
        name: { type: 'string' },
        interest: { type: 'string' },
      },
    },
  },
  {
    name: 'create_ticket',
    description: 'Create a support ticket for an agent.',
    inputSchema: {
      type: 'object',
      required: ['agentId', 'visitorEmail', 'subject', 'summary'],
      properties: {
        agentId: { type: 'string' },
        visitorEmail: { type: 'string' },
        subject: { type: 'string' },
        summary: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      },
    },
  },
];

export async function handleMcpJsonRpc(
  c: Context,
  deps: {
    db: AskminkDb;
    pool: Pool;
    config: AppConfig;
    auth: AuthService;
    jobs: JobRunner;
    orchestrator: AgentOrchestrator;
  }
) {
  const apiKey = await deps.auth.resolveApiKey(c);
  if (!apiKey || !apiKey.scopes.includes('mcp')) {
    return c.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized: valid API key with mcp scope required' },
      },
      401
    );
  }

  const body = (await c.req.json().catch(() => null)) as JsonRpcRequest | null;
  if (!body || typeof body !== 'object' || !body.method) {
    return c.json(
      { jsonrpc: '2.0', id: body?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } },
      400
    );
  }

  const id = body.id ?? null;

  if (body.method === 'initialize') {
    return c.json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'askmink-mcp', version: '0.1.0' },
      },
    });
  }

  if (body.method === 'notifications/initialized' || body.method === 'ping') {
    return c.json({ jsonrpc: '2.0', id, result: {} });
  }

  if (body.method === 'tools/list') {
    return c.json({
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (body.method === 'tools/call') {
    const toolName = String(body.params?.name ?? '');
    const args = (body.params?.arguments ?? {}) as Record<string, unknown>;

    try {
      if (toolName === 'list_agents') {
        const rows = await deps.db.query.agents.findMany({
          where: eq(agents.workspaceId, apiKey.workspaceId),
        });
        const summary = rows.map((a) => ({
          id: a.id,
          name: a.name,
          description: a.description,
          defaultLanguage: a.defaultLanguage,
        }));
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] },
        });
      }

      const agentId = String(args.agentId ?? '');
      const agent = agentId
        ? await deps.db.query.agents.findFirst({
            where: and(eq(agents.id, agentId), eq(agents.workspaceId, apiKey.workspaceId)),
          })
        : null;
      if (!agent) {
        return c.json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'Agent not found in this workspace' }],
          },
        });
      }

      if (toolName === 'ask_agent') {
        const message = String(args.message ?? '').trim();
        if (!message) throw new Error('message is required');
        const conversationId =
          typeof args.conversationId === 'string' ? args.conversationId : undefined;
        if (!conversationId) {
          const quotaCheck = await assertMonthlyConversationQuota({
            db: deps.db,
            auth: deps.auth,
            config: deps.config,
            workspaceId: apiKey.workspaceId,
          });
          if (!quotaCheck.allowed) {
            throw new Error(
              `Monthly free conversation limit (${quotaCheck.limit}) reached. Resets on ${quotaCheck.resetsAt.toISOString()}.`
            );
          }
        }
        const turn = await deps.orchestrator.runChatTurn({
          agentId: agent.id,
          workspaceId: apiKey.workspaceId,
          message,
          pageUrl: '/',
          conversationId,
          requireSignedSession: false,
          prefetchedAgent: agent,
        });
        return c.json({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    conversationId: turn.conversationId,
                    text: turn.text,
                    citations: turn.citations,
                    cards: turn.cards,
                  },
                  null,
                  2
                ),
              },
            ],
          },
        });
      }

      if (toolName === 'search_knowledge') {
        const query = String(args.query ?? '').trim();
        if (!query) throw new Error('query is required');
        const limit = Math.min(Math.max(Number(args.limit ?? 6) || 6, 1), 20);
        const embeddingCreds = await deps.jobs.resolveEmbeddingCredentials(agent.id, { agent });
        const chunks = await hybridSearchKnowledge({
          pool: deps.pool,
          workspaceId: apiKey.workspaceId,
          agentId: agent.id,
          query,
          embeddingCreds,
          config: deps.config,
          topK: limit,
        });
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(chunks, null, 2) }] },
        });
      }

      if (toolName === 'list_products') {
        const rows = await deps.db.query.products.findMany({
          where: and(
            eq(products.agentId, agent.id),
            eq(products.workspaceId, apiKey.workspaceId),
            eq(products.active, true)
          ),
        });
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }] },
        });
      }

      if (toolName === 'create_lead') {
        const email = String(args.email ?? '').trim();
        if (!email) throw new Error('email is required');
        const quotaCheck = await assertMonthlyConversationQuota({
          db: deps.db,
          auth: deps.auth,
          config: deps.config,
          workspaceId: apiKey.workspaceId,
        });
        if (!quotaCheck.allowed) {
          throw new Error(
            `Monthly free conversation limit (${quotaCheck.limit}) reached. Resets on ${quotaCheck.resetsAt.toISOString()}.`
          );
        }
        const [createdConv] = await deps.db
          .insert(conversations)
          .values({
            workspaceId: apiKey.workspaceId,
            agentId: agent.id,
            visitorEmail: email,
            status: 'lead_booked',
          })
          .returning({ id: conversations.id });
        const [created] = await deps.db
          .insert(leads)
          .values({
            workspaceId: apiKey.workspaceId,
            agentId: agent.id,
            conversationId: createdConv?.id ?? null,
            email,
            name: String(args.name ?? ''),
            interest: String(args.interest ?? ''),
          })
          .returning();
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(created, null, 2) }] },
        });
      }

      if (toolName === 'create_ticket') {
        const visitorEmail = String(args.visitorEmail ?? '').trim();
        const subject = String(args.subject ?? '').trim();
        const summary = String(args.summary ?? '').trim();
        if (!visitorEmail || !subject || !summary) {
          throw new Error('visitorEmail, subject, and summary are required');
        }
        const quotaCheck = await assertMonthlyConversationQuota({
          db: deps.db,
          auth: deps.auth,
          config: deps.config,
          workspaceId: apiKey.workspaceId,
        });
        if (!quotaCheck.allowed) {
          throw new Error(
            `Monthly free conversation limit (${quotaCheck.limit}) reached. Resets on ${quotaCheck.resetsAt.toISOString()}.`
          );
        }
        const [createdConv] = await deps.db
          .insert(conversations)
          .values({
            workspaceId: apiKey.workspaceId,
            agentId: agent.id,
            visitorEmail,
            status: 'ticket_open',
          })
          .returning({ id: conversations.id });
        const [created] = await deps.db
          .insert(tickets)
          .values({
            workspaceId: apiKey.workspaceId,
            agentId: agent.id,
            conversationId: createdConv?.id ?? null,
            visitorEmail,
            subject,
            summary,
            priority: ['low', 'medium', 'high'].includes(String(args.priority))
              ? String(args.priority)
              : 'medium',
          })
          .returning();
        return c.json({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: JSON.stringify(created, null, 2) }] },
        });
      }

      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      });
    } catch (err) {
      return c.json({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: (err as Error).message }],
        },
      });
    }
  }

  return c.json({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${body.method}` },
  });
}
