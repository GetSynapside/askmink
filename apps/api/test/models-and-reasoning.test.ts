import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreateAgentSchema, UpdateAccountAiSettingsSchema } from '@askmink/shared';
import { discoverProviderModels, resetModelCatalogCachesForTest } from '../src/ai/models.js';
import { buildChatProviderOptions } from '../src/ai/providers.js';

describe('Model Discovery Metadata & Reasoning Effort', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetModelCatalogCachesForTest();
  });

  it('extracts pricing, context window, modalities, and reasoning levels from Vercel AI Gateway', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: 'anthropic/claude-fable-5',
              name: 'Claude Fable 5',
              description: 'Reasoning model',
              context_window: 200000,
              max_tokens: 32000,
              type: 'language',
              tags: ['reasoning', 'tool-use'],
              modalities: { input: ['text', 'image'], output: ['text'] },
              supported_parameters: ['tools', 'reasoning'],
              reasoning_options: [
                { type: 'effort', values: ['low', 'medium', 'high', 'xhigh', 'max'] },
              ],
              pricing: {
                input: '0.00001',
                output: '0.00005',
                input_cache_read: '0.000001',
              },
            },
          ],
        }),
      }))
    );

    const res = await discoverProviderModels({
      provider: 'vercel-ai-gateway',
      purpose: 'chat',
      apiKey: 'test-key',
    });

    expect(res.source).toBe('live');
    expect(res.models).toEqual(['anthropic/claude-fable-5']);
    const details = res.modelDetails['anthropic/claude-fable-5'];
    expect(details).toBeDefined();
    expect(details?.contextWindow).toBe(200000);
    expect(details?.maxOutputTokens).toBe(32000);
    expect(details?.pricing?.inputPerMillion).toBe(10);
    expect(details?.pricing?.outputPerMillion).toBe(50);
    expect(details?.pricing?.cacheReadPerMillion).toBe(1);
    expect(details?.inputModalities).toEqual(['text', 'image']);
    expect(details?.reasoning).toEqual({
      supported: true,
      type: 'effort',
      levels: ['low', 'medium', 'high', 'xhigh', 'max'],
    });
  });

  it('extracts pricing and reasoning support from OpenRouter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: 'openai/o4-mini',
              name: 'OpenAI o4-mini',
              context_length: 200000,
              top_provider: { max_completion_tokens: 100000 },
              architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
              supported_parameters: ['tools', 'reasoning', 'reasoning_effort'],
              pricing: { prompt: '0.0000011', completion: '0.0000044' },
            },
          ],
        }),
      }))
    );

    const res = await discoverProviderModels({
      provider: 'openrouter',
      purpose: 'chat',
      apiKey: 'test-key',
    });

    expect(res.source).toBe('live');
    const details = res.modelDetails['openai/o4-mini'];
    expect(details?.pricing?.inputPerMillion).toBe(1.1);
    expect(details?.pricing?.outputPerMillion).toBe(4.4);
    expect(details?.contextWindow).toBe(200000);
    expect(details?.maxOutputTokens).toBe(100000);
    expect(details?.reasoning).toEqual({
      supported: true,
      type: 'effort',
      levels: ['low', 'medium', 'high'],
    });
  });

  it('builds providerOptions for anthropic and google reasoning effort', () => {
    expect(
      buildChatProviderOptions({
        provider: 'anthropic',
        apiKey: 'k',
        model: 'claude-sonnet-4-20250514',
        reasoningEffort: 'medium',
      })
    ).toEqual({
      anthropic: { thinking: { type: 'enabled', budgetTokens: 8192 } },
    });

    expect(
      buildChatProviderOptions({
        provider: 'google',
        apiKey: 'k',
        model: 'gemini-2.5-flash',
        reasoningEffort: 'low',
      })
    ).toEqual({
      google: { thinkingConfig: { thinkingBudget: 2048 } },
    });

    expect(
      buildChatProviderOptions({
        provider: 'anthropic',
        apiKey: 'k',
        model: 'claude-sonnet-4-20250514',
        reasoningEffort: 'none',
      })
    ).toBeUndefined();
  });

  it('validates chatReasoningEffort in shared schemas', () => {
    const agentOk = CreateAgentSchema.safeParse({
      name: 'Support Agent',
      chatReasoningEffort: 'high',
    });
    expect(agentOk.success).toBe(true);

    const wsOk = UpdateAccountAiSettingsSchema.safeParse({
      chatReasoningEffort: 'xhigh',
    });
    expect(wsOk.success).toBe(true);

    const invalid = UpdateAccountAiSettingsSchema.safeParse({
      chatReasoningEffort: 'turbo',
    });
    expect(invalid.success).toBe(false);
  });

  it('marks Vercel AI Gateway Free Credit and zero-cost models with freeTier: true', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes('vercel.com/ai-gateway/models?freeTier=true')) {
          return {
            ok: true,
            status: 200,
            text: async () =>
              '{\\"copyString\\":\\"alibaba/qwen4-35b-a3b\\",\\"availableToFreeTier\\":true},{\\"copyString\\":\\"alibaba/qwen3-embedding-8b\\",\\"availableToFreeTier\\":true},{\\"copyString\\":\\"openai/gpt-4o\\",\\"availableToFreeTier\\":false}',
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                id: 'alibaba/qwen4-35b-a3b',
                type: 'language',
                pricing: { input: '0.00000006', output: '0.00000036' },
              },
              {
                id: 'stealth/tinsel-alpha',
                type: 'language',
                pricing: { input: '0', output: '0' },
              },
              {
                id: 'openai/gpt-4o',
                type: 'language',
                pricing: { input: '0.0000025', output: '0.00001' },
              },
            ],
          }),
        };
      })
    );

    const res = await discoverProviderModels({
      provider: 'vercel-ai-gateway',
      purpose: 'chat',
      apiKey: 'test-key',
    });

    expect(res.modelDetails['alibaba/qwen4-35b-a3b']?.freeTier).toBe(true);
    expect(res.modelDetails['stealth/tinsel-alpha']?.freeTier).toBe(true);
    expect(res.modelDetails['openai/gpt-4o']?.freeTier).toBeUndefined();
  });
});
