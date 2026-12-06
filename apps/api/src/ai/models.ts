import {
  REASONING_EFFORT_LEVELS,
  type AIProvider,
  type ModelDetails,
  type ModelPricing,
  type ModelReasoningInfo,
  type ProviderPurpose,
  type ReasoningEffort,
} from '@askmink/shared';
import { createSsrfSafeFetch, SsrfBlockedError } from '../security/ssrf.js';

export interface DiscoverModelsResult {
  models: string[];
  modelDetails: Record<string, ModelDetails>;
  source: 'live' | 'curated';
  warning?: string;
}

const CURATED_MODELS: Record<AIProvider, { chat: string[]; embedding: string[] }> = {
  openai: {
    chat: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini', 'o3-mini'],
    embedding: ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002'],
  },
  anthropic: {
    chat: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-20250219',
      'claude-3-5-haiku-20241022',
      'claude-opus-4-20250514',
    ],
    embedding: [],
  },
  google: {
    chat: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-1.5-pro'],
    embedding: ['text-embedding-004', 'gemini-embedding-001'],
  },
  openrouter: {
    chat: [
      'openai/gpt-4o-mini',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-flash',
      'meta-llama/llama-3.3-70b-instruct',
    ],
    embedding: ['openai/text-embedding-3-small', 'openai/text-embedding-3-large'],
  },
  'vercel-ai-gateway': {
    chat: [
      'tencent/hy4-flash',
      'openai/gpt-4o-mini',
      'anthropic/claude-sonnet-4',
      'google/gemini-2.5-flash',
    ],
    embedding: ['alibaba/qwen3-embedding-0.6b', 'openai/text-embedding-3-small'],
  },
  'openai-compatible': {
    chat: ['llama3.2', 'qwen2.5', 'mistral'],
    embedding: ['nomic-embed-text', 'mxbai-embed-large'],
  },
  mock: {
    chat: ['mock-chat-v1'],
    embedding: ['qwen3-embedding-0.6b'],
  },
};

const EFFORT_SET = new Set<string>(REASONING_EFFORT_LEVELS);
const CATALOG_TTL_MS = 15 * 60 * 1000;
const NEGATIVE_CATALOG_TTL_MS = 2 * 60 * 1000;

interface PublicCatalogCache {
  fetchedAt: number;
  lastAttemptAt: number;
  byId: Map<string, ModelDetails>;
  inFlight: Promise<Map<string, ModelDetails>> | null;
}

const catalogCache: PublicCatalogCache = {
  fetchedAt: 0,
  lastAttemptAt: 0,
  byId: new Map(),
  inFlight: null,
};

interface FreeTierCache {
  fetchedAt: number;
  lastAttemptAt: number;
  ids: Set<string>;
  inFlight: Promise<Set<string>> | null;
}

const vercelFreeTierCache: FreeTierCache = {
  fetchedAt: 0,
  lastAttemptAt: 0,
  ids: new Set(),
  inFlight: null,
};

export function resetModelCatalogCachesForTest(): void {
  catalogCache.fetchedAt = 0;
  catalogCache.lastAttemptAt = 0;
  catalogCache.byId = new Map();
  catalogCache.inFlight = null;
  vercelFreeTierCache.fetchedAt = 0;
  vercelFreeTierCache.lastAttemptAt = 0;
  vercelFreeTierCache.ids = new Set();
  vercelFreeTierCache.inFlight = null;
}

function isZeroCostPricing(pricing?: ModelPricing | null): boolean {
  if (!pricing) return false;
  return (
    pricing.inputPerMillion === 0 &&
    (pricing.outputPerMillion === 0 || pricing.outputPerMillion === null)
  );
}

