import { Fragment, useDeferredValue, useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import {
  REASONING_EFFORT_LEVELS,
  type ModelDetails,
  type ReasoningEffort,
} from '@askmink/shared';
import {
  SortableTableHead,
  TableFilteredEmpty,
  TableScrollRegion,
  TableSearchToolbar,
  type SortDir,
} from '@/components/DataTableControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { TableBody, TableCell, TableRow } from '@/components/ui/table';
import {
  formatModelPrice,
  formatTokenCount,
  getReasoningEffortOptions,
} from '@/lib/modelUtils';
import { cn } from '@/lib/utils';

type SortField = 'default' | 'model' | 'inputPrice' | 'context' | 'reasoning';

export function ByokProviderModelsTable({
  keyItem,
  purpose,
  isActiveKey,
  activeModel,
  keyModels,
  modelDetails,
  chatReasoningEffort,
  saving,
  syncingTokens,
  t,
  onActivateModel,
  onRemoveModel,
  onChangeReasoningEffort,
}: {
  keyItem: any;
  purpose: 'chat' | 'embedding';
  isActiveKey: boolean;
  activeModel: string;
  keyModels: string[];
  modelDetails?: Record<string, ModelDetails>;
  chatReasoningEffort?: string | null;
  saving: boolean;
  syncingTokens: Record<string, boolean>;
  t?: Record<string, string>;
  onActivateModel: (modelId: string) => void;
  onRemoveModel: (modelId: string) => void;
  onChangeReasoningEffort: (effort: ReasoningEffort | null) => void;
}) {
  const isChat = purpose === 'chat';
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [reasoningFilter, setReasoningFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [capabilityFilter, setCapabilityFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('default');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [expandedModels, setExpandedModels] = useState<Record<string, boolean>>({});
  const [showAllRows, setShowAllRows] = useState(false);

  const availableCapabilities = useMemo(() => {
    const caps = new Set<string>();
    for (const m of keyModels) {
      const details = modelDetails?.[`${keyItem.provider}:${m}`];
      for (const c of details?.capabilities || []) {
        if (c && c !== 'reasoning') caps.add(c);
      }
      for (const mod of details?.inputModalities || []) {
        if (mod && mod !== 'text') caps.add(mod);
      }
    }
    return Array.from(caps).sort();
  }, [keyModels, modelDetails, keyItem.provider]);

  const rows = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const filtered = keyModels.filter((m) => {
      const details = modelDetails?.[`${keyItem.provider}:${m}`];
      if (q) {
        const haystack = [
          m,
          details?.name || '',
          details?.description || '',
          ...(details?.capabilities || []),
          ...(details?.inputModalities || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (isChat && reasoningFilter !== 'all') {
        const hasReasoning = Boolean(details?.reasoning?.supported);
        if (reasoningFilter === 'yes' && !hasReasoning) return false;
        if (reasoningFilter === 'no' && hasReasoning) return false;
      }
      if (capabilityFilter !== 'all') {
        const caps = [
          ...(details?.capabilities || []),
          ...(details?.inputModalities || []),
        ];
        if (!caps.includes(capabilityFilter)) return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      const aActive = isActiveKey && a === activeModel;
      const bActive = isActiveKey && b === activeModel;

      if (sortField === 'default') {
        if (aActive !== bActive) return aActive ? -1 : 1;
        return a.localeCompare(b);
      }

      const dA = modelDetails?.[`${keyItem.provider}:${a}`];
      const dB = modelDetails?.[`${keyItem.provider}:${b}`];
      const dir = sortDir === 'asc' ? 1 : -1;

      if (sortField === 'model') {
        return a.localeCompare(b) * dir;
      }
      if (sortField === 'inputPrice') {
        const pA = dA?.pricing?.inputPerMillion ?? Number.POSITIVE_INFINITY;
        const pB = dB?.pricing?.inputPerMillion ?? Number.POSITIVE_INFINITY;
        if (pA !== pB) return (pA - pB) * dir;
        return a.localeCompare(b);
      }
      if (sortField === 'context') {
        const cA = dA?.contextWindow ?? -1;
        const cB = dB?.contextWindow ?? -1;
        if (cA !== cB) return (cA - cB) * dir;
        return a.localeCompare(b);
      }
      if (sortField === 'reasoning') {
        const rA = dA?.reasoning?.supported ? 1 : 0;
        const rB = dB?.reasoning?.supported ? 1 : 0;
        if (rA !== rB) return (rA - rB) * dir;
        return a.localeCompare(b);
      }
      return 0;
    });
  }, [
    keyModels,
    modelDetails,
    keyItem.provider,
    deferredSearch,
    isChat,
    reasoningFilter,
    capabilityFilter,
    isActiveKey,
    activeModel,
    sortField,
    sortDir,
  ]);

  function handleSort(field: Exclude<SortField, 'default'>) {
    if (sortField === field) {
      if (sortDir === 'asc') {
        setSortDir('desc');
      } else {
        setSortField('default');
        setSortDir('asc');
      }
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  const hasFilters = Boolean(
    search.trim() || reasoningFilter !== 'all' || capabilityFilter !== 'all'
  );
  const colSpan = isChat ? 6 : 5;
  const ROW_WINDOW = 50;
  const visibleRows = showAllRows || rows.length <= ROW_WINDOW ? rows : rows.slice(0, ROW_WINDOW);

  return (
    <div className="space-y-3">
      <TableSearchToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t?.byokSearchOrTypeModelPh || 'Search models, capabilities...'}
        className="px-0 py-0 border-b-0 bg-transparent"
      >
        {isChat && (
          <Select
            value={reasoningFilter}
            onValueChange={(v) => setReasoningFilter(v as 'all' | 'yes' | 'no')}
          >
            <SelectTrigger className="w-full sm:w-40 bg-background text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                {t?.byokFilterReasoningAll || 'Reasoning: All'}
              </SelectItem>
              <SelectItem value="yes" className="text-xs">
                {t?.byokFilterReasoningYes || 'With reasoning'}
              </SelectItem>
              <SelectItem value="no" className="text-xs">
                {t?.byokFilterReasoningNo || 'Without reasoning'}
              </SelectItem>
            </SelectContent>
          </Select>
        )}
        {availableCapabilities.length > 0 && (
          <Select value={capabilityFilter} onValueChange={setCapabilityFilter}>
            <SelectTrigger className="w-full sm:w-40 bg-background text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                {t?.byokFilterCapAll || 'Capability: All'}
              </SelectItem>
              {availableCapabilities.map((cap) => (
                <SelectItem key={cap} value={cap} className="text-xs">
                  {cap}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setSearch('');
              setReasoningFilter('all');
              setCapabilityFilter('all');
            }}
            className="text-xs text-muted-foreground"
          >
            {t?.clearFilters || 'Clear'}
          </Button>
        )}
      </TableSearchToolbar>

      <div className="rounded-lg border border-border overflow-hidden">
        <TableScrollRegion labelledBy={`byok-models-${keyItem.id}`}>
          <table className="w-full caption-bottom text-xs">
            <caption id={`byok-models-${keyItem.id}`} className="sr-only">
              {keyItem.label} models
            </caption>
            <thead className="[&_tr]:border-b bg-muted/40">
              <tr className="border-b border-border">
                <th className="w-9 px-2 py-2" aria-label="Expand details" />
                <SortableTableHead
                  label={t?.byokColModel || 'Model'}
                  active={sortField === 'model'}
                  direction={sortDir}
                  onSort={() => handleSort('model')}
                  sortDescription={t?.tableSortableDesc}
                />
                <SortableTableHead
                  label={t?.byokColPrice || 'Price (in / out)'}
                  active={sortField === 'inputPrice'}
                  direction={sortDir}
                  onSort={() => handleSort('inputPrice')}
                  sortDescription={t?.tableSortableDesc}
                  className="w-40"
                />
                <SortableTableHead
                  label={t?.byokColContext || 'Context'}
                  active={sortField === 'context'}
                  direction={sortDir}
                  onSort={() => handleSort('context')}
                  sortDescription={t?.tableSortableDesc}
                  className="w-28"
                />
                {isChat && (
                  <SortableTableHead
                    label={t?.reasoningEffortLabel || 'Reasoning'}
                    active={sortField === 'reasoning'}
                    direction={sortDir}
                    onSort={() => handleSort('reasoning')}
                    sortDescription={t?.tableSortableDesc}
                    className="w-52"
                  />
                )}
                <th className="h-9 px-3 text-right align-middle text-[11px] font-medium text-muted-foreground w-32">
                  {t?.actionsCol || 'Actions'}
                </th>
              </tr>
            </thead>
            <TableBody>
              {visibleRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={colSpan} className="p-4">
                    <TableFilteredEmpty
                      title={t?.byokNoMatchingModels || 'No models match your filters.'}
                      hint={t?.byokNoMatchingModelsHint || 'Try adjusting your search or filters.'}
                      clearLabel={t?.clearFilters || 'Clear filters'}
                      onClear={() => {
                        setSearch('');
                        setReasoningFilter('all');
                        setCapabilityFilter('all');
                      }}
                    />
                  </TableCell>
                </TableRow>
              ) : (
                visibleRows.map((m) => {
                  const isModelActive = isActiveKey && m === activeModel;
                  const isSyncingModel = Boolean(syncingTokens[`${keyItem.id}:${m}`]);
                  const details = modelDetails?.[`${keyItem.provider}:${m}`];
                  const isExpanded = expandedModels[m] ?? isModelActive;

                  const priceText = formatModelPrice(details?.pricing);
                  const ctxText = formatTokenCount(details?.contextWindow);
                  const outText = formatTokenCount(details?.maxOutputTokens);
                  const effortOptions = isChat ? getReasoningEffortOptions(details) : [];
                  const supportsReasoning = Boolean(details?.reasoning?.supported);
                  const availableEfforts =
                    effortOptions.length > 0 ? effortOptions : [...REASONING_EFFORT_LEVELS];
                  const showEffortSelect =
                    isChat && isModelActive && (supportsReasoning || Boolean(chatReasoningEffort));

                  const nonTextInputs = (details?.inputModalities || []).filter(
                    (mod) => mod !== 'text'
                  );
                  const capabilities = (details?.capabilities || []).filter(
                    (cap) => cap !== 'reasoning'
                  );

                  return (
                    <Fragment key={m}>
                      <TableRow
                        onClick={() =>
                          setExpandedModels((prev) => ({ ...prev, [m]: !isExpanded }))
                        }
                        className={cn(
                          'transition-colors cursor-pointer',
                          isModelActive ? 'bg-emerald-500/5 hover:bg-emerald-500/10' : ''
                        )}
                      >
                        <TableCell className="px-2 py-2 align-middle">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedModels((prev) => ({ ...prev, [m]: !isExpanded }));
                            }}
                            aria-expanded={isExpanded}
                            aria-label={`Toggle details for ${m}`}
                            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer"
                          >
                            <ChevronDown
                              className={cn(
                                'size-3.5 transition-transform duration-150',
                                !isExpanded && '-rotate-90'
                              )}
                              aria-hidden="true"
                            />
                          </button>
                        </TableCell>
                        <TableCell className="py-2 align-middle">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                'size-2 rounded-full shrink-0',
                                isModelActive ? 'bg-emerald-500' : 'bg-muted-foreground/30'
                              )}
                              aria-hidden="true"
                            />
                            <span className="font-mono text-xs font-medium text-foreground">
                              {m}
                            </span>
                            {isModelActive && (
                              <Badge variant="success" className="text-[10px]">
                                {t?.byokActiveBadge || 'Default'}
                              </Badge>
                            )}
                            {isSyncingModel && (
                              <span
                                className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
                                role="status"
                              >
                                <Spinner size="xs" decorative />
                                <span>{t?.syncing || 'Updating...'}</span>
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-2 align-middle font-mono text-xs text-foreground whitespace-nowrap">
                          {priceText || <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell className="py-2 align-middle font-mono text-xs text-muted-foreground whitespace-nowrap">
                          {ctxText ? `${ctxText} ctx` : '—'}
                        </TableCell>
                        {isChat && (
                          <TableCell
                            className="py-2 align-middle"
                            onClick={(e) => {
                              if (showEffortSelect) e.stopPropagation();
                            }}
                          >
                            {showEffortSelect ? (
                              <Select
                                value={chatReasoningEffort || '__default__'}
                                onValueChange={(val) =>
                                  onChangeReasoningEffort(
                                    val === '__default__' ? null : (val as ReasoningEffort)
                                  )
                                }
                                disabled={saving}
                              >
                                <SelectTrigger className="h-7 w-44 text-xs bg-background">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__default__" className="text-xs">
                                    {t?.reasoningEffortDefault || 'Default (provider)'}
                                  </SelectItem>
                                  {availableEfforts.map((lvl) => (
                                    <SelectItem
                                      key={lvl}
                                      value={lvl}
                                      className="text-xs capitalize"
                                    >
                                      {lvl}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : supportsReasoning ? (
                              <span className="text-xs text-muted-foreground">
                                {effortOptions.length > 0 ? effortOptions.join(', ') : 'reasoning'}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        )}
                        <TableCell
                          className="py-2 align-middle text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!isModelActive && (
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={saving || isSyncingModel}
                                onClick={() => onActivateModel(m)}
                                className="h-7 px-2.5 text-xs"
                              >
                                {t?.byokActivateBtn || 'Set as default'}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                disabled={isSyncingModel}
                                aria-label={`Remove ${m}`}
                                onClick={() => onRemoveModel(m)}
                                className="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              >
                                <X className="size-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                      {isExpanded && (
                        <TableRow className="bg-muted/25 hover:bg-muted/25">
                          <TableCell colSpan={colSpan} className="py-3 px-4">
                            <div className="pl-6 space-y-2">
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                {details?.name && details.name !== m && (
                                  <span className="font-medium text-foreground">
                                    {details.name}
                                  </span>
                                )}
                                {outText && (
                                  <span className="font-mono text-muted-foreground">
                                    Max output: <strong className="text-foreground">{outText}</strong>
                                  </span>
                                )}
                                {typeof details?.pricing?.cacheReadPerMillion === 'number' && (
                                  <span className="font-mono text-muted-foreground">
                                    Cache read:{' '}
                                    <strong className="text-foreground">
                                      ${details.pricing.cacheReadPerMillion}/1M
                                    </strong>
                                  </span>
                                )}
                              </div>
                              {details?.description && (
                                <p className="text-xs text-muted-foreground leading-relaxed max-w-4xl">
                                  {details.description}
                                </p>
                              )}
                              {(nonTextInputs.length > 0 || capabilities.length > 0) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  {nonTextInputs.map((mod) => (
                                    <Badge
                                      key={mod}
                                      variant="secondary"
                                      className="text-[10px] px-1.5 py-0 h-5"
                                    >
                                      {mod}
                                    </Badge>
                                  ))}
                                  {capabilities.map((cap) => (
                                    <Badge
                                      key={cap}
                                      variant="secondary"
                                      className="text-[10px] px-1.5 py-0 h-5"
                                    >
                                      {cap}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                              {!details?.name &&
                                !details?.description &&
                                !outText &&
                                nonTextInputs.length === 0 &&
                                capabilities.length === 0 && (
                                  <p className="text-xs text-muted-foreground">
                                    {t?.byokNoExtraDetails ||
                                      'No additional metadata returned by this provider.'}
                                  </p>
                                )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </table>
        </TableScrollRegion>
        {!showAllRows && rows.length > ROW_WINDOW && (
          <div className="px-4 py-2.5 border-t border-border bg-muted/20 flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground tabular-nums">
              {visibleRows.length} / {rows.length}
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setShowAllRows(true)}
            >
              {t?.showAllModels || `Show all (${rows.length})`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
