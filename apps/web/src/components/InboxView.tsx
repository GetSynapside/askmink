import {
  memo,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Calendar,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Inbox,
  Layers,
  LifeBuoy,
  List,
  Mail,
  MessageSquare,
  Search,
  Terminal,
  User,
  Users,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import { isSafeHttpUrl } from '@/components/SafeMarkdown';
import { VIEW_LOCALES } from '@/components/DataTableControls';
import {
  Avatar,
  AvatarFallback,
} from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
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

function getConversationStatusVariant(status: string): 'success' | 'destructive' | 'info' | 'secondary' {
  if (status === 'resolved_ai') return 'success';
  if (status === 'ticket_open') return 'destructive';
  if (status === 'lead_booked') return 'info';
  return 'secondary';
}

const InboxTraceItem = memo(function InboxTraceItem({ trace }: { trace: any }) {
  const formatted = useMemo(() => JSON.stringify(trace, null, 2), [trace]);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 flex-wrap">
        {trace.model && (
          <Badge variant="secondary" className="font-mono text-[10px]">
            {trace.model}
          </Badge>
        )}
        {typeof trace.latencyMs === 'number' && trace.latencyMs > 0 && (
          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
            {trace.latencyMs}ms
          </Badge>
        )}
        {typeof trace.estimatedTokens === 'number' && trace.estimatedTokens > 0 && (
          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
            ~{trace.estimatedTokens} tok
          </Badge>
        )}
      </div>
      <pre className="p-3 rounded-xl bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
        {formatted}
      </pre>
    </div>
  );
});