export async function getVercelFreeTierModelIds(): Promise<Set<string>> {
  const now = Date.now();
  if (vercelFreeTierCache.ids.size > 0 && now - vercelFreeTierCache.fetchedAt < CATALOG_TTL_MS) {
    return vercelFreeTierCache.ids;
  }
  if (
    vercelFreeTierCache.ids.size === 0 &&
    now - vercelFreeTierCache.lastAttemptAt < NEGATIVE_CATALOG_TTL_MS
  ) {
    return vercelFreeTierCache.ids;
  }
  if (vercelFreeTierCache.inFlight) {
    return vercelFreeTierCache.inFlight;
  }

  vercelFreeTierCache.lastAttemptAt = now;
  vercelFreeTierCache.inFlight = (async () => {
    try {
      const res = await fetch('https://vercel.com/ai-gateway/models?freeTier=true', {
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(8000),
      });
      if (!res?.ok || typeof res.text !== 'function') {
        return vercelFreeTierCache.ids;
      }
      const html = await res.text();
      const nextIds = new Set<string>();

      // Primary: parse full RSC model catalog payload ("copyString":"<id>" ... "availableToFreeTier":true)
      const unescaped = html.replace(/\\"/g, '"');
      const parts = unescaped.split('"copyString":"');
      for (let i = 1; i < parts.length; i++) {
        const part = parts[i];
        if (!part) continue;
        const id = part.split('"')[0]?.trim();
        if (!id || !id.includes('/')) continue;
        if (part.includes('"availableToFreeTier":true')) {
          nextIds.add(id);
        }
      }

      // Fallback: SSR links if RSC payload format changes
      if (nextIds.size === 0) {
        const matches = html.matchAll(/href="\/ai-gateway\/models\/([^"?#]+)"/g);
        for (const match of matches) {
          const slug = match[1]?.trim();
          if (!slug || slug.startsWith('page/') || !slug.includes('/')) continue;
          nextIds.add(slug);
        }
      }

      if (nextIds.size > 0) {
        vercelFreeTierCache.ids = nextIds;
        vercelFreeTierCache.fetchedAt = Date.now();
      }
      return vercelFreeTierCache.ids;
    } catch {
      return vercelFreeTierCache.ids;
    } finally {
      vercelFreeTierCache.inFlight = null;
    }
  })();

  return vercelFreeTierCache.inFlight;
}

function toPerMillion(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Number((num * 1_000_000).toFixed(4));
}

function parsePricing(rawPricing: any): ModelPricing | null {
  if (!rawPricing || typeof rawPricing !== 'object') return null;
  const inputPerMillion = toPerMillion(rawPricing.input ?? rawPricing.prompt);
  const outputPerMillion = toPerMillion(rawPricing.output ?? rawPricing.completion);
  const cacheReadPerMillion = toPerMillion(rawPricing.input_cache_read);
  const cacheWritePerMillion = toPerMillion(rawPricing.input_cache_write);
  if (
    inputPerMillion === null &&
    outputPerMillion === null &&
    cacheReadPerMillion === null &&
    cacheWritePerMillion === null
  ) {
    return null;
  }
  return {
    inputPerMillion,
    outputPerMillion,
    cacheReadPerMillion,
    cacheWritePerMillion,
  };
}

function normalizeEffortValues(values: unknown): ReasoningEffort[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => String(v).trim().toLowerCase())
    .filter((v): v is ReasoningEffort => EFFORT_SET.has(v));
}

function parseGatewayReasoning(raw: any): ModelReasoningInfo | null {
  const options = Array.isArray(raw?.reasoning_options) ? raw.reasoning_options : [];
  const params = Array.isArray(raw?.supported_parameters) ? raw.supported_parameters : [];
  const tags = Array.isArray(raw?.tags) ? raw.tags : [];

  for (const opt of options) {
    if (opt?.type === 'effort') {
      const levels = normalizeEffortValues(opt.values);
      return {
        supported: true,
        type: 'effort',
        levels: levels.length > 0 ? levels : ['low', 'medium', 'high'],
      };
    }
    if (opt?.type === 'toggle') {
      return { supported: true, type: 'toggle' };
    }
    if (opt?.type === 'budget') {
      return { supported: true, type: 'budget', levels: ['low', 'medium', 'high'] };
    }
  }

  if (
    params.includes('reasoning_effort') ||
    params.includes('reasoning') ||
    params.includes('include_reasoning') ||
    tags.includes('reasoning')
  ) {
    return {
      supported: true,
      type: params.includes('reasoning_effort') ? 'effort' : 'toggle',
      ...(params.includes('reasoning_effort') ? { levels: ['low', 'medium', 'high'] } : {}),
    };
  }

  return null;
}

function parseOpenRouterReasoning(raw: any): ModelReasoningInfo | null {
  const params = Array.isArray(raw?.supported_parameters) ? raw.supported_parameters : [];
  if (params.includes('reasoning_effort')) {
    return { supported: true, type: 'effort', levels: ['low', 'medium', 'high'] };
  }
  if (params.includes('reasoning') || params.includes('include_reasoning')) {
    return { supported: true, type: 'toggle' };
  }
  return null;
}

function parseGatewayModel(raw: any): ModelDetails | null {
  const id = String(raw?.id || '').trim();
  if (!id) return null;
  const capabilities = new Set<string>();
  if (Array.isArray(raw?.tags)) {
    for (const tag of raw.tags) {
      if (typeof tag === 'string' && tag.trim()) capabilities.add(tag.trim());
    }
  }
  const params = Array.isArray(raw?.supported_parameters) ? raw.supported_parameters : [];
  if (params.includes('tools')) capabilities.add('tool-use');
  if (params.includes('structured_outputs') || params.includes('response_format')) {
    capabilities.add('structured-output');
  }

  const pricing = parsePricing(raw?.pricing);

  return {
    id,
    name: typeof raw?.name === 'string' ? raw.name.trim() : undefined,
    description: typeof raw?.description === 'string' ? raw.description.trim() : undefined,
    contextWindow: typeof raw?.context_window === 'number' ? raw.context_window : null,
    maxOutputTokens: typeof raw?.max_tokens === 'number' ? raw.max_tokens : null,
    inputModalities: Array.isArray(raw?.modalities?.input) ? raw.modalities.input : undefined,
    outputModalities: Array.isArray(raw?.modalities?.output) ? raw.modalities.output : undefined,
    capabilities: capabilities.size > 0 ? Array.from(capabilities) : undefined,
    pricing,
    reasoning: parseGatewayReasoning(raw),
    ...(isZeroCostPricing(pricing) ? { freeTier: true } : {}),
  };
}

function parseOpenRouterModel(raw: any): ModelDetails | null {
  const id = String(raw?.id || '').trim();
  if (!id) return null;
  const capabilities = new Set<string>();
  const params = Array.isArray(raw?.supported_parameters) ? raw.supported_parameters : [];
  if (params.includes('tools')) capabilities.add('tool-use');
  if (params.includes('structured_outputs') || params.includes('response_format')) {
    capabilities.add('structured-output');
  }
  const reasoning = parseOpenRouterReasoning(raw);
  if (reasoning?.supported) capabilities.add('reasoning');

  const pricing = parsePricing(raw?.pricing);

  return {
    id,
    name: typeof raw?.name === 'string' ? raw.name.trim() : undefined,
    description: typeof raw?.description === 'string' ? raw.description.trim() : undefined,
    contextWindow:
      typeof raw?.context_length === 'number'
        ? raw.context_length
        : typeof raw?.top_provider?.context_length === 'number'
          ? raw.top_provider.context_length
          : null,
    maxOutputTokens:
      typeof raw?.top_provider?.max_completion_tokens === 'number'
        ? raw.top_provider.max_completion_tokens
        : null,
    inputModalities: Array.isArray(raw?.architecture?.input_modalities)
      ? raw.architecture.input_modalities
      : undefined,
    outputModalities: Array.isArray(raw?.architecture?.output_modalities)
      ? raw.architecture.output_modalities
      : undefined,
    capabilities: capabilities.size > 0 ? Array.from(capabilities) : undefined,
    pricing,
    reasoning,
    ...(isZeroCostPricing(pricing) ? { freeTier: true } : {}),
  };
}

function mergeModelDetails(base: ModelDetails, enrichment?: ModelDetails | null): ModelDetails {
  if (!enrichment) return base;
  return {
    id: base.id,
    name: base.name || enrichment.name,
    description: base.description || enrichment.description,
    contextWindow: base.contextWindow ?? enrichment.contextWindow ?? null,
    maxOutputTokens: base.maxOutputTokens ?? enrichment.maxOutputTokens ?? null,
    inputModalities:
      base.inputModalities && base.inputModalities.length > 0
        ? base.inputModalities
        : enrichment.inputModalities,
    outputModalities:
      base.outputModalities && base.outputModalities.length > 0
        ? base.outputModalities
        : enrichment.outputModalities,
    capabilities:
      base.capabilities && base.capabilities.length > 0
        ? base.capabilities
        : enrichment.capabilities,
    pricing: base.pricing || enrichment.pricing || null,
    reasoning: base.reasoning || enrichment.reasoning || null,
    ...(base.freeTier || enrichment.freeTier ? { freeTier: true } : {}),
  };
}

function lookupCatalogMatch(
  catalog: Map<string, ModelDetails>,
  provider: AIProvider,
  modelId: string
): ModelDetails | undefined {
  const direct = catalog.get(modelId);
  if (direct) return direct;

  const prefixed = catalog.get(`${provider}/${modelId}`);
  if (prefixed) return prefixed;

  // Strip dated suffixes (e.g. claude-sonnet-4-20250514 -> claude-sonnet-4, gpt-4o-2024-08-06 -> gpt-4o)
  const withoutDate = modelId.replace(/-\d{8}$/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '');
  if (withoutDate !== modelId) {
    return catalog.get(`${provider}/${withoutDate}`) || catalog.get(withoutDate);
  }
  return undefined;
}

async function getPublicModelCatalog(): Promise<Map<string, ModelDetails>> {
  const now = Date.now();
  if (catalogCache.byId.size > 0 && now - catalogCache.fetchedAt < CATALOG_TTL_MS) {
    return catalogCache.byId;
  }
  if (catalogCache.byId.size === 0 && now - catalogCache.lastAttemptAt < NEGATIVE_CATALOG_TTL_MS) {
    return catalogCache.byId;
  }
  if (catalogCache.inFlight) {
    return catalogCache.inFlight;
  }

  catalogCache.lastAttemptAt = now;
  catalogCache.inFlight = (async () => {
    try {
      const nextMap = new Map<string, ModelDetails>();
      const [gwRes, orRes] = await Promise.allSettled([
        fetch('https://ai-gateway.vercel.sh/v1/models', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4000),
        }).then((r) => (r.ok ? (r.json() as Promise<{ data?: any[] }>) : null)),
        fetch('https://openrouter.ai/api/v1/models', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4000),
        }).then((r) => (r.ok ? (r.json() as Promise<{ data?: any[] }>) : null)),
      ]);

      if (orRes.status === 'fulfilled' && Array.isArray(orRes.value?.data)) {
        for (const raw of orRes.value.data) {
          const parsed = parseOpenRouterModel(raw);
          if (parsed) nextMap.set(parsed.id, parsed);
        }
      }
      if (gwRes.status === 'fulfilled' && Array.isArray(gwRes.value?.data)) {
        for (const raw of gwRes.value.data) {
          const parsed = parseGatewayModel(raw);
          if (parsed) {
            const existing = nextMap.get(parsed.id);
            nextMap.set(parsed.id, existing ? mergeModelDetails(parsed, existing) : parsed);
          }
        }
      }

      if (nextMap.size > 0) {
        catalogCache.byId = nextMap;
        catalogCache.fetchedAt = Date.now();
      }
      return catalogCache.byId;
    } finally {
      catalogCache.inFlight = null;
    }
  })();

  return catalogCache.inFlight;
}

