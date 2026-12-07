import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ChevronDown,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ModelDetails,
  ReasoningEffort,
} from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import { ModelMetaBadges } from '@/components/ModelMetaBadges';
import { ByokProviderModelsTable } from '@/components/ByokProviderModelsTable';
import { formatTimestamp } from '@/components/DataTableControls';
import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import {
  Button,
  buttonVariants,
} from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  BackgroundSyncIndicator,
  ByokSectionSkeleton,
  Skeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';

const PROVIDER_DEFAULT_MODELS: Record<string, { baseUrl?: string }> = {
  'vercel-ai-gateway': { baseUrl: 'https://ai-gateway.vercel.sh/v1' },
  openai: { baseUrl: '' },
  anthropic: { baseUrl: '' },
  google: { baseUrl: '' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1' },
  'openai-compatible': { baseUrl: '' },
};

const CHAT_PROVIDER_OPTIONS = [
  { value: 'vercel-ai-gateway', label: 'Vercel AI Gateway' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic (Claude)' },
  { value: 'google', label: 'Google AI Studio (Gemini)' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'openai-compatible', label: 'OpenAI-Compatible (Ollama / LM Studio)' },
] as const;

const EMBEDDING_PROVIDER_OPTIONS = [
  { value: 'vercel-ai-gateway', label: 'Vercel AI Gateway' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'google', label: 'Google AI Studio (Gemini)' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'openai-compatible', label: 'OpenAI-Compatible (Ollama / LM Studio)' },
] as const;

type ByokAiSettingsPayload = {
  settings: any;
  keys: any[];
  modelDetails?: Record<string, ModelDetails>;
};

function isFreeTierModel(details?: ModelDetails | null): boolean {
  if (!details) return false;
  if (details.freeTier) return true;
  const pricing = details.pricing;
  if (!pricing) return false;
  return (
    pricing.inputPerMillion === 0 &&
    (pricing.outputPerMillion === 0 || pricing.outputPerMillion == null)
  );
}

function ProviderAddModelCommandDialog({
  keyItem,
  open,
  existingModels,
  t,
  onAddModel,
  onClose,
}: {
  keyItem: any | null;
  open: boolean;
  existingModels: string[];
  t?: Record<string, string>;
  onAddModel: (modelId: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [freeTierOnly, setFreeTierOnly] = useState(false);

  useEffect(() => {
    if (open) {
      setSearch('');
      setFreeTierOnly(false);
    }
  }, [open, keyItem?.id]);

  const discoverKey =
    open && keyItem ? `provider-keys/${keyItem.id}/discover-models` : null;

  const {
    data: discovered,
    isLoading,
    isValidating,
    error,
    refresh,
  } = useCachedQuery<{
    models: string[];
    modelDetails?: Record<string, ModelDetails>;
    source: 'live' | 'curated';
  }>(discoverKey, () =>
    apiRequest<{
      models: string[];
      modelDetails?: Record<string, ModelDetails>;
      source: 'live' | 'curated';
    }>('/api/provider-keys/discover-models', {
      method: 'POST',
      body: {
        provider: keyItem!.provider,
        purpose: keyItem!.purpose,
        keyId: keyItem!.id,
      },
    })
  );

  const availableModels = discovered?.models || [];
  const discoveredDetails = discovered?.modelDetails || {};
  const source = discovered?.source || null;

  function handlePick(modelId: string) {
    const trimmed = modelId.trim();
    if (!trimmed || existingModels.includes(trimmed)) return;
    onAddModel(trimmed);
    onClose();
  }

  const allRemaining = availableModels.filter((m) => !existingModels.includes(m));
  const freeTierCount = allRemaining.filter((m) => isFreeTierModel(discoveredDetails[m])).length;
  const remaining = freeTierOnly
    ? allRemaining.filter((m) => isFreeTierModel(discoveredDetails[m]))
    : allRemaining;
  const trimmedSearch = search.trim();
  const canAddCustom =
    trimmedSearch.length > 0 &&
    !existingModels.includes(trimmedSearch) &&
    !allRemaining.some((m) => m.toLowerCase() === trimmedSearch.toLowerCase());

  return (
    <CommandDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={`${t?.byokAddModelToProvider || 'Add model to'} ${keyItem?.label || ''}`}
      description={keyItem ? `${keyItem.provider} · ••••${keyItem.keyLast4}` : undefined}
      contentClassName="max-w-2xl w-[calc(100vw-2rem)]"
    >
      <CommandInput
        value={search}
        onValueChange={setSearch}
        placeholder={t?.byokSearchOrTypeModelPh || 'Search or type custom model ID...'}
      />
      {!isLoading && (freeTierCount > 0 || keyItem?.provider === 'vercel-ai-gateway') && (
        <div className="px-3.5 py-2 border-b border-border flex items-center justify-between gap-2 bg-muted/20">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={freeTierCount === 0}
              onClick={() => setFreeTierOnly((prev) => !prev)}
              aria-pressed={freeTierOnly}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
                freeTierCount === 0
                  ? 'bg-muted/50 text-muted-foreground border-border cursor-not-allowed opacity-70'
                  : freeTierOnly
                    ? 'bg-emerald-600 text-white border-emerald-600 cursor-pointer'
                    : 'bg-background text-foreground border-border hover:bg-muted cursor-pointer'
              )}
            >
              <span>{t?.byokFilterFreeTier || 'Free Credit'}</span>
              <span
                className={cn(
                  'tabular-nums text-[10px] rounded-full px-1.5 py-0',
                  freeTierOnly && freeTierCount > 0
                    ? 'bg-white/20 text-white'
                    : 'bg-muted text-muted-foreground'
                )}
              >
                {freeTierCount}
              </span>
            </button>
          </div>
          {isValidating && (
            <BackgroundSyncIndicator active label={t?.syncing || 'Updating...'} />
          )}
        </div>
      )}
      {isValidating && !isLoading && freeTierCount === 0 && keyItem?.provider !== 'vercel-ai-gateway' && (
        <div className="px-3.5 py-1.5 border-b border-border bg-muted/30 flex items-center justify-between">
          <BackgroundSyncIndicator active label={t?.syncing || 'Updating...'} />
        </div>
      )}
      {error && (
        <div className="px-3 pt-2 flex items-center justify-between gap-2">
          <Alert variant="destructive" className="flex-1 flex items-center justify-between gap-2">
            <AlertDescription className="text-xs">{error.message || 'Failed to list models'}</AlertDescription>
            <Button type="button" variant="outline" size="xs" onClick={() => void refresh()}>
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>{t?.retry || 'Retry'}</span>
            </Button>
          </Alert>
        </div>
      )}
      <CommandList className="max-h-[60vh]">
        {isLoading ? (
          <div className="p-2.5 space-y-1.5" aria-busy="true">
            <div className="px-2 py-1 flex items-center gap-2 text-xs text-muted-foreground">
              <Spinner size="xs" decorative />
              <span>{t?.byokFetchingModels || 'Listing models...'}</span>
            </div>
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="px-2.5 py-2 flex items-center justify-between gap-3">
                <Skeleton className={cn('h-3.5', idx % 2 === 0 ? 'w-44' : 'w-56')} />
                <Skeleton className="h-3 w-10" />
              </div>
            ))}
          </div>
        ) : (
          <>
            <CommandEmpty>
              {canAddCustom ? (
                <button
                  type="button"
                  onClick={() => handlePick(trimmedSearch)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>
                    {t?.add || 'Add'} <code className="font-mono">{trimmedSearch}</code>
                  </span>
                </button>
              ) : (
                t?.byokAllModelsAdded || 'No matching models found.'
              )}
            </CommandEmpty>
            {canAddCustom && remaining.length > 0 && (
              <CommandGroup heading={t?.byokCustomModelGroup || 'Custom model'}>
                <CommandItem
                  value={`__custom__${trimmedSearch}`}
                  onSelect={() => handlePick(trimmedSearch)}
                >
                  <Plus className="size-3.5 mr-2 text-muted-foreground" aria-hidden="true" />
                  <span className="font-mono text-xs">{trimmedSearch}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {remaining.length > 0 && (
              <CommandGroup
                heading={
                  source === 'live'
                    ? `${keyItem?.label || ''} — ${t?.byokModelsLiveBadge || 'Provider API'}`
                    : `${keyItem?.label || ''} — ${t?.byokModelsCuratedBadge || 'Suggested'}`
                }
              >
                {remaining.map((modelId) => {
                  const details = discoveredDetails[modelId];
                  return (
                    <CommandItem
                      key={modelId}
                      value={`${modelId} ${details?.name || ''}`}
                      onSelect={() => handlePick(modelId)}
                      className="flex items-start justify-between gap-3 py-2"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs truncate">{modelId}</span>
                          {details?.name && details.name !== modelId && (
                            <span className="text-[11px] text-muted-foreground truncate">
                              {details.name}
                            </span>
                          )}
                        </div>
                        <ModelMetaBadges details={details} />
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0 pt-0.5">
                        + {t?.add || 'Add'}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}

function ByokPurposeSection({
  purpose,
  settings,
  keys,
  modelDetails,
  t,
  onAddProviderClick,
  onMutateOptimistic,
  onBackgroundSync,
  onNotify,
  pendingAddModelKeyId,
  onConsumePendingAddModel,
}: {
  purpose: 'chat' | 'embedding';
  settings: any;
  keys: any[];
  modelDetails?: Record<string, ModelDetails>;
  t?: Record<string, string>;
  onAddProviderClick: () => void;
  onMutateOptimistic: (
    updater: (prev: ByokAiSettingsPayload | undefined) => ByokAiSettingsPayload
  ) => ByokAiSettingsPayload | undefined;
  onBackgroundSync: (syncAgents?: boolean) => Promise<void>;
  onNotify: (notice: { type: 'ok' | 'err' | 'info'; text: string }) => void;
  pendingAddModelKeyId?: string | null;
  onConsumePendingAddModel?: () => void;
}) {
  const isChat = purpose === 'chat';
  const activeKeyId = isChat
    ? settings?.chatProviderKeyId || ''
    : settings?.embeddingProviderKeyId || '';
  const activeModel = isChat
    ? settings?.chatModel || ''
    : settings?.embeddingModel || '';
  const [saving, setSaving] = useState(false);
  const [syncingTokens, setSyncingTokens] = useState<Record<string, boolean>>({});
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [addingModelForKeyId, setAddingModelForKeyId] = useState<string | null>(null);

  useEffect(() => {
    if (pendingAddModelKeyId && keys.some((k) => k.id === pendingAddModelKeyId)) {
      setExpandedKeys((prev) => ({ ...prev, [pendingAddModelKeyId]: true }));
      setAddingModelForKeyId(pendingAddModelKeyId);
      onConsumePendingAddModel?.();
    }
  }, [pendingAddModelKeyId, keys, onConsumePendingAddModel]);
  const [editingKey, setEditingKey] = useState<any | null>(null);
  const [keyPendingDelete, setKeyPendingDelete] = useState<any | null>(null);
  const [confirmEmbeddingSwitch, setConfirmEmbeddingSwitch] = useState<{
    keyItem: any;
    modelId: string;
  } | null>(null);
  const [confirmChatSwitch, setConfirmChatSwitch] = useState<{
    keyItem: any;
    modelId: string;
  } | null>(null);

  const sortedKeys = useMemo(() => {
    return [...keys].sort((a, b) => {
      const aActive = a.id === activeKeyId ? 0 : 1;
      const bActive = b.id === activeKeyId ? 0 : 1;
      return aActive - bActive;
    });
  }, [keys, activeKeyId]);

  const hasAnyExistingEmbeddingModels =
    !isChat &&
    keys.some(
      (k) =>
        (Array.isArray(k.enabledModels) && k.enabledModels.length > 0) ||
        Boolean(k.defaultModel)
    );

  function markSyncing(token: string, active: boolean) {
    setSyncingTokens((prev) => {
      if (active) return { ...prev, [token]: true };
      const next = { ...prev };
      delete next[token];
      return next;
    });
  }

  async function activateModel(keyItem: any, modelId: string, confirmReindex = false) {
    const syncToken = `${keyItem.id}:${modelId}`;
    const prevSnapshot = onMutateOptimistic((prev) => {
      const current = prev || { settings: settings || {}, keys };
      return {
        ...current,
        settings: {
          ...current.settings,
          ...(isChat
            ? { chatProviderKeyId: keyItem.id, chatModel: modelId }
            : { embeddingProviderKeyId: keyItem.id, embeddingModel: modelId }),
        },
      };
    });

    setConfirmEmbeddingSwitch(null);
    setSaving(true);
    markSyncing(syncToken, true);

    try {
      const patch: Record<string, unknown> = isChat
        ? { chatProviderKeyId: keyItem.id, chatModel: modelId }
        : {
            embeddingProviderKeyId: keyItem.id,
            embeddingModel: modelId,
            confirmReindex,
          };
      const res = await apiRequest<{ settings?: any }>('/api/account/ai-settings', {
        method: 'PATCH',
        body: patch,
      });
      if (res?.settings) {
        onMutateOptimistic((prev) => ({
          settings: res.settings,
          keys: prev?.keys || keys,
          modelDetails: prev?.modelDetails,
        }));
      }
      onNotify({
        type: 'ok',
        text: isChat
          ? t?.byokSavedChatMsg || `Active chat model set to ${modelId}.`
          : confirmReindex
            ? t?.byokSavedEmbeddingReindexMsg ||
              `Active embedding model switched to ${modelId} and re-indexing queued.`
            : t?.byokSavedEmbeddingMsg || `Active embedding model set to ${modelId}.`,
      });
      void onBackgroundSync(true);
    } catch (err: any) {
      if (prevSnapshot) {
        onMutateOptimistic(() => prevSnapshot);
      }
      if (!isChat && err.status === 409 && err.data?.error === 'EMBEDDING_REINDEX_REQUIRED') {
        setConfirmEmbeddingSwitch({ keyItem, modelId });
      } else {
        onNotify({ type: 'err', text: err.message });
      }
    } finally {
      markSyncing(syncToken, false);
      setSaving(false);
    }
  }

  async function updateReasoningEffort(effort: ReasoningEffort | null) {
    if (!isChat) return;
    const prevSnapshot = onMutateOptimistic((prev) => {
      const current = prev || { settings: settings || {}, keys, modelDetails };
      return {
        ...current,
        settings: {
          ...current.settings,
          chatReasoningEffort: effort,
        },
      };
    });
    setSaving(true);
    try {
      const res = await apiRequest<{ settings?: any }>('/api/account/ai-settings', {
        method: 'PATCH',
        body: { chatReasoningEffort: effort },
      });
      if (res?.settings) {
        onMutateOptimistic((prev) => ({
          settings: res.settings,
          keys: prev?.keys || keys,
          modelDetails: prev?.modelDetails,
        }));
      }
      onNotify({
        type: 'ok',
        text: t?.byokReasoningSavedMsg || 'Reasoning effort updated.',
      });
      void onBackgroundSync(true);
    } catch (err: any) {
      if (prevSnapshot) {
        onMutateOptimistic(() => prevSnapshot);
      }
      onNotify({ type: 'err', text: err?.message || 'Failed to update reasoning effort' });
    } finally {
      setSaving(false);
    }
  }

  function handleChatModelClick(keyItem: any, modelId: string) {
    const isCurrentlyActive = keyItem.id === activeKeyId && modelId === activeModel;
    if (isCurrentlyActive) return;
    setConfirmChatSwitch({ keyItem, modelId });
  }

  function handleEmbeddingModelClick(keyItem: any, modelId: string) {
    const isCurrentlyActive = keyItem.id === activeKeyId && modelId === activeModel;
    if (isCurrentlyActive) return;

    if (activeKeyId && activeModel) {
      setConfirmEmbeddingSwitch({ keyItem, modelId });
    } else {
      void activateModel(keyItem, modelId, false);
    }
  }

  function handleAddModelToKey(keyItem: any, newModelId: string) {
    const current: string[] =
      Array.isArray(keyItem.enabledModels) && keyItem.enabledModels.length > 0
        ? keyItem.enabledModels
        : keyItem.defaultModel
          ? [keyItem.defaultModel]
          : [];
    const nextModels = Array.from(new Set([...current, newModelId]));
    const shouldAutoActivateEmbedding =
      !isChat &&
      (!activeKeyId || !hasAnyExistingEmbeddingModels || (activeKeyId === keyItem.id && !activeModel));
    const shouldAutoActivateChat =
      isChat && (!activeKeyId || (activeKeyId === keyItem.id && !activeModel));
    const syncToken = `${keyItem.id}:${newModelId}`;

    // Optimistic update: card & model appear instantly before server returns
    const prevSnapshot = onMutateOptimistic((prev) => {
      const base = prev || { settings: settings || {}, keys };
      const nextKeys = (base.keys || []).map((item: any) =>
        item.id === keyItem.id
          ? { ...item, enabledModels: nextModels, defaultModel: nextModels[0] }
          : item
      );
      const nextSettings = {
        ...base.settings,
        ...(shouldAutoActivateEmbedding
          ? { embeddingProviderKeyId: keyItem.id, embeddingModel: newModelId }
          : {}),
        ...(shouldAutoActivateChat
          ? { chatProviderKeyId: keyItem.id, chatModel: newModelId }
          : {}),
      };
      return { settings: nextSettings, keys: nextKeys };
    });

    markSyncing(syncToken, true);

    void (async () => {
      try {
        const keyPatchRes = await apiRequest<{ item?: any }>(`/api/provider-keys/${keyItem.id}`, {
          method: 'PATCH',
          body: {
            enabledModels: nextModels,
            defaultModel: nextModels[0],
          },
        });

        let settingsRes: { settings?: any } | null = null;
        if (shouldAutoActivateEmbedding) {
          settingsRes = await apiRequest<{ settings?: any }>('/api/account/ai-settings', {
            method: 'PATCH',
            body: {
              embeddingProviderKeyId: keyItem.id,
              embeddingModel: newModelId,
              confirmReindex: false,
            },
          });
        } else if (shouldAutoActivateChat) {
          settingsRes = await apiRequest<{ settings?: any }>('/api/account/ai-settings', {
            method: 'PATCH',
            body: {
              chatProviderKeyId: keyItem.id,
              chatModel: newModelId,
            },
          });
        }

        if (keyPatchRes?.item || settingsRes?.settings) {
          onMutateOptimistic((prev) => ({
            settings: settingsRes?.settings || prev?.settings || settings,
            keys: (prev?.keys || []).map((item: any) =>
              item.id === keyItem.id && keyPatchRes?.item ? keyPatchRes.item : item
            ),
          }));
        }

        onNotify({
          type: 'ok',
          text: t?.byokModelAddedMsg || `Model "${newModelId}" added to ${keyItem.label}.`,
        });
        void onBackgroundSync(true);
      } catch (err: any) {
        if (prevSnapshot) {
          onMutateOptimistic(() => prevSnapshot);
        }
        onNotify({ type: 'err', text: err?.message || 'Failed to add model' });
      } finally {
        markSyncing(syncToken, false);
      }
    })();
  }

  function handleRemoveModelFromKey(keyItem: any, modelId: string) {
    const current: string[] =
      Array.isArray(keyItem.enabledModels) && keyItem.enabledModels.length > 0
        ? keyItem.enabledModels
        : keyItem.defaultModel
          ? [keyItem.defaultModel]
          : [];
    const nextModels = current.filter((m) => m !== modelId);
    const syncToken = `${keyItem.id}:${modelId}`;

    const prevSnapshot = onMutateOptimistic((prev) => {
      const base = prev || { settings: settings || {}, keys };
      return {
        ...base,
        keys: (base.keys || []).map((item: any) =>
          item.id === keyItem.id
            ? {
                ...item,
                enabledModels: nextModels,
                defaultModel: nextModels[0] ?? null,
              }
            : item
        ),
      };
    });

    markSyncing(syncToken, true);

    void (async () => {
      try {
        await apiRequest(`/api/provider-keys/${keyItem.id}`, {
          method: 'PATCH',
          body: {
            enabledModels: nextModels,
            ...(nextModels[0] ? { defaultModel: nextModels[0] } : {}),
          },
        });
        void onBackgroundSync(true);
      } catch (err: any) {
        if (prevSnapshot) {
          onMutateOptimistic(() => prevSnapshot);
        }
        onNotify({ type: 'err', text: err?.message || 'Failed to remove model' });
      } finally {
        markSyncing(syncToken, false);
      }
    })();
  }

  function handleConfirmDeleteKey() {
    if (!keyPendingDelete) return;
    const target = keyPendingDelete;
    setKeyPendingDelete(null);

    const prevSnapshot = onMutateOptimistic((prev) => {
      const base = prev || { settings: settings || {}, keys };
      return {
        ...base,
        keys: (base.keys || []).filter((item: any) => item.id !== target.id),
      };
    });

    void (async () => {
      try {
        await apiRequest(`/api/provider-keys/${target.id}`, { method: 'DELETE' });
        void onBackgroundSync(true);
      } catch (err: any) {
        if (prevSnapshot) {
          onMutateOptimistic(() => prevSnapshot);
        }
        onNotify({ type: 'err', text: err?.message || 'Failed to delete provider' });
      }
    })();
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <p className="text-xs text-muted-foreground leading-relaxed">
          {isChat
            ? t?.byokChatCardDesc || 'Used by agents in your account to generate answers and run tools.'
            : t?.byokEmbeddingCardDesc ||
              'Used for knowledge indexing & search. Only one embedding model can be active at a time.'}
        </p>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={onAddProviderClick}
          className="shrink-0"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>
            {isChat
              ? t?.byokAddChatProviderBtn || 'Add Chat Provider'
              : t?.byokAddEmbeddingProviderBtn || 'Add Embedding Provider'}
          </span>
        </Button>
      </div>

      {keys.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center space-y-3">
          <p className="text-xs text-muted-foreground">
            {isChat
              ? t?.byokEmptyChatDesc || 'No chat provider registered yet.'
              : t?.byokEmptyEmbeddingDesc || 'No embedding provider registered yet.'}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={onAddProviderClick}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>
              {isChat
                ? t?.byokAddChatProviderBtn || 'Add Chat Provider'
                : t?.byokAddEmbeddingProviderBtn || 'Add Embedding Provider'}
            </span>
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedKeys.map((k) => {
            const isActiveKey = k.id === activeKeyId;
            const isExpanded = expandedKeys[k.id] ?? isActiveKey;
            const keyModels: string[] =
              Array.isArray(k.enabledModels) && k.enabledModels.length > 0
                ? k.enabledModels
                : k.defaultModel
                  ? [k.defaultModel]
                  : [];
            const customHost = (() => {
              if (!k.baseUrl) return '';
              const defaultUrl = PROVIDER_DEFAULT_MODELS[k.provider]?.baseUrl || '';
              if (defaultUrl && k.baseUrl === defaultUrl) return '';
              try {
                return new URL(k.baseUrl).host;
              } catch {
                return k.baseUrl;
              }
            })();

            return (
              <Collapsible
                key={k.id}
                open={isExpanded}
                onOpenChange={(nextOpen) =>
                  setExpandedKeys((prev) => ({ ...prev, [k.id]: nextOpen }))
                }
              >
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-3">
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="min-w-0 flex-1 flex items-start gap-2 text-left group cursor-pointer"
                        >
                          <ChevronDown
                            className={cn(
                              'size-4 mt-0.5 shrink-0 text-muted-foreground transition-transform duration-150',
                              !isExpanded && '-rotate-90'
                            )}
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <CardTitle className="truncate">{k.label}</CardTitle>
                              {isActiveKey && (
                                <Badge variant="secondary" className="text-[10px] shrink-0">
                                  {t?.byokActiveBadge || 'Default'}
                                </Badge>
                              )}
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                ({keyModels.length})
                              </span>
                            </div>
                            <CardDescription className="font-mono truncate">
                              {k.provider} · ••••{k.keyLast4}
                              {customHost ? ` · ${customHost}` : ''}
                            </CardDescription>
                          </div>
                        </button>
                      </CollapsibleTrigger>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setExpandedKeys((prev) => ({ ...prev, [k.id]: true }));
                            setAddingModelForKeyId(k.id);
                          }}
                        >
                          <Plus className="size-3" aria-hidden="true" />
                          <span>{t?.byokAddModelInlineBtn || 'Add model'}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t?.byokEditProviderBtn || `Details & edit ${k.label}`}
                          title={t?.byokEditProviderBtn || 'Details & edit'}
                          onClick={() => setEditingKey(k)}
                          className="text-muted-foreground hover:text-foreground shrink-0"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete ${k.label}`}
                          onClick={() => setKeyPendingDelete(k)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>

                  <CollapsibleContent>
                    <Separator />

                    <CardContent className="pt-3">
                      {keyModels.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-2">
                          {t?.byokNoModelsInProvider || 'No models added yet. Click "Add model" above.'}
                        </p>
                      ) : (
                        <ByokProviderModelsTable
                          keyItem={k}
                          purpose={purpose}
                          isActiveKey={isActiveKey}
                          activeModel={activeModel}
                          keyModels={keyModels}
                          modelDetails={modelDetails}
                          chatReasoningEffort={settings?.chatReasoningEffort}
                          saving={saving}
                          syncingTokens={syncingTokens}
                          t={t}
                          onActivateModel={(m) =>
                            isChat
                              ? handleChatModelClick(k, m)
                              : handleEmbeddingModelClick(k, m)
                          }
                          onRemoveModel={(m) => handleRemoveModelFromKey(k, m)}
                          onChangeReasoningEffort={(effort) => void updateReasoningEffort(effort)}
                        />
                      )}
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            );
          })}
        </div>
      )}

      {/* Command palette dialog to add a model to a provider */}
      {(() => {
        const targetKey = keys.find((k) => k.id === addingModelForKeyId) || null;
        const targetModels: string[] = targetKey
          ? Array.isArray(targetKey.enabledModels) && targetKey.enabledModels.length > 0
            ? targetKey.enabledModels
            : targetKey.defaultModel
              ? [targetKey.defaultModel]
              : []
          : [];
        return (
          <ProviderAddModelCommandDialog
            keyItem={targetKey}
            open={targetKey !== null}
            existingModels={targetModels}
            t={t}
            onAddModel={(m) => handleAddModelToKey(targetKey, m)}
            onClose={() => setAddingModelForKeyId(null)}
          />
        );
      })()}

      <ByokEditProviderDialog
        keyItem={editingKey}
        open={editingKey !== null}
        isActiveKey={Boolean(editingKey && editingKey.id === activeKeyId)}
        t={t}
        onClose={() => setEditingKey(null)}
        onProviderUpdated={(updatedItem) => {
          onMutateOptimistic((prev) => {
            const base = prev || { settings: settings || {}, keys, modelDetails };
            return {
              ...base,
              keys: (base.keys || []).map((item: any) =>
                item.id === updatedItem.id ? updatedItem : item
              ),
            };
          });
          onNotify({
            type: 'ok',
            text: t?.byokProviderUpdatedMsg || 'Provider details updated.',
          });
          void onBackgroundSync(true);
        }}
      />

      {/* Delete Provider Key Confirmation */}
      <AlertDialog
        open={keyPendingDelete !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setKeyPendingDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t?.byokDeleteProviderTitle || 'Delete provider key?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t?.byokDeleteProviderDesc ||
                'This provider key and its model list will be permanently removed:'}{' '}
              <strong className="text-foreground">{keyPendingDelete?.label}</strong>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t?.cancel || 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteKey}
              className={buttonVariants({ variant: 'destructive' })}
            >
              {t?.confirmDelete || 'Confirm Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation dialog when switching active Chat model */}
      <AlertDialog
        open={confirmChatSwitch !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setConfirmChatSwitch(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t?.byokConfirmActivateChatTitle || 'Activate chat model?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t?.byokConfirmActivateChatDesc ||
                'Agents inheriting global account settings will switch to:'}{' '}
              <code className="font-mono font-medium text-foreground">
                {confirmChatSwitch?.modelId}
              </code>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>{t?.cancel || 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={() => {
                if (confirmChatSwitch) {
                  const target = confirmChatSwitch;
                  setConfirmChatSwitch(null);
                  void activateModel(target.keyItem, target.modelId, false);
                }
              }}
            >
              {t?.byokActivateBtn || 'Set as default'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirmation dialog when switching active Embedding model */}
      <Dialog
        open={confirmEmbeddingSwitch !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setConfirmEmbeddingSwitch(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t?.byokReindexWarningTitle || 'Re-indexing required for new embedding model'}
            </DialogTitle>
            <DialogDescription>
              {t?.byokSwitchEmbeddingExplain ||
                `Changing the active embedding model to "${confirmEmbeddingSwitch?.modelId}" will invalidate all existing embeddings. You will need to reprocess all knowledge embeddings with the new model.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              autoFocus
              disabled={saving}
              onClick={() => setConfirmEmbeddingSwitch(null)}
            >
              {t?.cancel || 'Cancel'}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={saving}
              onClick={() => {
                if (confirmEmbeddingSwitch) {
                  void activateModel(
                    confirmEmbeddingSwitch.keyItem,
                    confirmEmbeddingSwitch.modelId,
                    true
                  );
                }
              }}
            >
              {saving && <Spinner size="xs" decorative />}
              <span>
                {saving
                  ? t?.saving || 'Saving...'
                  : t?.byokConfirmReindex || 'Confirm & Reprocess All Embeddings'}
              </span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ByokEditProviderDialog({
  keyItem,
  open,
  isActiveKey,
  t,
  onClose,
  onProviderUpdated,
}: {
  keyItem: any | null;
  open: boolean;
  isActiveKey: boolean;
  t?: Record<string, string>;
  onClose: () => void;
  onProviderUpdated: (item: any) => void;
}) {
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && keyItem) {
      setLabel(keyItem.label || '');
      setBaseUrl(keyItem.baseUrl || '');
      setApiKey('');
      setError(null);
    }
  }, [open, keyItem]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!keyItem) return;
    if (label.trim().length < 2) {
      setError(t?.byokLabelMinError || 'Label must be at least 2 characters.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        label: label.trim(),
        baseUrl: baseUrl.trim() ? baseUrl.trim() : null,
      };
      if (apiKey.trim()) {
        body.apiKey = apiKey.trim();
      }
      const res = await apiRequest<{ item: any }>(`/api/provider-keys/${keyItem.id}`, {
        method: 'PATCH',
        body,
      });
      if (res?.item) {
        onProviderUpdated(res.item);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update provider');
    } finally {
      setSaving(false);
    }
  }

  const defaultBaseUrl = keyItem
    ? PROVIDER_DEFAULT_MODELS[keyItem.provider]?.baseUrl || ''
    : '';
  const modelsCount = keyItem
    ? Array.isArray(keyItem.enabledModels) && keyItem.enabledModels.length > 0
      ? keyItem.enabledModels.length
      : keyItem.defaultModel
        ? 1
        : 0
    : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t?.byokEditProviderTitle || 'Provider details'}</DialogTitle>
          <DialogDescription>
            {keyItem ? `${keyItem.provider} · ••••${keyItem.keyLast4}` : ''}
          </DialogDescription>
        </DialogHeader>

        {keyItem && (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/30 p-3 grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <span className="text-muted-foreground block">
                  {t?.byokDetailProvider || 'Provider'}
                </span>
                <span className="font-mono font-medium text-foreground">{keyItem.provider}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  {t?.byokDetailPurpose || 'Purpose'}
                </span>
                <span className="font-medium text-foreground capitalize">{keyItem.purpose}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  {t?.byokDetailKey || 'Current key'}
                </span>
                <span className="font-mono text-foreground">••••{keyItem.keyLast4}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  {t?.byokDetailStatus || 'Status'}
                </span>
                <span className="text-foreground">
                  {isActiveKey ? t?.byokActiveBadge || 'Default' : t?.inactive || 'Inactive'} ·{' '}
                  {modelsCount} {modelsCount === 1 ? 'modelo' : 'modelos'}
                </span>
              </div>
              {keyItem.createdAt && (
                <div className="col-span-2">
                  <span className="text-muted-foreground block">
                    {t?.byokDetailCreatedAt || 'Created at'}
                  </span>
                  <span className="text-foreground">
                    {formatTimestamp(
                      keyItem.createdAt,
                      typeof navigator !== 'undefined' ? navigator.language : 'en-US'
                    )?.full || String(keyItem.createdAt)}
                  </span>
                </div>
              )}
            </div>

            {error && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="edit-provider-label" className="text-xs">
                {t?.byokProviderLabel || 'Label'}
              </Label>
              <Input
                id="edit-provider-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
                minLength={2}
                maxLength={100}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-provider-baseurl" className="text-xs">
                {t?.byokBaseUrlLabel || 'Base URL (optional)'}
              </Label>
              <Input
                id="edit-provider-baseurl"
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={defaultBaseUrl || 'https://api.example.com/v1'}
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-provider-apikey" className="text-xs">
                {t?.byokNewApiKeyLabel || 'New API Key (optional)'}
              </Label>
              <Input
                id="edit-provider-apikey"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  t?.byokNewApiKeyPh || `Leave blank to keep ••••${keyItem.keyLast4}`
                }
                autoComplete="off"
                className="font-mono text-xs"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
                {t?.cancel || 'Cancel'}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner size="xs" decorative />}
                <span>{saving ? t?.saving || 'Saving...' : t?.save || 'Save'}</span>
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ByokAddProviderDialog({
  purpose,
  open,
  hasExistingForPurpose,
  t,
  onClose,
  onProviderCreated,
  onNotify,
}: {
  purpose: 'chat' | 'embedding';
  open: boolean;
  hasExistingForPurpose: boolean;
  t?: Record<string, string>;
  onClose: () => void;
  onProviderCreated: (item: any, activate: boolean) => void;
  onNotify: (notice: { type: 'ok' | 'err' | 'info'; text: string }) => void;
}) {
  const isChat = purpose === 'chat';
  const providerOptions = isChat ? CHAT_PROVIDER_OPTIONS : EMBEDDING_PROVIDER_OPTIONS;
  const idPrefix = `byok-provider-${purpose}`;

  const [provider, setProvider] = useState('openai');
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      const defaultProv = 'openai';
      const meta = PROVIDER_DEFAULT_MODELS[defaultProv];
      setProvider(defaultProv);
      setLabel(`OpenAI (${isChat ? 'Chat' : 'Embedding'})`);
      setApiKey('');
      setBaseUrl(meta?.baseUrl ?? '');
      setError('');
    }
  }, [open, purpose, isChat]);

  function handleProviderChange(nextProvider: string) {
    setProvider(nextProvider);
    const meta = PROVIDER_DEFAULT_MODELS[nextProvider];
    setBaseUrl(meta?.baseUrl ?? '');
    setLabel(`${nextProvider} (${isChat ? 'Chat' : 'Embedding'})`);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError('');
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      setError(t?.byokApiKeyRequired || 'API Key is required.');
      return;
    }

    const shouldActivate = !hasExistingForPurpose;
    setSaving(true);
    try {
      const res = await apiRequest<{ item: any }>('/api/provider-keys', {
        method: 'POST',
        body: {
          provider,
          purpose,
          label: label.trim() || `${provider} (${purpose})`,
          apiKey: trimmedKey,
          baseUrl: baseUrl.trim() || undefined,
          activate: shouldActivate,
        },
      });
      onProviderCreated(res.item, shouldActivate);
      onNotify({
        type: 'ok',
        text: isChat
          ? t?.byokProviderAddedChatMsg || 'Chat provider registered. Now add models inside it.'
          : t?.byokProviderAddedEmbMsg || 'Embedding provider registered. Now add a model inside it.',
      });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save provider');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isChat
              ? t?.byokAddChatProviderBtn || 'Add Chat Provider'
              : t?.byokAddEmbeddingProviderBtn || 'Add Embedding Provider'}
          </DialogTitle>
          <DialogDescription>
            {t?.byokAddProviderModalDesc ||
              'Register the provider API key. You can add and select models inside the provider card right after.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-provider`} className="text-xs">
                {t?.byokProviderLabel || 'Provider'}
              </Label>
              <Select value={provider} onValueChange={handleProviderChange} disabled={saving}>
                <SelectTrigger id={`${idPrefix}-provider`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {providerOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-label`} className="text-xs">
                {t?.byokKeyLabelField || 'Key label'}
              </Label>
              <Input
                id={`${idPrefix}-label`}
                required
                disabled={saving}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="OpenAI Production"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-apikey`} className="text-xs">
              {t?.byokApiKeyField || 'API Key (AES-256-GCM encrypted)'}
            </Label>
            <Input
              id={`${idPrefix}-apikey`}
              type="password"
              required
              disabled={saving}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-..."
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-baseurl`} className="text-xs">
              {t?.byokBaseUrlField || 'Base URL (optional)'}
            </Label>
            <Input
              id={`${idPrefix}-baseurl`}
              disabled={saving}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {t?.cancel || 'Cancel'}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Spinner size="xs" decorative />}
              <span>
                {saving ? t?.saving || 'Saving...' : t?.byokSaveProviderBtn || 'Save Provider'}
              </span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type ByokNotice = { type: 'ok' | 'err' | 'info'; text: string };

function ByokTabNoticeAlert({
  notice,
  onDismiss,
  dismissLabel,
}: {
  notice: ByokNotice | null;
  onDismiss: () => void;
  dismissLabel: string;
}) {
  if (!notice) return null;
  return (
    <Alert
      variant={notice.type === 'err' ? 'destructive' : notice.type === 'ok' ? 'success' : 'info'}
      className="flex items-center justify-between gap-3"
    >
      <AlertDescription>{notice.text}</AlertDescription>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={dismissLabel}
        className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 transition cursor-pointer"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </Alert>
  );
}

export function SettingsByokView({
  t,
  activeTab = 'chat',
  onTabChange,
  onAccountUpdated,
}: {
  t?: Record<string, string>;
  activeTab?: 'chat' | 'embedding';
  onTabChange?: (tab: 'chat' | 'embedding') => void;
  onAccountUpdated: () => Promise<void> | void;
}) {
  const [localTab, setLocalTab] = useState<'chat' | 'embedding'>(activeTab);
  const currentTab = onTabChange ? activeTab : localTab;

  function handleTabChange(next: string) {
    const resolved = next === 'embedding' ? 'embedding' : 'chat';
    if (onTabChange) {
      onTabChange(resolved);
    } else {
      setLocalTab(resolved);
    }
  }
  const {
    data,
    isLoading,
    isValidating,
    error,
    refresh,
    setData,
  } = useCachedQuery<ByokAiSettingsPayload>('account/ai-settings', () =>
    apiRequest<ByokAiSettingsPayload>('/api/account/ai-settings')
  );

  const [notices, setNotices] = useState<{
    chat: ByokNotice | null;
    embedding: ByokNotice | null;
  }>({ chat: null, embedding: null });
  const [modalPurpose, setModalPurpose] = useState<'chat' | 'embedding' | null>(null);
  const [pendingAddModelKeyId, setPendingAddModelKeyId] = useState<string | null>(null);

  function setNoticeFor(purpose: 'chat' | 'embedding', notice: ByokNotice | null) {
    setNotices((prev) => ({ ...prev, [purpose]: notice }));
  }

  useEffect(() => {
    if (!notices.chat || notices.chat.type === 'err') return;
    const timer = window.setTimeout(() => setNoticeFor('chat', null), 4500);
    return () => window.clearTimeout(timer);
  }, [notices.chat]);

  useEffect(() => {
    if (!notices.embedding || notices.embedding.type === 'err') return;
    const timer = window.setTimeout(() => setNoticeFor('embedding', null), 4500);
    return () => window.clearTimeout(timer);
  }, [notices.embedding]);

  const settings = data?.settings ?? null;
  const keys = data?.keys ?? [];
  const chatKeys = keys.filter((k) => k.purpose === 'chat');
  const embeddingKeys = keys.filter((k) => k.purpose === 'embedding');

  function handleMutateOptimistic(
    updater: (prev: ByokAiSettingsPayload | undefined) => ByokAiSettingsPayload
  ): ByokAiSettingsPayload | undefined {
    const previous = data;
    setData(updater);
    return previous;
  }

  async function handleBackgroundSync(syncAgents = true) {
    await refresh().catch(() => undefined);
    if (syncAgents) {
      void Promise.resolve(onAccountUpdated()).catch(() => undefined);
    }
  }

  function handleProviderCreated(item: any, activated: boolean) {
    setData((prev) => {
      const base = prev || { settings: settings || {}, keys: [] };
      const existing = Array.isArray(base.keys) ? base.keys : [];
      const nextKeys = [item, ...existing.filter((k: any) => k.id !== item.id)];
      const nextSettings = activated
        ? {
            ...base.settings,
            ...(item.purpose === 'chat'
              ? {
                  chatProviderKeyId: item.id,
                  ...(item.defaultModel ? { chatModel: item.defaultModel } : {}),
                }
              : {
                  embeddingProviderKeyId: item.id,
                  ...(item.defaultModel ? { embeddingModel: item.defaultModel } : {}),
                }),
          }
        : base.settings;
      return { settings: nextSettings, keys: nextKeys };
    });
    setPendingAddModelKeyId(item.id);
    if ((item?.purpose === 'chat' || item?.purpose === 'embedding') && item.purpose !== currentTab) {
      handleTabChange(item.purpose);
    }
    void handleBackgroundSync(true);
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-foreground tracking-tight">
            {t?.byokGlobalTitle || 'Account BYOK Providers & Models'}
          </h1>
          <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
        </div>

        {error && !notices[currentTab] && (
          <Alert variant="destructive" className="flex items-center justify-between gap-3">
            <AlertDescription>{error.message}</AlertDescription>
            <Button type="button" variant="outline" size="xs" onClick={() => void refresh()}>
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>{t?.retry || 'Retry'}</span>
            </Button>
          </Alert>
        )}

        {isLoading ? (
          <ByokSectionSkeleton
            purpose={currentTab}
            label={t?.loadingSection || 'Loading AI providers...'}
          />
        ) : keys.length === 0 ? (
          <Card className="p-8 sm:p-10 text-center max-w-xl mx-auto space-y-4 rounded-2xl">
            <div className="mx-auto size-11 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
              <KeyRound className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-foreground">
                {t?.byokBlankTitle || 'No AI providers configured yet'}
              </h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t?.byokBlankDesc ||
                  'New installations start without default API tokens. Add your Chat and Embedding providers to power your agents and knowledge base.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button type="button" onClick={() => setModalPurpose('chat')}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t?.byokAddChatProviderBtn || 'Add Chat Provider'}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalPurpose('embedding')}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t?.byokAddEmbeddingProviderBtn || 'Add Embedding Provider'}</span>
              </Button>
            </div>
          </Card>
        ) : (
          <Tabs value={currentTab} onValueChange={handleTabChange} className="space-y-4">
            <TabsList variant="line">
              <TabsTrigger value="chat">
                <span>{t?.byokChatSectionTitle || 'Chat'}</span>
              </TabsTrigger>
              <TabsTrigger value="embedding">
                <span>{t?.byokEmbeddingSectionTitle || 'Embedding'}</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="chat" className="mt-0 space-y-4">
              <ByokTabNoticeAlert
                notice={notices.chat}
                onDismiss={() => setNoticeFor('chat', null)}
                dismissLabel={t?.closeNotice || 'Dismiss notice'}
              />
              <ByokPurposeSection
                purpose="chat"
                settings={settings}
                keys={chatKeys}
                modelDetails={data?.modelDetails}
                t={t}
                onAddProviderClick={() => setModalPurpose('chat')}
                onMutateOptimistic={handleMutateOptimistic}
                onBackgroundSync={handleBackgroundSync}
                onNotify={(n) => setNoticeFor('chat', n)}
                pendingAddModelKeyId={pendingAddModelKeyId}
                onConsumePendingAddModel={() => setPendingAddModelKeyId(null)}
              />
            </TabsContent>

            <TabsContent value="embedding" className="mt-0 space-y-4">
              <ByokTabNoticeAlert
                notice={notices.embedding}
                onDismiss={() => setNoticeFor('embedding', null)}
                dismissLabel={t?.closeNotice || 'Dismiss notice'}
              />
              <ByokPurposeSection
                purpose="embedding"
                settings={settings}
                keys={embeddingKeys}
                modelDetails={data?.modelDetails}
                t={t}
                onAddProviderClick={() => setModalPurpose('embedding')}
                onMutateOptimistic={handleMutateOptimistic}
                onBackgroundSync={handleBackgroundSync}
                onNotify={(n) => setNoticeFor('embedding', n)}
                pendingAddModelKeyId={pendingAddModelKeyId}
                onConsumePendingAddModel={() => setPendingAddModelKeyId(null)}
              />
            </TabsContent>
          </Tabs>
        )}

        <ByokAddProviderDialog
          purpose={modalPurpose || 'chat'}
          open={modalPurpose !== null}
          hasExistingForPurpose={
            modalPurpose === 'chat' ? chatKeys.length > 0 : embeddingKeys.length > 0
          }
          t={t}
          onClose={() => setModalPurpose(null)}
          onProviderCreated={handleProviderCreated}
          onNotify={(n) => setNoticeFor(modalPurpose || 'chat', n)}
        />
      </div>
    </div>
  );
}

