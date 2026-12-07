import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Clock,
  Download,
  ExternalLink,
  LifeBuoy,
  List,
  Mail,
  MessageSquare,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import {
  NoticeBanner,
  TableFilteredEmpty,
  formatTimestamp,
  type SortDir,
} from '@/components/DataTableControls';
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
import { Spinner } from '@/components/ui/spinner';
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

type TicketSortField = 'createdAt' | 'subject' | 'requester' | 'priority' | 'status';

export function TicketsView({
  agent,
  lang = 'en',
  t,
  initialTicketId,
  onConsumeInitialTicket,
  onOpenConversation,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t: Record<string, string>;
  initialTicketId?: string | null;
  onConsumeInitialTicket?: () => void;
  onOpenConversation?: (conversationId: string) => void;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data: ticketsData,
    isLoading,
    isValidating,
    refresh,
    setData,
  } = useCachedQuery<{ items: any[] }>(`agents/${agent.id}/tickets`, () =>
    apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/tickets`)
  );
  const tickets = ticketsData?.items || [];
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [sortField, setSortField] = useState<TicketSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'err'; text: string } | null>(null);

  useEffect(() => {
    if (initialTicketId) {
      setSelectedId(initialTicketId);
      onConsumeInitialTicket?.();
    }
  }, [initialTicketId, onConsumeInitialTicket]);

  useEffect(() => {
    setNotice(null);
    if (!initialTicketId) {
      setSelectedId(null);
    }
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const openCount = tickets.filter((tk) => tk.status === 'open').length;
  const resolvedCount = tickets.filter((tk) => tk.status === 'resolved').length;
  const hasActiveFilters =
    searchQuery.trim() !== '' || statusFilter !== 'all' || priorityFilter !== 'all';

  function clearFilters() {
    setSearchQuery('');
    setStatusFilter('all');
    setPriorityFilter('all');
  }

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tickets.filter((tk) => {
      if (statusFilter !== 'all' && tk.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && (tk.priority || 'medium') !== priorityFilter) return false;
      if (q) {
        const match =
          String(tk.subject || '').toLowerCase().includes(q) ||
          String(tk.summary || '').toLowerCase().includes(q) ||
          String(tk.visitorEmail || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const priorityRank = (p: string) => (p === 'high' ? 3 : p === 'medium' ? 2 : 1);
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'subject':
          return factor * collator.compare(String(a.subject || ''), String(b.subject || ''));
        case 'requester':
          return (
            factor * collator.compare(String(a.visitorEmail || ''), String(b.visitorEmail || ''))
          );
        case 'priority': {
          const diff =
            priorityRank(String(a.priority || 'medium')) -
            priorityRank(String(b.priority || 'medium'));
          return diff !== 0
            ? factor * diff
            : collator.compare(String(a.subject || ''), String(b.subject || ''));
        }
        case 'status':
          return factor * collator.compare(String(a.status || ''), String(b.status || ''));
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [tickets, searchQuery, statusFilter, priorityFilter, sortField, sortDir, collator]);

  const selectedTicket = useMemo(
    () => (selectedId ? tickets.find((tk) => tk.id === selectedId) || null : null),
    [tickets, selectedId]
  );

  function toggleTicketStatus(tk: any) {
    const nextStatus = tk.status === 'open' ? 'resolved' : 'open';
    const prev = ticketsData;
    setNotice(null);
    setUpdatingId(tk.id);
    setData((cur) => ({
      items: (cur?.items || []).map((item: any) =>
        item.id === tk.id ? { ...item, status: nextStatus } : item
      ),
    }));
    void apiRequest(`/api/agents/${agent.id}/tickets/${tk.id}`, {
      method: 'PATCH',
      body: { status: nextStatus },
    })
      .then(() => refresh())
      .catch((err) => {
        if (prev) setData(prev);
        setNotice({ type: 'err', text: (err as Error).message });
      })
      .finally(() => setUpdatingId(null));
  }

  function formatPriorityLabel(priority: string): string {
    if (priority === 'high') return t.ticketsPriorityHigh || 'High';
    if (priority === 'low') return t.ticketsPriorityLow || 'Low';
    return t.ticketsPriorityMedium || 'Medium';
  }

  return (
    <div className="page-enter flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left Ticket List Pane */}
      <div className="w-full lg:w-80 xl:w-96 max-h-80 lg:max-h-none border-b lg:border-b-0 lg:border-r border-border bg-card flex flex-col shrink-0">
        <div className="p-4 border-b border-border space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base font-semibold text-foreground tracking-tight truncate">
                {t.ticketsTitle}
              </h1>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters ? `${filtered.length}/${tickets.length}` : tickets.length}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={`/api/agents/${agent.id}/export/tickets?format=csv`}
                download
                className="text-[11px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <Download className="size-3.5" aria-hidden="true" />
                <span>CSV</span>
              </a>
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
              aria-label={t.ticketsSearchPh || 'Search by subject, summary, or email...'}
              placeholder={t.ticketsSearchPh || 'Search by subject, summary, or email...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          <Tabs
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as 'all' | 'open' | 'resolved')}
          >
            <TabsList className="w-full flex h-8">
              <TabsTrigger value="all" className="flex-auto text-[11px] px-2">
                {t.filterAll} ({tickets.length})
              </TabsTrigger>
              <TabsTrigger value="open" className="flex-auto text-[11px] px-2">
                {t.filterOpen} ({openCount})
              </TabsTrigger>
              <TabsTrigger value="resolved" className="flex-auto text-[11px] px-2">
                {t.filterResolved} ({resolvedCount})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2">
            <Select
              value={priorityFilter}
              onValueChange={(v) => setPriorityFilter(v as 'all' | 'high' | 'medium' | 'low')}
            >
              <SelectTrigger
                aria-label={t.ticketsColPriority || 'Priority'}
                className="flex-1 h-8 text-xs bg-background"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  {t.ticketsFilterPriorityAll || 'All priorities'}
                </SelectItem>
                <SelectItem value="high">{t.ticketsPriorityHigh || 'High'}</SelectItem>
                <SelectItem value="medium">{t.ticketsPriorityMedium || 'Medium'}</SelectItem>
                <SelectItem value="low">{t.ticketsPriorityLow || 'Low'}</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={`${sortField}_${sortDir}`}
              onValueChange={(value) => {
                const [field, dir] = value.split('_') as [TicketSortField, SortDir];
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
                <SelectItem value="priority_desc">
                  {t.ticketsSortPriority || 'Priority (High first)'}
                </SelectItem>
                <SelectItem value="subject_asc">
                  {t.tableSortNameAsc || 'Name (A–Z)'}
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
              <span className="sr-only">{t.loadingSection || 'Loading tickets...'}</span>
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="px-4 py-3 flex items-start gap-2.5">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <Skeleton className="h-3.5 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                    <div className="flex items-center justify-between gap-2">
                      <Skeleton className="h-4 w-14 rounded-full" />
                      <Skeleton className="h-4 w-16 rounded-full" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : tickets.length === 0 ? (
            <EmptyState
              icon={LifeBuoy}
              title={t.noTicketsYet || 'No escalations or support tickets yet.'}
              hint={t.noTicketsHint}
              compact
            />
          ) : filtered.length === 0 ? (
            <TableFilteredEmpty
              title={t.tableFilteredEmptyTitle || 'No matching items'}
              hint={t.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t.tableClearFilters || 'Clear filters'}
              onClear={clearFilters}
            />
          ) : (
            filtered.map((tk) => {
              const isSelected = selectedTicket?.id === tk.id;
              const createdTs = formatTimestamp(tk.createdAt, locale);
              const priority = String(tk.priority || 'medium');
              return (
                <button
                  key={tk.id}
                  type="button"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => setSelectedId(tk.id)}
                  className={cn(
                    'w-full px-4 py-3 text-left hover:bg-muted/50 transition cursor-pointer flex items-start gap-2.5 border-l-2',
                    isSelected ? 'bg-accent/60 border-l-primary' : 'border-l-transparent'
                  )}
                >
                  <span
                    className="size-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    <LifeBuoy className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-foreground line-clamp-1">
                        {tk.subject}
                      </span>
                      {createdTs && (
                        <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                          {createdTs.short}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {tk.visitorEmail}
                    </p>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <Badge
                        variant={tk.status === 'open' ? 'destructive' : 'success'}
                        className="text-[10px] uppercase"
                      >
                        {tk.status === 'open' ? t.ticketOpen : t.ticketResolved}
                      </Badge>
                      <Badge
                        variant={
                          priority === 'high'
                            ? 'destructive'
                            : priority === 'low'
                              ? 'outline'
                              : 'secondary'
                        }
                        className="text-[10px] uppercase"
                      >
                        {formatPriorityLabel(priority)}
                      </Badge>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Main Ticket Detail Pane */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-muted/20 p-4 lg:p-6 overflow-y-auto sidebar-scroll">
        {notice && (
          <div className="max-w-3xl w-full mx-auto mb-4">
            <NoticeBanner
              notice={notice}
              onDismiss={() => setNotice(null)}
              dismissLabel={t.closeNotice}
            />
          </div>
        )}

        {!selectedTicket ? (
          <div className="h-full flex items-center justify-center">
            <Card className="max-w-md w-full">
              <EmptyState
                icon={LifeBuoy}
                title={t.ticketsSelectTitle || 'Select a ticket'}
                hint={
                  t.ticketsSelectHint ||
                  'Choose a ticket from the list on the left to read the full message and details.'
                }
              />
            </Card>
          </div>
        ) : (
          <div className="max-w-3xl w-full mx-auto">
            <Card className="overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-border bg-card flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      #{selectedTicket.id.slice(0, 8)}
                    </Badge>
                    <Badge
                      variant={selectedTicket.status === 'open' ? 'destructive' : 'success'}
                      className="text-[10px] uppercase"
                    >
                      {selectedTicket.status === 'open' ? t.ticketOpen : t.ticketResolved}
                    </Badge>
                    <Badge
                      variant={
                        selectedTicket.priority === 'high'
                          ? 'destructive'
                          : selectedTicket.priority === 'low'
                            ? 'outline'
                            : 'secondary'
                      }
                      className="text-[10px] uppercase"
                    >
                      {formatPriorityLabel(String(selectedTicket.priority || 'medium'))}
                    </Badge>
                  </div>
                  <h2 className="text-base font-semibold text-foreground leading-snug break-words">
                    {selectedTicket.subject}
                  </h2>
                </div>

                <Button
                  type="button"
                  variant={selectedTicket.status === 'open' ? 'default' : 'outline'}
                  size="sm"
                  disabled={updatingId === selectedTicket.id}
                  onClick={() => toggleTicketStatus(selectedTicket)}
                  className="shrink-0"
                >
                  {updatingId === selectedTicket.id && <Spinner size="xs" decorative />}
                  <span>
                    {selectedTicket.status === 'open' ? t.markResolved : t.reopenTicket}
                  </span>
                </Button>
              </div>

              <div className="p-5 space-y-5">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t.ticketsSummaryLabel || 'Message / Summary'}
                  </h3>
                  <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words">
                    {selectedTicket.summary || '—'}
                  </div>
                </div>

                <Separator />

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-1">
                    <dt className="text-muted-foreground flex items-center gap-1.5">
                      <Mail className="size-3.5" aria-hidden="true" />
                      <span>{t.ticketsColRequester || 'Requester'}</span>
                    </dt>
                    <dd className="font-medium text-foreground break-all">
                      {selectedTicket.visitorEmail ? (
                        <a
                          href={`mailto:${selectedTicket.visitorEmail}`}
                          className="text-blue-600 hover:underline"
                        >
                          {selectedTicket.visitorEmail}
                        </a>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>

                  <div className="space-y-1">
                    <dt className="text-muted-foreground flex items-center gap-1.5">
                      <Clock className="size-3.5" aria-hidden="true" />
                      <span>{t.tableColCreatedAt || 'Created at'}</span>
                    </dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {selectedTicket.createdAt
                        ? new Date(selectedTicket.createdAt).toLocaleString(locale)
                        : '—'}
                    </dd>
                  </div>

                  {selectedTicket.updatedAt && (
                    <div className="space-y-1">
                      <dt className="text-muted-foreground flex items-center gap-1.5">
                        <Clock className="size-3.5" aria-hidden="true" />
                        <span>{t.ticketsUpdatedAtLabel || 'Updated at'}</span>
                      </dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {new Date(selectedTicket.updatedAt).toLocaleString(locale)}
                      </dd>
                    </div>
                  )}

                  {selectedTicket.conversationId && (
                    <div className="space-y-1">
                      <dt className="text-muted-foreground flex items-center gap-1.5">
                        <MessageSquare className="size-3.5" aria-hidden="true" />
                        <span>{t.ticketsConversationLabel || 'Conversation'}</span>
                      </dt>
                      <dd>
                        {onOpenConversation ? (
                          <button
                            type="button"
                            onClick={() => onOpenConversation(selectedTicket.conversationId)}
                            className="inline-flex items-center gap-1.5 font-medium text-blue-600 hover:underline cursor-pointer"
                          >
                            <span className="font-mono text-[11px]">
                              #{String(selectedTicket.conversationId).slice(0, 8)}
                            </span>
                            <span>{t.openConversationLink || 'Open conversation'}</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="font-mono text-[11px] text-foreground">
                            #{String(selectedTicket.conversationId).slice(0, 8)}
                          </span>
                        )}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