export async function getCatalogDetailsForModels(
  entries: Array<{ provider: AIProvider; modelId: string }>
): Promise<Record<string, ModelDetails>> {
  if (entries.length === 0) return {};
  const needsCatalog = entries.some((e) => e.provider !== 'mock');
  const catalog = needsCatalog ? await getPublicModelCatalog().catch(() => new Map()) : new Map();

  const result: Record<string, ModelDetails> = {};
  for (const entry of entries) {
    const id = entry.modelId.trim();
    if (!id) continue;
    const match = lookupCatalogMatch(catalog, entry.provider, id);
    if (match) {
      result[`${entry.provider}:${id}`] = { ...match, id };
    }
  }
  return result;
}

function filterModelsByPurpose(ids: string[], provider: AIProvider, purpose: ProviderPurpose): string[] {
  const unique = Array.from(new Set(ids.map((s) => s.trim()).filter(Boolean)));
  if (purpose === 'embedding') {
    const emb = unique.filter((id) => /embed/i.test(id));
    return (emb.length > 0 ? emb : unique).sort();
  }

  // Chat: exclude non-chat models (embeddings, audio/tts, image gen, moderation, realtime)
  const excluded = /(embed|whisper|tts|dall-e|moderation|realtime|transcribe|sora|audio|image)/i;
  let chat = unique.filter((id) => !excluded.test(id));
  if (provider === 'openai') {
    const preferred = chat.filter((id) => /^(gpt-|o[1-9]|chatgpt-)/i.test(id));
    if (preferred.length > 0) chat = preferred;
  }
  return chat.sort();
}

