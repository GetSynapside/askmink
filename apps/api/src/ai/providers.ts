import crypto from 'node:crypto';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { embed, embedMany, type LanguageModelV1 } from 'ai';
import type { AIProvider, ReasoningEffort } from '@askmink/shared';
import { DEFAULT_MODELS } from '@askmink/shared';
import type { AppConfig } from '../config.js';
import { createSsrfSafeFetch } from '../security/ssrf.js';

export interface ResolvedProviderCredentials {
  provider: AIProvider;
  apiKey: string;
  baseUrl?: string | null;
  model: string;
  reasoningEffort?: ReasoningEffort | null;
}

const THINKING_BUDGET_BY_EFFORT: Record<ReasoningEffort, number> = {
  none: 0,
  minimal: 1024,
  low: 2048,
  medium: 8192,
  high: 16384,
  xhigh: 24576,
  max: 32768,
};

function mapOpenAIReasoningEffort(
  effort?: ReasoningEffort | null
): 'low' | 'medium' | 'high' | undefined {
  if (!effort || effort === 'none') return undefined;
  if (effort === 'minimal') return 'low';
  if (effort === 'xhigh' || effort === 'max') return 'high';
  return effort;
}

function createReasoningFetch(
  baseFetch: typeof fetch,
  effort?: ReasoningEffort | null
): typeof fetch {
  if (!effort) return baseFetch;
  return async (input, init) => {
    if (init?.body && typeof init.body === 'string') {
      try {
        const parsed = JSON.parse(init.body);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsed.reasoning_effort = effort;
          return baseFetch(input, { ...init, body: JSON.stringify(parsed) });
        }
      } catch {
        // Ignore non-JSON body
      }
    }
    return baseFetch(input, init);
  };
}

function extractThinkingTokensFromJson(payload: any): number {
  if (!payload || typeof payload !== 'object') return 0;

  // OpenAI / OpenRouter / Vercel AI Gateway / OpenAI-compatible
  const usage = payload.usage;
  if (usage && typeof usage === 'object') {
    const detailsReasoning =
      usage.completion_tokens_details?.reasoning_tokens ??
      usage.output_tokens_details?.reasoning_tokens ??
      usage.reasoning_tokens;
    if (typeof detailsReasoning === 'number' && detailsReasoning > 0) {
      return detailsReasoning;
    }
  }

  // Google Gemini generateContent
  const thoughtsCount = payload.usageMetadata?.thoughtsTokenCount;
  if (typeof thoughtsCount === 'number' && thoughtsCount > 0) {
    return thoughtsCount;
  }

  // Text-based reasoning fallback (OpenRouter / DeepSeek / Anthropic / Gemini)
  const choiceMsg = payload.choices?.[0]?.message;
  if (choiceMsg && typeof choiceMsg === 'object') {
    const rawReasoning =
      typeof choiceMsg.reasoning === 'string'
        ? choiceMsg.reasoning
        : typeof choiceMsg.reasoning_content === 'string'
          ? choiceMsg.reasoning_content
          : '';
    if (rawReasoning.trim().length > 0) {
      return Math.ceil(rawReasoning.length / 4);
    }
  }

  if (Array.isArray(payload.content)) {
    const thinkingLen = payload.content
      .filter((b: any) => b?.type === 'thinking' && typeof b?.thinking === 'string')
      .reduce((sum: number, b: any) => sum + b.thinking.length, 0);
    if (thinkingLen > 0) return Math.ceil(thinkingLen / 4);
  }

  const candidateParts = payload.candidates?.[0]?.content?.parts;
  if (Array.isArray(candidateParts)) {
    const thoughtLen = candidateParts
      .filter((p: any) => p?.thought === true && typeof p?.text === 'string')
      .reduce((sum: number, p: any) => sum + p.text.length, 0);
    if (thoughtLen > 0) return Math.ceil(thoughtLen / 4);
  }

  return 0;
}

function createTelemetryFetch(
  baseFetch: typeof fetch,
  onThinkingTokens?: (tokens: number) => void
): typeof fetch {
  if (!onThinkingTokens) return baseFetch;
  return async (input, init) => {
    const res = await baseFetch(input, init);
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      try {
        const json = await res.clone().json();
        const thinkingTokens = extractThinkingTokensFromJson(json);
        if (thinkingTokens > 0) {
          onThinkingTokens(thinkingTokens);
        }
      } catch {
        // Ignore JSON parse errors on cloned telemetry response
      }
    }
    return res;
  };
}

export function buildChatProviderOptions(
  creds: ResolvedProviderCredentials
): Record<string, Record<string, any>> | undefined {
  const effort = creds.reasoningEffort;
  if (!effort) return undefined;

  if (creds.provider === 'anthropic') {
    if (effort === 'none') return undefined;
    return {
      anthropic: {
        thinking: {
          type: 'enabled',
          budgetTokens: THINKING_BUDGET_BY_EFFORT[effort],
        },
      },
    };
  }

  if (creds.provider === 'google') {
    return {
      google: {
        thinkingConfig: {
          thinkingBudget: THINKING_BUDGET_BY_EFFORT[effort],
        },
      },
    };
  }

  return undefined;
}

// Deterministic semantic-ish vector for local/E2E tests without external API keys.
// Supports any requested dimension (e.g. 1024 for qwen3-embedding-0.6b, 768 for gemini, etc.)
export function deterministicMockEmbedding(text: string, dimensions = 1024): number[] {
  const vec = new Float64Array(dimensions);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) {
    vec[0] = 1;
    return Array.from(vec);
  }

  for (const token of tokens) {
    const hash = crypto.createHash('sha256').update(token).digest();
    for (let i = 0; i < 4; i++) {
      const idx = hash.readUInt16BE(i * 2) % dimensions;
      const sign = (hash[8 + i]! & 1) === 0 ? 1 : -1;
      vec[idx] = (vec[idx] ?? 0) + sign;
    }
  }

  let norm = 0;
  for (let i = 0; i < dimensions; i++) {
    norm += vec[i]! * vec[i]!;
  }
  norm = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => Number((v / norm).toFixed(6)));
}