export function InboxView({
  agent,
  lang = 'en',
  t,
  initialConversationId,
  onConsumeInitialConversation,
  onOpenTicket,
  onOpenLead,
  onOpenBooking,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
  initialConversationId?: string | null;
  onConsumeInitialConversation?: () => void;
  onOpenTicket?: (ticketId: string) => void;
  onOpenLead?: (leadId: string) => void;
  onOpenBooking?: (bookingId: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'resolved_ai' | 'ticket_open' | 'lead_booked'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [humanReply, setHumanReply] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [tracesOpen, setTracesOpen] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('askmink_inbox_traces_open') === '1';
    } catch {
      return false;
    }
  });

  function toggleTracesOpen() {
    setTracesOpen((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem('askmink_inbox_traces_open', next ? '1' : '0');
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }

  const listQueryKey = `agents/${agent.id}/conversations?status=${filter}`;
  const {
    data: listData,
    isLoading,
    isValidating,
    refresh: refreshList,
  } = useCachedQuery<{ items: any[] }>(listQueryKey, () => {
    const q = filter !== 'all' ? `?status=${filter}` : '';
    return apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/conversations${q}`);
  });

  const detailQueryKey = selectedId ? `conversations/${selectedId}` : null;
  const {
    data: selected,
    isLoading: loadingDetail,
    isValidating: validatingDetail,
    refresh: refreshDetail,
  } = useCachedQuery<any>(detailQueryKey, () =>
    apiRequest(`/api/conversations/${selectedId}`)
  );

  async function sendHumanReply(resolve: boolean) {
    if (!selectedId || !humanReply.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      await apiRequest(`/api/conversations/${selectedId}/messages`, {
        method: 'POST',
        body: { content: humanReply.trim(), resolve },
      });
      setHumanReply('');
      await Promise.all([refreshDetail(), refreshList()]).catch(() => undefined);
    } finally {
      setSendingReply(false);
    }
  }

  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
      onConsumeInitialConversation?.();
    }
  }, [initialConversationId, onConsumeInitialConversation]);

  useEffect(() => {
    if (!initialConversationId) {
      setSelectedId(null);
    }
  }, [agent.id]);

  const items = listData?.items || [];
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const normalized = query.trim().toLowerCase();
  const filteredItems = items.filter(
    (c) =>
      !normalized ||
      String(c.visitorEmail || '').toLowerCase().includes(normalized) ||
      String(c.pageUrl || '').toLowerCase().includes(normalized) ||
      String(c.id || '').toLowerCase().includes(normalized)
  );

  return (
    <div className="page-enter flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left Conversation List Pane */}
      <div className="w-full lg:w-72 xl:w-80 max-h-80 lg:max-h-none border-b lg:border-b-0 lg:border-r border-border bg-card flex flex-col shrink-0">
        <div className="p-4 border-b border-border space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base font-semibold text-foreground tracking-tight truncate">
                {t?.inboxTitle || 'Conversations'}
              </h1>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {items.length}
                </Badge>
              )}
            </div>
            <a
              href={`/api/agents/${agent.id}/export/conversations?format=csv`}
              download
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <Download className="size-3.5" aria-hidden="true" />
              <span>CSV</span>
            </a>
            <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
          </div>

          <div className="relative">
            <Search
              className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label={t?.inboxSearchPh || 'Filter by email or page...'}
              placeholder={t?.inboxSearchPh || 'Filter by email or page...'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          <Tabs
            value={filter}
            onValueChange={(v) =>
              setFilter(v as 'all' | 'resolved_ai' | 'ticket_open' | 'lead_booked')
            }
          >
            <TabsList className="w-full flex h-8">
              <TabsTrigger value="all" className="flex-auto text-[11px] px-2">
                {t?.inboxFilterAll || 'All'}
              </TabsTrigger>
              <TabsTrigger value="resolved_ai" className="flex-auto text-[11px] px-2">
                {t?.inboxFilterResolvedAi || 'AI'}
              </TabsTrigger>
              <TabsTrigger value="ticket_open" className="flex-auto text-[11px] px-2">
                {t?.inboxFilterTicket || 'Ticket'}
              </TabsTrigger>
              <TabsTrigger value="lead_booked" className="flex-auto text-[11px] px-2">
                {t?.inboxFilterLeadBooked || 'Lead'}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="flex-1 overflow-y-auto sidebar-scroll divide-y divide-border">
          {isLoading ? (
            <div className="divide-y divide-border" aria-busy="true">
              <span className="sr-only">{t?.loadingSection || 'Loading conversations...'}</span>
              {[0, 1, 2, 3, 4].map((idx) => (
                <div key={idx} className="px-4 py-3 flex items-start gap-2.5">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <Skeleton className="h-3.5 w-3/4" />
                    <div className="flex items-center justify-between gap-2">
                      <Skeleton className="h-3 w-14" />
                      <Skeleton className="h-4 w-16 rounded-full" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={t?.inboxEmptyList || 'No conversations found for this filter.'}
              compact
            />
          ) : (
            filteredItems.map((c) => {
              const isSelected = (selected?.conversation?.id || selectedId) === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={cn(
                    'w-full px-4 py-3 text-left hover:bg-muted/50 transition cursor-pointer flex items-start gap-2.5 border-l-2',
                    isSelected
                      ? 'bg-accent/60 border-l-primary'
                      : 'border-l-transparent'
                  )}
                >
                  <span
                    className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    <MessageSquare className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground truncate">
                        {c.visitorEmail || c.pageUrl || '/'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="tabular-nums">
                        {c.messageCount} {t?.messagesShort || 'msgs'}
                      </span>
                      <Badge
                        variant={getConversationStatusVariant(c.status)}
                        className="text-[10px]"
                      >
                        {c.status}
                      </Badge>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Center Chat Transcript Pane */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-muted/20 p-4 lg:p-6 overflow-hidden">
        {!selectedId ? (
          <div className="h-full flex items-center justify-center">
            <Card className="max-w-md w-full">
              <EmptyState
                icon={MessageSquare}
                title={t?.inboxSelectTitle || 'Select a conversation'}
                hint={
                  t?.inboxSelectDesc ||
                  'Choose a thread from the left to inspect the full transcript and execution traces.'
                }
              />
            </Card>
          </div>
        ) : loadingDetail || !selected ? (
          <div className="max-w-2xl w-full mx-auto flex-1 flex flex-col min-h-0" aria-busy="true">
            <span className="sr-only">{t?.loadingSection || 'Loading conversation...'}</span>
            <Card className="flex-1 flex flex-col overflow-hidden">
              <div className="px-5 py-3.5 border-b border-border flex items-center justify-between shrink-0">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-5 w-14 rounded-full" />
              </div>
              <div className="p-5 space-y-3.5 flex-1">
                <Skeleton className="h-12 w-2/3 rounded-2xl ml-auto" />
                <Skeleton className="h-16 w-3/4 rounded-2xl" />
                <Skeleton className="h-10 w-1/2 rounded-2xl ml-auto" />
              </div>
            </Card>
          </div>
        ) : (
          <div className="max-w-2xl w-full mx-auto flex-1 flex flex-col min-h-0">
            <Card className="flex-1 flex flex-col min-h-0 overflow-hidden shadow-xs">
              <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-3 shrink-0 bg-card">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2 min-w-0">
                  <MessageSquare className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <span className="truncate">{t?.inboxTranscriptTitle || 'Transcript'}</span>
                </h3>
                <div className="flex items-center gap-2 shrink-0">
                  {validatingDetail && <BackgroundSyncIndicator active label={t?.syncing} />}
                  {selected.conversation?.rating && (
                    <Badge variant="outline" className="tabular-nums">
                      ★ {selected.conversation.rating}/5
                    </Badge>
                  )}
                  <Badge variant="secondary" className="tabular-nums">
                    {(selected.messages || []).length} {t?.messagesShort || 'msgs'}
                  </Badge>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto sidebar-scroll p-5 space-y-4">
                {(selected.messages || []).map((m: any) => {
                  const isUser = m.role === 'user';
                  const isHuman = m.role === 'human';
                  return (
                    <div
                      key={m.id}
                      className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}
                    >
                      {isHuman && (
                        <span className="text-[10px] font-semibold text-primary px-1">
                          {m.senderName || 'Human Agent'}
                        </span>
                      )}
                      <div
                        className={cn(
                          'px-4 py-2.5 rounded-2xl text-xs leading-relaxed w-fit max-w-[85%] whitespace-pre-wrap',
                          isUser
                            ? 'bg-primary text-primary-foreground rounded-br-sm'
                            : isHuman
                              ? 'bg-primary/10 border border-primary/30 text-foreground rounded-bl-sm'
                              : 'bg-muted/60 border border-border text-foreground rounded-bl-sm'
                        )}
                      >
                        {m.content}
                      </div>
                      <div className="flex items-center gap-2 px-1">
                        {m.createdAt && (
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {new Date(m.createdAt).toLocaleTimeString(locale, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                        {m.feedback && (
                          <span className="text-[10px] text-muted-foreground">
                            {m.feedback === 'up' ? '👍' : '👎'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendHumanReply(false);
                }}
                className="p-3 border-t border-border bg-card flex items-center gap-2 shrink-0"
              >
                <Input
                  value={humanReply}
                  onChange={(e) => setHumanReply(e.target.value)}
                  placeholder={t?.inboxHumanReplyPh || 'Reply as human agent...'}
                  disabled={sendingReply}
                  className="h-8 text-xs"
                />
                <Button type="submit" size="sm" disabled={sendingReply || !humanReply.trim()}>
                  {t?.send || 'Send'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sendingReply || !humanReply.trim()}
                  onClick={() => void sendHumanReply(true)}
                >
                  {t?.resolve || 'Send & Resolve'}
                </Button>
              </form>
            </Card>
          </div>
        )}
      </div>

      {/* Right Sidebar: Client Info & Execution Traces */}
      {selectedId && (
        <aside className="w-full lg:w-80 xl:w-[360px] max-h-96 lg:max-h-none border-t lg:border-t-0 lg:border-l border-border bg-card flex flex-col shrink-0 overflow-y-auto sidebar-scroll">
          {loadingDetail || !selected ? (
            <div className="p-4 space-y-5" aria-busy="true">
              <div className="space-y-3">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-14 w-full rounded-xl" />
                <Skeleton className="h-24 w-full rounded-xl" />
              </div>
              <Separator />
              <div className="space-y-3">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-32 w-full rounded-xl" />
              </div>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {/* Client / Conversation Info */}
              <div className="p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <User className="size-3.5" aria-hidden="true" />
                    <span>{t?.inboxClientInfoTitle || 'Client Info'}</span>
                  </h3>
                  <Badge variant={getConversationStatusVariant(selected.conversation.status)}>
                    {selected.conversation.status}
                  </Badge>
                </div>

                <div className="flex items-start gap-2.5">
                  <Avatar className="size-9 shrink-0">
                    <AvatarFallback className="bg-blue-50 text-blue-600 text-xs font-semibold">
                      {(selected.conversation.visitorEmail || selected.conversation.pageUrl || '?')
                        .slice(0, 2)
                        .toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {selected.conversation.visitorEmail ||
                        selected.conversation.pageUrl ||
                        `Conversation ${selected.conversation.id.slice(0, 8)}`}
                    </p>
                    <Badge variant="secondary" className="font-mono text-[10px] mt-1">
                      #{selected.conversation.id.slice(0, 8)}
                    </Badge>
                  </div>
                </div>

                <dl className="space-y-2 text-xs pt-1">
                  {selected.conversation.visitorEmail && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Mail className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxEmailLabel || 'Email'}</span>
                      </dt>
                      <dd className="text-foreground font-medium truncate text-right">
                        {selected.conversation.visitorEmail}
                      </dd>
                    </div>
                  )}
                  {selected.conversation.pageUrl && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Globe className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxPageUrlLabel || 'Page'}</span>
                      </dt>
                      <dd className="font-mono text-[11px] text-foreground truncate text-right">
                        {isSafeHttpUrl(selected.conversation.pageUrl) ? (
                          <a
                            href={selected.conversation.pageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:underline inline-flex items-center gap-1"
                          >
                            <span className="truncate">{selected.conversation.pageUrl}</span>
                            <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                          </a>
                        ) : (
                          selected.conversation.pageUrl
                        )}
                      </dd>
                    </div>
                  )}
                  {selected.conversation.visitorId && (
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <User className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxVisitorIdLabel || 'Visitor ID'}</span>
                      </dt>
                      <dd className="font-mono text-[11px] text-foreground truncate text-right">
                        {selected.conversation.visitorId}
                      </dd>
                    </div>
                  )}
                  {selected.conversation.language && (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Globe className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxLanguageLabel || 'Language'}</span>
                      </dt>
                      <dd className="uppercase font-mono text-[11px] text-foreground">
                        {selected.conversation.language}
                      </dd>
                    </div>
                  )}
                  {selected.conversation.createdAt && (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Clock className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxStartedAtLabel || 'Started'}</span>
                      </dt>
                      <dd className="text-foreground tabular-nums text-right">
                        {new Date(selected.conversation.createdAt).toLocaleString(locale)}
                      </dd>
                    </div>
                  )}
                  {selected.conversation.updatedAt && (
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Clock className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxUpdatedAtLabel || 'Updated'}</span>
                      </dt>
                      <dd className="text-foreground tabular-nums text-right">
                        {new Date(selected.conversation.updatedAt).toLocaleString(locale)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Linked Tickets, Leads & Bookings */}
              {(() => {
                const linkedTickets: any[] = selected.tickets || [];
                const linkedLeads: any[] = selected.leads || [];
                const linkedBookings: any[] = selected.bookings || [];
                const totalLinked =
                  linkedTickets.length + linkedLeads.length + linkedBookings.length;
                return (
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Layers className="size-3.5" aria-hidden="true" />
                        <span>{t?.inboxLinkedRecordsTitle || 'Linked Records'}</span>
                      </h3>
                      <Badge variant="secondary" className="tabular-nums">
                        {totalLinked}
                      </Badge>
                    </div>

                    {totalLinked === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t?.inboxNoLinkedRecords ||
                          'No tickets, leads, or bookings linked to this conversation.'}
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {linkedTickets.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
                              <LifeBuoy className="size-3 text-amber-700" aria-hidden="true" />
                              <span>
                                {t?.inboxLinkedTickets || 'Tickets'} ({linkedTickets.length})
                              </span>
                            </p>
                            <div className="space-y-2">
                              {linkedTickets.map((tk) => (
                                <button
                                  key={tk.id}
                                  type="button"
                                  onClick={() => onOpenTicket?.(tk.id)}
                                  className="w-full text-left rounded-xl border border-border bg-background p-3 space-y-2 hover:bg-accent/40 hover:border-foreground/25 transition cursor-pointer group"
                                >
                                  <div className="flex items-start justify-between gap-2.5">
                                    <p className="text-xs font-semibold text-foreground leading-snug break-words flex-1 min-w-0">
                                      {tk.subject}
                                    </p>
                                    <Badge
                                      variant={tk.status === 'open' ? 'destructive' : 'success'}
                                      className="text-[10px] uppercase shrink-0"
                                    >
                                      {tk.status === 'open' ? t?.ticketOpen || 'Open' : t?.ticketResolved || 'Resolved'}
                                    </Badge>
                                  </div>
                                  {tk.summary && (
                                    <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2 break-words">
                                      {tk.summary}
                                    </p>
                                  )}
                                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/60 text-[11px]">
                                    <span className="font-mono text-[10px] text-muted-foreground/80">
                                      #{String(tk.id).slice(0, 8)}
                                    </span>
                                    <span className="font-medium text-muted-foreground group-hover:text-foreground transition-colors inline-flex items-center gap-1">
                                      <span>{t?.openTicketLink || 'Open ticket'}</span>
                                      <ExternalLink
                                        className="size-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                                        aria-hidden="true"
                                      />
                                    </span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {linkedLeads.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
                              <Users className="size-3 text-violet-600" aria-hidden="true" />
                              <span>
                                {t?.inboxLinkedLeads || 'Leads'} ({linkedLeads.length})
                              </span>
                            </p>
                            <div className="space-y-2">
                              {linkedLeads.map((ld) => (
                                <button
                                  key={ld.id}
                                  type="button"
                                  onClick={() => onOpenLead?.(ld.id)}
                                  className="w-full text-left rounded-xl border border-border bg-background p-3 space-y-2 hover:bg-accent/40 hover:border-foreground/25 transition cursor-pointer group"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <p className="text-xs font-semibold text-foreground truncate">
                                      {ld.name || ld.email}
                                    </p>
                                    {ld.email && ld.name && (
                                      <p className="text-[11px] text-muted-foreground truncate">
                                        {ld.email}
                                      </p>
                                    )}
                                  </div>
                                  {ld.interest && (
                                    <p className="text-[11px] text-muted-foreground leading-relaxed line-clamp-2 break-words">
                                      {ld.interest}
                                    </p>
                                  )}
                                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/60 text-[11px]">
                                    <span className="font-mono text-[10px] text-muted-foreground/80">
                                      #{String(ld.id).slice(0, 8)}
                                    </span>
                                    <span className="font-medium text-muted-foreground group-hover:text-foreground transition-colors inline-flex items-center gap-1">
                                      <span>{t?.openLeadLink || 'Open lead'}</span>
                                      <ExternalLink
                                        className="size-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                                        aria-hidden="true"
                                      />
                                    </span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {linkedBookings.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
                              <Calendar className="size-3 text-emerald-700" aria-hidden="true" />
                              <span>
                                {t?.inboxLinkedBookings || 'Bookings'} ({linkedBookings.length})
                              </span>
                            </p>
                            <div className="space-y-2">
                              {linkedBookings.map((bk) => (
                                <button
                                  key={bk.id}
                                  type="button"
                                  onClick={() => onOpenBooking?.(bk.id)}
                                  className="w-full text-left rounded-xl border border-border bg-background p-3 space-y-2 hover:bg-accent/40 hover:border-foreground/25 transition cursor-pointer group"
                                >
                                  <div className="flex items-start justify-between gap-2.5">
                                    <p className="text-xs font-semibold text-foreground truncate flex-1 min-w-0">
                                      {bk.visitorName || bk.visitorEmail}
                                    </p>
                                    <Badge
                                      variant={bk.status === 'cancelled' ? 'outline' : 'success'}
                                      className="text-[10px] uppercase shrink-0"
                                    >
                                      {bk.status || 'confirmed'}
                                    </Badge>
                                  </div>
                                  {bk.startsAt && (
                                    <p className="text-[11px] text-muted-foreground tabular-nums">
                                      {new Date(bk.startsAt).toLocaleString(locale)}
                                    </p>
                                  )}
                                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/60 text-[11px]">
                                    <span className="font-mono text-[10px] text-muted-foreground/80">
                                      #{String(bk.id).slice(0, 8)}
                                    </span>
                                    <span className="font-medium text-muted-foreground group-hover:text-foreground transition-colors inline-flex items-center gap-1">
                                      <span>{t?.openScheduleLink || 'Open schedule'}</span>
                                      <ExternalLink
                                        className="size-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                                        aria-hidden="true"
                                      />
                                    </span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Execution Traces */}
              <div className="p-4 space-y-3">
                <button
                  type="button"
                  onClick={toggleTracesOpen}
                  aria-expanded={tracesOpen}
                  className="w-full flex items-center justify-between gap-2 text-left group cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground group-hover:text-foreground transition-colors flex items-center gap-1.5">
                    <Terminal className="size-3.5" aria-hidden="true" />
                    <span>{t?.inboxTracesTitle || 'Execution Traces'}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="secondary" className="tabular-nums">
                      {(selected.traces || []).length}
                    </Badge>
                    <ChevronDown
                      className={cn(
                        'size-3.5 text-muted-foreground group-hover:text-foreground transition-transform',
                        tracesOpen && 'rotate-180'
                      )}
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {tracesOpen &&
                  ((selected.traces || []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t?.inboxNoTraces ||
                        'No tool calls or RAG traces recorded for this conversation.'}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {(selected.traces || []).map((trace: any, idx: number) => (
                        <InboxTraceItem key={trace.id || idx} trace={trace} />
                      ))}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