async function buildCuratedDetails(
  provider: AIProvider,
  ids: string[]
): Promise<Record<string, ModelDetails>> {
  if (provider === 'mock') return {};
  const [catalog, vercelFreeTierIds] = await Promise.all([
    getPublicModelCatalog().catch(() => new Map()),
    provider === 'vercel-ai-gateway'
      ? getVercelFreeTierModelIds().catch(() => new Set<string>())
      : Promise.resolve(new Set<string>()),
  ]);
  const details: Record<string, ModelDetails> = {};
  for (const id of ids) {
    const match = lookupCatalogMatch(catalog, provider, id);
    const isFree = (provider === 'vercel-ai-gateway' && vercelFreeTierIds.has(id)) || isZeroCostPricing(match?.pricing);
    if (match) {
      details[id] = { ...match, id, ...(isFree ? { freeTier: true } : {}) };
    } else if (isFree) {
      details[id] = { id, freeTier: true };
    }
  }
  return details;
}

export async function discoverProviderModels(params: {
  provider: AIProvider;
  purpose: ProviderPurpose;
  apiKey: string;
  baseUrl?: string | null;
  allowLoopbackForTest?: boolean;
}): Promise<DiscoverModelsResult> {
  const { provider, purpose, apiKey, baseUrl, allowLoopbackForTest = false } = params;
  const curated = CURATED_MODELS[provider]?.[purpose] ?? [];

  if (provider === 'mock') {
    return { models: curated, modelDetails: {}, source: 'curated' };
  }

  const safeFetchFn = createSsrfSafeFetch({ allowLoopbackForTest });

  try {
    let url = '';
    const headers: Record<string, string> = { Accept: 'application/json' };

    if (provider === 'openai') {
      const root = (baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
      url = `${root}/models`;
      headers.Authorization = `Bearer ${apiKey}`;
    } else if (provider === 'anthropic') {
      const root = (baseUrl || 'https://api.anthropic.com/v1').replace(/\/$/, '');
      url = `${root}/models`;
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else if (provider === 'google') {
      const root = (baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
      url = `${root}/models`;
      headers['x-goog-api-key'] = apiKey;
    } else if (provider === 'openrouter') {
      const root = (baseUrl || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
      url = `${root}/models`;
      headers.Authorization = `Bearer ${apiKey}`;
    } else if (provider === 'vercel-ai-gateway') {
      const root = (baseUrl || 'https://ai-gateway.vercel.sh/v1').replace(/\/$/, '');
      url = `${root}/models`;
      headers.Authorization = `Bearer ${apiKey}`;
    } else if (provider === 'openai-compatible') {
      if (!baseUrl) {
        return {
          models: curated,
          modelDetails: await buildCuratedDetails(provider, curated),
          source: 'curated',
          warning: 'Base URL not provided; showing common models.',
        };
      }
      url = `${baseUrl.replace(/\/$/, '')}/models`;
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await safeFetchFn(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(8000),
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error('Authentication failed: invalid API key for this provider.');
    }
    if (!res.ok) {
      return {
        models: curated,
        modelDetails: await buildCuratedDetails(provider, curated),
        source: 'curated',
        warning: `Provider returned HTTP ${res.status}; showing curated models.`,
      };
    }

    const json = (await res.json()) as any;
    let rawIds: string[] = [];
    const liveDetailsMap = new Map<string, ModelDetails>();

    if (provider === 'google' && Array.isArray(json?.models)) {
      const targetMethod = purpose === 'embedding' ? 'embedContent' : 'generateContent';
      const matching = json.models.filter((m: any) =>
        Array.isArray(m?.supportedGenerationMethods)
          ? m.supportedGenerationMethods.includes(targetMethod)
          : true
      );
      for (const m of matching) {
        const id = String(m?.name || '').replace(/^models\//, '').trim();
        if (!id) continue;
        rawIds.push(id);
        liveDetailsMap.set(id, {
          id,
          name: typeof m?.displayName === 'string' ? m.displayName.trim() : undefined,
          description: typeof m?.description === 'string' ? m.description.trim() : undefined,
          contextWindow: typeof m?.inputTokenLimit === 'number' ? m.inputTokenLimit : null,
          maxOutputTokens: typeof m?.outputTokenLimit === 'number' ? m.outputTokenLimit : null,
          reasoning:
            m?.thinking === true
              ? { supported: true, type: 'effort', levels: ['low', 'medium', 'high'] }
              : null,
        });
      }
    } else if (Array.isArray(json?.data)) {
      let rows = json.data;
      if (provider === 'vercel-ai-gateway' && purpose === 'embedding') {
        const embByType = rows.filter(
          (m: any) => m?.type === 'embedding' || /embed/i.test(String(m?.id || ''))
        );
        if (embByType.length > 0) rows = embByType;
      } else if (provider === 'vercel-ai-gateway' && purpose === 'chat') {
        rows = rows.filter((m: any) => m?.type !== 'embedding');
      }

      for (const m of rows) {
        const id = String(m?.id || '').trim();
        if (!id) continue;
        rawIds.push(id);

        if (provider === 'vercel-ai-gateway') {
          const parsed = parseGatewayModel(m);
          if (parsed) liveDetailsMap.set(id, parsed);
        } else if (provider === 'openrouter') {
          const parsed = parseOpenRouterModel(m);
          if (parsed) liveDetailsMap.set(id, parsed);
        } else if (provider === 'anthropic') {
          liveDetailsMap.set(id, {
            id,
            name: typeof m?.display_name === 'string' ? m.display_name.trim() : undefined,
          });
        } else {
          // openai / openai-compatible (may still include extra fields if proxy)
          const parsed = parseGatewayModel(m);
          if (parsed) liveDetailsMap.set(id, parsed);
        }
      }
    }

    const filtered = filterModelsByPurpose(rawIds, provider, purpose);
    if (filtered.length === 0) {
      return {
        models: curated,
        modelDetails: await buildCuratedDetails(provider, curated),
        source: 'curated',
        warning: 'No matching models returned by provider; showing curated models.',
      };
    }

    const needsCatalogEnrichment =
      provider !== 'vercel-ai-gateway' && provider !== 'openrouter';
    const [catalog, vercelFreeTierIds] = await Promise.all([
      needsCatalogEnrichment ? getPublicModelCatalog().catch(() => new Map()) : Promise.resolve(new Map()),
      provider === 'vercel-ai-gateway'
        ? getVercelFreeTierModelIds().catch(() => new Set<string>())
        : Promise.resolve(new Set<string>()),
    ]);

    const modelDetails: Record<string, ModelDetails> = {};
    for (const id of filtered) {
      const live = liveDetailsMap.get(id) || { id };
      const enriched = needsCatalogEnrichment
        ? mergeModelDetails(live, lookupCatalogMatch(catalog, provider, id))
        : live;
      if (
        (provider === 'vercel-ai-gateway' && vercelFreeTierIds.has(id)) ||
        isZeroCostPricing(enriched.pricing)
      ) {
        modelDetails[id] = { ...enriched, freeTier: true };
      } else {
        modelDetails[id] = enriched;
      }
    }

    return { models: filtered, modelDetails, source: 'live' };
  } catch (err) {
    if (err instanceof SsrfBlockedError) {
      throw err;
    }
    if (err instanceof Error && err.message.startsWith('Authentication failed:')) {
      throw err;
    }
    return {
      models: curated,
      modelDetails: await buildCuratedDetails(provider, curated),
      source: 'curated',
      warning: 'Could not fetch live model list; showing curated models.',
    };
  }
}