export function resolveMockDimension(modelName: string): number {
  const match = modelName.match(/(\d{3,4})d?$/);
  if (match) {
    const parsed = Number(match[1]);
    if (parsed >= 64 && parsed <= 4096) return parsed;
  }
  if (modelName.includes('qwen3-embedding-0.6b')) return 1024;
  if (modelName.includes('text-embedding-3-small')) return 1536;
  if (modelName.includes('text-embedding-004') || modelName.includes('gemini')) return 768;
  return 1024;
}

export function buildChatModel(
  creds: ResolvedProviderCredentials,
  config: AppConfig,
  telemetry?: { onThinkingTokens?: (tokens: number) => void }
): LanguageModelV1 {
  const safeFetch = createTelemetryFetch(
    createSsrfSafeFetch({ allowLoopbackForTest: config.nodeEnv === 'test' }),
    telemetry?.onThinkingTokens
  );
  const reasoningFetch = createReasoningFetch(safeFetch, creds.reasoningEffort);
  switch (creds.provider) {
    case 'vercel-ai-gateway': {
      const gateway = createOpenAICompatible({
        name: 'vercel-ai-gateway',
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || config.aiGatewayBaseUrl || DEFAULT_MODELS.gatewayBaseUrl,
        fetch: reasoningFetch,
      });
      return gateway.chatModel(creds.model);
    }
    case 'openai': {
      const openai = createOpenAI({
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || undefined,
        fetch: safeFetch,
      });
      const openaiEffort = mapOpenAIReasoningEffort(creds.reasoningEffort);
      return openai.chat(creds.model, openaiEffort ? { reasoningEffort: openaiEffort } : undefined);
    }
    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || undefined,
        fetch: safeFetch,
      });
      return anthropic(creds.model);
    }
    case 'google': {
      const google = createGoogleGenerativeAI({
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || undefined,
        fetch: safeFetch,
      });
      return google(creds.model);
    }
    case 'openrouter': {
      const openrouter = createOpenAICompatible({
        name: 'openrouter',
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || 'https://openrouter.ai/api/v1',
        fetch: reasoningFetch,
      });
      return openrouter.chatModel(creds.model);
    }
    case 'openai-compatible': {
      const compat = createOpenAICompatible({
        name: 'openai-compatible',
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || 'http://127.0.0.1:11434/v1',
        fetch: reasoningFetch,
      });
      return compat.chatModel(creds.model);
    }
    default:
      throw new Error(`Unsupported chat provider: ${creds.provider}`);
  }
}

export async function generateEmbeddings(
  texts: string[],
  creds: ResolvedProviderCredentials,
  config: AppConfig
): Promise<{ embeddings: number[][]; dimensions: number }> {
  if (texts.length === 0) {
    return { embeddings: [], dimensions: 0 };
  }

  if (creds.provider === 'mock') {
    if (!config.allowMockProvider) {
      throw new Error('Mock AI provider is disabled in this environment');
    }
    const dims = resolveMockDimension(creds.model);
    return {
      embeddings: texts.map((t) => deterministicMockEmbedding(t, dims)),
      dimensions: dims,
    };
  }

  if (creds.provider === 'anthropic') {
    throw new Error(
      'Anthropic does not provide an embedding API. Please configure a separate Embedding Provider Key (e.g. Vercel AI Gateway, OpenAI, Google, or Ollama).'
    );
  }

  const safeFetch = createSsrfSafeFetch({ allowLoopbackForTest: config.nodeEnv === 'test' });
  let embeddingModel;
  switch (creds.provider) {
    case 'vercel-ai-gateway': {
      const gateway = createOpenAICompatible({
        name: 'vercel-ai-gateway',
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || config.aiGatewayBaseUrl || DEFAULT_MODELS.gatewayBaseUrl,
        fetch: safeFetch,
      });
      embeddingModel = gateway.textEmbeddingModel(creds.model);
      break;
    }
    case 'openai': {
      const openai = createOpenAI({
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || undefined,
        fetch: safeFetch,
      });
      embeddingModel = openai.embedding(creds.model);
      break;
    }
    case 'google': {
      const google = createGoogleGenerativeAI({
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || undefined,
        fetch: safeFetch,
      });
      embeddingModel = google.textEmbeddingModel(creds.model);
      break;
    }
    case 'openrouter': {
      const openrouter = createOpenAICompatible({
        name: 'openrouter',
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || 'https://openrouter.ai/api/v1',
        fetch: safeFetch,
      });
      embeddingModel = openrouter.textEmbeddingModel(creds.model);
      break;
    }
    case 'openai-compatible': {
      const compat = createOpenAICompatible({
        name: 'openai-compatible',
        apiKey: creds.apiKey,
        baseURL: creds.baseUrl || 'http://127.0.0.1:11434/v1',
        fetch: safeFetch,
      });
      embeddingModel = compat.textEmbeddingModel(creds.model);
      break;
    }
    default:
      throw new Error(`Unsupported embedding provider: ${creds.provider}`);
  }

  if (texts.length === 1) {
    const res = await embed({ model: embeddingModel, value: texts[0]! });
    return { embeddings: [res.embedding], dimensions: res.embedding.length };
  }

  const res = await embedMany({ model: embeddingModel, values: texts });
  const dims = res.embeddings[0]?.length ?? 0;
  return { embeddings: res.embeddings, dimensions: dims };
}
