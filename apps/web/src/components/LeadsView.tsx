import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  List,
  Mail,
  MessageSquare,
  RotateCcw,
  Search,
  Users,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import {
  TableFilteredEmpty,
  formatTimestamp,
  type SortDir,
} from '@/components/DataTableControls';
import {
  Avatar,
  AvatarFallback,
} from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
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
  Skeleton,
} from '@/components/ui/skeleton';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';

const VIEW_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

type LeadSortField = 'createdAt' | 'name' | 'email' | 'interest';

export function LeadsView({
  agent,
  lang = 'en',
  t,
  initialLeadId,
  onConsumeInitialLead,
  onOpenConversation,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t: Record<string, string>;
  initialLeadId?: string | null;
  onConsumeInitialLead?: () => void;
  onOpenConversation?: (conversationId: string) => void;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data: leadsData,
    isLoading,
    isValidating,
  } = useCachedQuery<{ items: any[] }>(`agents/${agent.id}/leads`, () =>
    apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/leads`)
  );
  const leads = leadsData?.items || [];
  const [query, setQuery] = useState('');
  const [interestFilter, setInterestFilter] = useState<'all' | 'with_interest'>('all');
  const [sortField, setSortField] = useState<LeadSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  useEffect(() => {
    if (initialLeadId) {
      setSelectedId(initialLeadId);
      setCopiedEmail(false);
      onConsumeInitialLead?.();
    }
  }, [initialLeadId, onConsumeInitialLead]);

  useEffect(() => {
    if (!initialLeadId) {
      setSelectedId(null);
    }
    setCopiedEmail(false);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasActiveFilters = query.trim() !== '' || interestFilter !== 'all';

  function clearFilters() {
    setQuery('');
    setInterestFilter('all');
  }

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const list = leads.filter((ld) => {
      if (interestFilter === 'with_interest' && !String(ld.interest || '').trim()) return false;
      if (normalized) {
        const match =
          String(ld.name || '').toLowerCase().includes(normalized) ||
          String(ld.email || '').toLowerCase().includes(normalized) ||
          String(ld.interest || '').toLowerCase().includes(normalized);
        if (!match) return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'name':
          return (
            factor *
            collator.compare(String(a.name || a.email || ''), String(b.name || b.email || ''))
          );
        case 'email':
          return factor * collator.compare(String(a.email || ''), String(b.email || ''));
        case 'interest':
          return factor * collator.compare(String(a.interest || ''), String(b.interest || ''));
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [leads, query, interestFilter, sortField, sortDir, collator]);

  const selectedLead = useMemo(
    () => (selectedId ? leads.find((ld) => ld.id === selectedId) || null : null),
    [leads, selectedId]
  );

  function handleExportCsv() {
    const header = ['Name', 'Email', 'Interest', 'Created At'];
    const rows = filtered.map((ld) =>
      [ld.name || '', ld.email || '', ld.interest || '', ld.createdAt || '']
        .map(escapeCsvCell)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `askmink-leads-${agent.id.slice(0, 8)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const metadataEntries = useMemo(() => {
    if (!selectedLead?.metadata || typeof selectedLead.metadata !== 'object') return [];
    return Object.entries(selectedLead.metadata).filter(
      ([, v]) => v !== null && v !== undefined && String(v).trim() !== ''
    );
  }, [selectedLead]);

  return (
    <div className="page-enter flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left Lead List Pane */}
      <div className="w-full lg:w-80 xl:w-96 max-h-80 lg:max-h-none border-b lg:border-b-0 lg:border-r border-border bg-card flex flex-col shrink-0">
        <div className="p-4 border-b border-border space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base font-semibold text-foreground tracking-tight truncate">
                {t.leadsTitle}
              </h1>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters ? `${filtered.length}/${leads.length}` : leads.length}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {filtered.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="text-[11px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  <span>CSV</span>
                </button>
              )}
              <BackgroundSyncIndicator active={isValidating && !isLoading} label={t.syncing} />
            </div>
          </div>

          <div className="relative">
            <Search
              className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label={t.searchLeadsPlaceholder || 'Search by name, email, or interest...'}
              placeholder={t.searchLeadsPlaceholder || 'Search by name, email, or interest...'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          <Tabs
            value={interestFilter}
            onValueChange={(v) => setInterestFilter(v as 'all' | 'with_interest')}
          >
            <TabsList className="w-full flex h-8">
              <TabsTrigger value="all" className="flex-auto text-[11px] px-2">
                {t.leadsFilterAll || 'All leads'}
              </TabsTrigger>
              <TabsTrigger value="with_interest" className="flex-auto text-[11px] px-2">
                {t.leadsFilterWithInterest || 'With interest noted'}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2">
            <Select
              value={`${sortField}_${sortDir}`}
              onValueChange={(value) => {
                const [field, dir] = value.split('_') as [LeadSortField, SortDir];
                if (field && (dir === 'asc' || dir === 'desc')) {
                  setSortField(field);
                  setSortDir(dir);
                }
              }}
            >
              <SelectTrigger
                aria-label={t.tableSortLabel || 'Sort by'}
                className="flex-1 h-8 text-xs bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="createdAt_desc">
                  {t.tableSortNewest || 'Newest first'}
                </SelectItem>
                <SelectItem value="createdAt_asc">
                  {t.tableSortOldest || 'Oldest first'}
                </SelectItem>
                <SelectItem value="name_asc">{t.tableSortNameAsc || 'Name (A–Z)'}</SelectItem>
                <SelectItem value="name_desc">{t.tableSortNameDesc || 'Name (Z–A)'}</SelectItem>
                <SelectItem value="email_asc">
                  {t.leadsColEmail || 'Email'} (A–Z)
                </SelectItem>
              </SelectContent>
            </Select>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={clearFilters}
                title={t.tableClearFilters || 'Clear filters'}
                aria-label={t.tableClearFilters || 'Clear filters'}
                className="text-muted-foreground hover:text-foreground shrink-0"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto sidebar-scroll divide-y divide-border">
          {isLoading ? (
            <div className="divide-y divide-border" aria-busy="true">
              <span className="sr-only">{t.loadingSection || 'Loading leads...'}</span>
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="px-4 py-3 flex items-start gap-2.5">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <Skeleton className="h-3.5 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-3 w-2/3" />
                  </div>
                </div>
              ))}
            </div>
          ) : leads.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t.noClientsYet || 'No leads captured yet.'}
              hint={
                t.leadsEmptyHint ||
                'Visitors who share their contact details during widget conversations will appear here.'
              }
              compact
            />
          ) : filtered.length === 0 ? (
            <TableFilteredEmpty
              title={t.noLeadsFiltered || 'No leads match your search.'}
              hint={t.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t.tableClearFilters || 'Clear filters'}
              onClear={clearFilters}
            />
          ) : (
            filtered.map((ld) => {
              const isSelected = selectedLead?.id === ld.id;
              const createdTs = formatTimestamp(ld.createdAt, locale);
              return (
                <button
                  key={ld.id}
                  type="button"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => {
                    setSelectedId(ld.id);
                    setCopiedEmail(false);
                  }}
                  className={cn(
                    'w-full px-4 py-3 text-left hover:bg-muted/50 transition cursor-pointer flex items-start gap-2.5 border-l-2',
                    isSelected ? 'bg-accent/60 border-l-primary' : 'border-l-transparent'
                  )}
                >
                  <Avatar className="size-8 rounded-lg shrink-0 mt-0.5">
                    <AvatarFallback className="rounded-lg bg-violet-50 text-violet-600 text-[11px] font-semibold">
                      {String(ld.name || ld.email || '?').slice(0, 1).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-foreground truncate">
                        {ld.name || ld.email}
                      </span>
                      {createdTs && (
                        <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                          {createdTs.short}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">{ld.email}</p>
                    {ld.interest && (
                      <p className="text-[11px] text-foreground/80 line-clamp-1">
                        {ld.interest}
                      </p>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Main Lead Detail Pane */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-muted/20 p-4 lg:p-6 overflow-y-auto sidebar-scroll">
        {!selectedLead ? (
          <div className="h-full flex items-center justify-center">
            <Card className="max-w-md w-full">
              <EmptyState
                icon={Users}
                title={t.leadsSelectTitle || 'Select a lead'}
                hint={
                  t.leadsSelectHint ||
                  'Choose a lead from the list on the left to view the full interest note and contact details.'
                }
              />
            </Card>
          </div>
        ) : (
          <div className="max-w-3xl w-full mx-auto">
            <Card className="overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar className="size-10 rounded-xl shrink-0">
                    <AvatarFallback className="rounded-xl bg-violet-50 text-violet-600 text-sm font-semibold">
                      {String(selectedLead.name || selectedLead.email || '?')
                        .slice(0, 1)
                        .toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground break-words">
                      {selectedLead.name || selectedLead.email}
                    </h2>
                    {selectedLead.email && (
                      <a
                        href={`mailto:${selectedLead.email}`}
                        className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 break-all mt-0.5"
                      >
                        <Mail className="size-3 shrink-0" aria-hidden="true" />
                        <span>{selectedLead.email}</span>
                      </a>
                    )}
                  </div>
                </div>

                {selectedLead.email && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyEmail(selectedLead.email)}
                    className="shrink-0"
                  >
                    {copiedEmail ? (
                      <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {copiedEmail
                        ? t.leadsEmailCopied || 'Copied'
                        : t.leadsCopyEmail || 'Copy email'}
                    </span>
                  </Button>
                )}
              </div>

              <div className="p-5 space-y-5">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t.leadsInterestLabel || 'Interest / Notes'}
                  </h3>
                  {selectedLead.interest ? (
                    <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words">
                      {selectedLead.interest}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">
                      {t.leadsNoInterestRecorded || 'No interest details recorded.'}
                    </p>
                  )}
                </div>

                <Separator />

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-1">
                    <dt className="text-muted-foreground flex items-center gap-1.5">
                      <Clock className="size-3.5" aria-hidden="true" />
                      <span>{t.leadsColCapturedAt || 'Captured at'}</span>
                    </dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {selectedLead.createdAt
                        ? new Date(selectedLead.createdAt).toLocaleString(locale)
                        : '—'}
                    </dd>
                  </div>

                  {selectedLead.conversationId && (
                    <div className="space-y-1">
                      <dt className="text-muted-foreground flex items-center gap-1.5">
                        <MessageSquare className="size-3.5" aria-hidden="true" />
                        <span>{t.ticketsConversationLabel || 'Conversation'}</span>
                      </dt>
                      <dd>
                        {onOpenConversation ? (
                          <button
                            type="button"
                            onClick={() => onOpenConversation(selectedLead.conversationId)}
                            className="inline-flex items-center gap-1.5 font-medium text-blue-600 hover:underline cursor-pointer"
                          >
                            <span className="font-mono text-[11px]">
                              #{String(selectedLead.conversationId).slice(0, 8)}
                            </span>
                            <span>{t.openConversationLink || 'Open conversation'}</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-foreground">
                            #{String(selectedLead.conversationId).slice(0, 8)}
                          </span>
                        )}
                      </dd>
                    </div>
                  )}

                  {metadataEntries.map(([key, value]) => (
                    <div key={key} className="space-y-1">
                      <dt className="text-muted-foreground capitalize">{key}</dt>
                      <dd className="font-medium text-foreground break-words">
                        {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

