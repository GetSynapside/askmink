import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  BookOpen,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  Globe,
  Inbox,
  KeyRound,
  Layers,
  LifeBuoy,
  List,
  Loader2,
  Mail,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  User,
  Users,
  Webhook,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ModelDetails,
  ReasoningEffort,
  SupportedLanguage,
  WebhookEvent,
} from '@askmink/shared';
import { REASONING_EFFORT_LEVELS, WEBHOOK_EVENTS } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { getReasoningEffortOptions } from '@/lib/modelUtils';
import { getCachedData, setCachedData, useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import { ModelMetaBadges } from '@/components/ModelMetaBadges';
import { ByokProviderModelsTable } from '@/components/ByokProviderModelsTable';
import { ScheduleCalendarView } from '@/components/ScheduleCalendarView';
import { isSafeHttpUrl } from '@/components/SafeMarkdown';
import {
  NoticeBanner,
  SortableTableHead,
  TableFilteredEmpty,
  TableScrollRegion,
  TableSearchToolbar,
  formatTimestamp,
  type SortDir,
} from '@/components/DataTableControls';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  BackgroundSyncIndicator,
  ByokSectionSkeleton,
  CardListSkeleton,
  Skeleton,
  TableRowsSkeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const VIEW_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

const WEEKDAY_LABELS: Record<SupportedLanguage, readonly string[]> = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  pt: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
  es: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
};

const PENDING_KB_STATUSES = new Set(['pending', 'processing', 'indexing', 'queued']);

function getKnowledgeStatusVariant(status: string): 'success' | 'destructive' | 'warning' | 'secondary' {
  if (status === 'ready') return 'success';
  if (status === 'failed' || status === 'error') return 'destructive';
  if (PENDING_KB_STATUSES.has(status)) return 'warning';
  return 'secondary';
}

function formatKnowledgeType(type: string, t?: Record<string, string>): string {
  switch (type) {
    case 'text':
      return t?.knowledgeTypeText || 'Text';
    case 'file':
      return t?.knowledgeTypeFile || 'File';
    case 'url':
      return t?.knowledgeTypeUrl || 'URL';
    case 'sitemap':
      return t?.knowledgeTypeSitemap || 'Sitemap';
    case 'llms_txt':
      return t?.knowledgeTypeLlmsTxt || 'llms.txt';
    default:
      return type;
  }
}

function formatKnowledgeStatus(status: string, t?: Record<string, string>): string {
  if (status === 'ready') return t?.knowledgeStatusReady || 'Ready';
  if (PENDING_KB_STATUSES.has(status)) return t?.knowledgeStatusIndexing || 'Indexing...';
  if (status === 'failed' || status === 'error') return t?.knowledgeStatusError || 'Error';
  return status;
}

type KnowledgeStatusGroup = 'ready' | 'indexing' | 'error';
type KnowledgeCreateMode = 'file' | 'url' | 'manual';
type KnowledgeSortField = 'indexedAt' | 'title' | 'type' | 'status' | 'chunks';
type KnowledgeSortDir = 'asc' | 'desc';

const MAX_KB_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_KB_EXTENSIONS = new Set(['.pdf', '.md', '.txt']);

function getKnowledgeStatusGroup(status: string): KnowledgeStatusGroup {
  if (status === 'ready') return 'ready';
  if (PENDING_KB_STATUSES.has(status)) return 'indexing';
  return 'error';
}

function getKnowledgeTypeIcon(type: string) {
  if (type === 'file') return FileUp;
  if (type === 'url' || type === 'sitemap' || type === 'llms_txt') return Globe;
  return FileText;
}

function formatKnowledgeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatKnowledgeTimestamp(
  value: string | null | undefined,
  locale: string
): { short: string; full: string; iso: string } | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return {
    short: new Intl.DateTimeFormat(locale, {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date),
    full: date.toLocaleString(locale),
    iso: date.toISOString(),
  };
}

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

export function KnowledgeView({
  agent,
  lang = 'en',
  t,
  onNavigate,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
  onNavigate?: (tab: string) => void;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const kbQueryKey = `agents/${agent.id}/knowledge?summary=1`;
  const {
    data: kbData,
    isLoading,
    isValidating,
    refresh: refreshQuery,
    setData: setKbData,
  } = useCachedQuery<{ items: any[] }>(kbQueryKey, () =>
    apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/knowledge?summary=1`)
  );
  const { data: aiSettingsData, isLoading: aiSettingsLoading } = useCachedQuery<any>(
    'account/ai-settings',
    () => apiRequest<any>('/api/account/ai-settings')
  );
  const hasEmbeddingKey = Boolean(
    agent.embeddingProviderKeyId || aiSettingsData?.settings?.embeddingProviderKeyId
  );
  const hasEmbeddingModel = Boolean(
    agent.embeddingModel || aiSettingsData?.settings?.embeddingModel
  );
  const mockEmbeddingEnabled = Boolean(aiSettingsData?.settings?.mockProviderEnabled);
  const canIndexKnowledge = mockEmbeddingEnabled || (hasEmbeddingKey && hasEmbeddingModel);
  const showMissingEmbeddingAlert = !aiSettingsLoading && !canIndexKnowledge;
  const items = kbData?.items || [];
  const [notice, setNotice] = useState<{ type: 'info' | 'ok' | 'err'; text: string } | null>(null);

  // Unified Create Source Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<KnowledgeCreateMode>('file');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // File mode state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // URL mode state
  const [crawlType, setCrawlType] = useState<'url' | 'sitemap' | 'llms_txt'>('url');
  const [url, setUrl] = useState('');
  const [urlTitle, setUrlTitle] = useState('');
  const [syncInterval, setSyncInterval] = useState<'manual' | 'daily' | 'weekly'>('manual');
  const [resyncingId, setResyncingId] = useState<string | null>(null);

  // RAG Debugger state
  const [debugQuery, setDebugQuery] = useState('');
  const [debugResults, setDebugResults] = useState<any[] | null>(null);
  const [debuggingRag, setDebuggingRag] = useState(false);

  // Manual text mode state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [manualSourceUrl, setManualSourceUrl] = useState('');

  // Search, filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'file' | 'url' | 'sitemap' | 'llms_txt' | 'text'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | KnowledgeStatusGroup>('all');
  const [sortField, setSortField] = useState<KnowledgeSortField>('indexedAt');
  const [sortDir, setSortDir] = useState<KnowledgeSortDir>('desc');

  // Edit / Details modal state
  const [editingSource, setEditingSource] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editSourceUrl, setEditSourceUrl] = useState('');
  const [loadingEditContent, setLoadingEditContent] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [sourcePendingDelete, setSourcePendingDelete] = useState<any | null>(null);
  const [deletingSource, setDeletingSource] = useState(false);

  async function refresh() {
    await refreshQuery();
  }

  useEffect(() => {
    setCreateOpen(false);
    setCreateError(null);
    setEditingSource(null);
    setSourcePendingDelete(null);
    setNotice(null);
  }, [agent.id]);

  const readyCount = items.filter((s) => s.status === 'ready').length;
  const pendingCount = items.filter((s) => PENDING_KB_STATUSES.has(s.status)).length;
  const errorCount = items.filter((s) => s.status === 'failed' || s.status === 'error').length;
  const totalChunks = items.reduce((sum, s) => sum + (Number(s.chunkCount) || 0), 0);

  useEffect(() => {
    if (pendingCount === 0) return;
    const pollIfVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      refresh().catch(() => undefined);
    };
    const timer = window.setInterval(pollIfVisible, 3000);
    document.addEventListener('visibilitychange', pollIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', pollIfVisible);
    };
  }, [agent.id, pendingCount]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' || typeFilter !== 'all' || statusFilter !== 'all';

  const sortSelectValue = `${sortField}_${sortDir}`;

  function handleSortSelectChange(value: string) {
    const [field, dir] = value.split('_') as [KnowledgeSortField, KnowledgeSortDir];
    if (field && (dir === 'asc' || dir === 'desc')) {
      setSortField(field);
      setSortDir(dir);
    }
  }

  function handleColumnSort(field: KnowledgeSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  function clearFilters() {
    setSearchQuery('');
    setTypeFilter('all');
    setStatusFilter('all');
  }

  const filteredAndSortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((s) => {
      if (q) {
        const titleMatch = String(s.title || '').toLowerCase().includes(q);
        const urlMatch = String(s.sourceUrl || '').toLowerCase().includes(q);
        if (!titleMatch && !urlMatch) return false;
      }
      if (typeFilter !== 'all' && s.type !== typeFilter) return false;
      if (statusFilter !== 'all' && getKnowledgeStatusGroup(s.status) !== statusFilter) {
        return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return factor * collator.compare(String(a.title || ''), String(b.title || ''));
        case 'type':
          return (
            factor *
            collator.compare(
              formatKnowledgeType(a.type, t),
              formatKnowledgeType(b.type, t)
            )
          );
        case 'status': {
          const order = (status: string) => {
            const group = getKnowledgeStatusGroup(status);
            if (group === 'ready') return 0;
            if (group === 'indexing') return 1;
            return 2;
          };
          const diff = order(a.status) - order(b.status);
          return diff !== 0
            ? factor * diff
            : collator.compare(String(a.title || ''), String(b.title || ''));
        }
        case 'chunks':
          return factor * ((Number(a.chunkCount) || 0) - (Number(b.chunkCount) || 0));
        case 'indexedAt':
        default: {
          const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime();
          const bTime = new Date(b.updatedAt || b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [items, searchQuery, typeFilter, statusFilter, sortField, sortDir, collator, t]);

  function openCreateModal(initialMode: KnowledgeCreateMode = 'file') {
    if (!canIndexKnowledge) return;
    setCreateMode(initialMode);
    setCreateError(null);
    setCreateOpen(true);
  }

  function validatePickedFile(file: File): string | null {
    const lower = file.name.toLowerCase();
    const dotIdx = lower.lastIndexOf('.');
    const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';
    if (!ALLOWED_KB_EXTENSIONS.has(ext)) {
      return t?.knowledgeFileTypeErr || 'Unsupported file type. Use .pdf, .md, or .txt.';
    }
    if (file.size === 0 || file.size > MAX_KB_UPLOAD_BYTES) {
      return t?.knowledgeFileSizeErr || 'File exceeds the 10 MB limit.';
    }
    return null;
  }

  function handlePickedFile(file: File | null | undefined) {
    if (!file) return;
    const err = validatePickedFile(file);
    if (err) {
      setCreateError(err);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setCreateError(null);
    setSelectedFile(file);
  }

  function openEditSource(s: any) {
    setEditingSource(s);
    setEditTitle(s.title || '');
    setEditContent(s.rawContent || '');
    setEditSourceUrl(s.sourceUrl || '');
    setEditError(null);
    if (s.type === 'text' && s.rawContent === undefined) {
      setLoadingEditContent(true);
      apiRequest<{ item?: any; source?: any }>(`/api/agents/${agent.id}/knowledge/${s.id}`)
        .then((res) => {
          const full = res?.item ?? res?.source;
          if (full) {
            setEditContent(full.rawContent || '');
          }
        })
        .catch((err) => {
          setEditError((err as Error).message);
        })
        .finally(() => {
          setLoadingEditContent(false);
        });
    } else {
      setLoadingEditContent(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSource || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const body: Record<string, string> = {
        title: editTitle.trim(),
      };
      if (editingSource.type === 'text') {
        body.content = editContent.trim();
        body.sourceUrl = editSourceUrl.trim();
      } else if (
        editingSource.type === 'url' ||
        editingSource.type === 'sitemap' ||
        editingSource.type === 'llms_txt'
      ) {
        const trimmedUrl = editSourceUrl.trim();
        if (trimmedUrl) {
          body.sourceUrl = trimmedUrl;
        }
      }

      await apiRequest(`/api/agents/${agent.id}/knowledge/${editingSource.id}`, {
        method: 'PATCH',
        body,
      });
      setEditingSource(null);
      setNotice({
        type: 'ok',
        text:
          t?.knowledgeUpdatedMsg || 'Knowledge source updated and queued for re-indexing.',
      });
      await refresh().catch(() => undefined);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!sourcePendingDelete || deletingSource) return;
    const targetId = sourcePendingDelete.id;
    setDeletingSource(true);
    try {
      await apiRequest(`/api/agents/${agent.id}/knowledge/${targetId}`, {
        method: 'DELETE',
      });
      setKbData((prev) => ({
        items: (prev?.items || []).filter((item: any) => item.id !== targetId),
      }));
      setSourcePendingDelete(null);
      setNotice({
        type: 'ok',
        text: t?.knowledgeDeletedMsg || 'Knowledge source deleted.',
      });
      void refresh().catch(() => undefined);
    } catch (err) {
      setSourcePendingDelete(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setDeletingSource(false);
    }
  }

  async function addText(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/knowledge/text`, {
        method: 'POST',
        body: {
          title: title.trim(),
          content: content.trim(),
          sourceUrl: manualSourceUrl.trim(),
        },
      });
      setTitle('');
      setContent('');
      setManualSourceUrl('');
      setCreateOpen(false);
      setNotice({
        type: 'info',
        text: t?.knowledgeQueuedTextMsg || 'Queued manual knowledge for indexing.',
      });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function addUrl(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const payload: Record<string, string> = {
        url: url.trim(),
        crawlType,
        syncInterval,
      };
      if (urlTitle.trim()) {
        payload.title = urlTitle.trim();
      }
      await apiRequest(`/api/agents/${agent.id}/knowledge/url`, {
        method: 'POST',
        body: payload,
      });
      setUrl('');
      setUrlTitle('');
      setCreateOpen(false);
      setNotice({
        type: 'info',
        text: t?.knowledgeQueuedUrlMsg || 'Queued URL crawl via background worker.',
      });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function submitFileUpload(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    if (!selectedFile) {
      setCreateError(t?.knowledgeFileRequiredErr || 'Select a .pdf, .md, or .txt file to upload.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      const uploadedName = selectedFile.name;
      await apiRequest(`/api/agents/${agent.id}/knowledge/upload`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setCreateOpen(false);
      setNotice({
        type: 'info',
        text: `${uploadedName}: ${t?.knowledgeQueuedUploadMsg || 'Uploaded and queued for indexing.'}`,
      });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  function renderSortIcon(field: KnowledgeSortField) {
    if (sortField !== field) {
      return <ArrowUpDown className="size-3 opacity-40" aria-hidden="true" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="size-3 text-foreground" aria-hidden="true" />
    ) : (
      <ArrowDown className="size-3 text-foreground" aria-hidden="true" />
    );
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-5">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground tracking-tight">
              {t?.knowledgeTitle || 'Knowledge Base'}
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.knowledgeSubtitle ||
                'Index documentation, websites, and FAQs for Hybrid RAG retrieval.'}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator
              active={isValidating && !isLoading && pendingCount === 0}
              label={t?.syncing}
            />
            <Button
              type="button"
              disabled={!canIndexKnowledge}
              title={
                !canIndexKnowledge
                  ? t?.knowledgeMissingEmbeddingTitle || 'Embedding provider & model required'
                  : undefined
              }
              onClick={() => openCreateModal('file')}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t?.knowledgeNewBtn || 'Add source'}</span>
            </Button>
          </div>
        </div>

        {showMissingEmbeddingAlert && (
          <Alert
            variant="warning"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle
                className="size-4 text-amber-700 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-0.5 min-w-0">
                <AlertTitle className="text-xs font-semibold text-amber-950">
                  {t?.knowledgeMissingEmbeddingTitle || 'Embedding provider & model required'}
                </AlertTitle>
                <AlertDescription className="text-xs text-amber-900">
                  {t?.knowledgeMissingEmbeddingDesc ||
                    'Configure an Embedding BYOK key and model in Account Settings before adding or indexing knowledge sources.'}
                </AlertDescription>
              </div>
            </div>
            {onNavigate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onNavigate('account/byok/embedding')}
                className="shrink-0 bg-white border-amber-300 text-amber-950 hover:bg-amber-100/70"
              >
                <KeyRound className="size-3.5" aria-hidden="true" />
                <span>{t?.knowledgeConfigureEmbeddingBtn || 'Configure Embedding'}</span>
              </Button>
            )}
          </Alert>
        )}

        {notice && (
          <Alert
            variant={
              notice.type === 'err' ? 'destructive' : notice.type === 'ok' ? 'success' : 'info'
            }
            className="flex items-center justify-between gap-3"
          >
            <AlertDescription>{notice.text}</AlertDescription>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t?.closeNotice || 'Dismiss notice'}
              className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 transition cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </Alert>
        )}

        {/* Compact Summary Metrics (interactive status quick-filters when sources exist) */}
        {isLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between gap-3 shadow-2xs"
              >
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-5 w-10" />
                </div>
                <Skeleton className="size-8 rounded-lg shrink-0" />
              </div>
            ))}
          </div>
        ) : items.length > 0 ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              aria-pressed={statusFilter === 'all'}
              onClick={() => setStatusFilter('all')}
              className={cn(
                'bg-card border rounded-xl px-4 py-3 text-left transition flex items-center justify-between gap-3 shadow-2xs cursor-pointer',
                statusFilter === 'all'
                  ? 'border-foreground/30 ring-1 ring-foreground/10'
                  : 'border-border hover:border-foreground/20'
              )}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {t?.knowledgeStatTotal || 'Total sources'}
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                  {items.length.toLocaleString(locale)}
                </p>
              </div>
              <span
                className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <BookOpen className="size-4" />
              </span>
            </button>

            <button
              type="button"
              aria-pressed={statusFilter === 'ready'}
              onClick={() => setStatusFilter((prev) => (prev === 'ready' ? 'all' : 'ready'))}
              className={cn(
                'bg-card border rounded-xl px-4 py-3 text-left transition flex items-center justify-between gap-3 shadow-2xs cursor-pointer',
                statusFilter === 'ready'
                  ? 'border-emerald-300 ring-1 ring-emerald-500/20 bg-emerald-50/30'
                  : 'border-border hover:border-foreground/20'
              )}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {t?.knowledgeStatReady || 'Ready'}
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                  {readyCount.toLocaleString(locale)}
                </p>
              </div>
              <span
                className="size-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <CheckCircle2 className="size-4" />
              </span>
            </button>

            <button
              type="button"
              aria-pressed={
                errorCount > 0 && pendingCount === 0
                  ? statusFilter === 'error'
                  : statusFilter === 'indexing'
              }
              onClick={() => {
                if (errorCount > 0 && pendingCount === 0) {
                  setStatusFilter((prev) => (prev === 'error' ? 'all' : 'error'));
                } else {
                  setStatusFilter((prev) => (prev === 'indexing' ? 'all' : 'indexing'));
                }
              }}
              className={cn(
                'bg-card border rounded-xl px-4 py-3 text-left transition flex items-center justify-between gap-3 shadow-2xs cursor-pointer',
                statusFilter === 'indexing' || (errorCount > 0 && statusFilter === 'error')
                  ? 'border-amber-300 ring-1 ring-amber-500/20 bg-amber-50/30'
                  : 'border-border hover:border-foreground/20'
              )}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {errorCount > 0 && pendingCount === 0
                    ? t?.knowledgeStatError || 'Failed'
                    : t?.knowledgeStatPending || 'Indexing'}
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                  {(errorCount > 0 && pendingCount === 0 ? errorCount : pendingCount).toLocaleString(
                    locale
                  )}
                </p>
              </div>
              <span
                className={cn(
                  'size-8 rounded-lg flex items-center justify-center shrink-0',
                  errorCount > 0 && pendingCount === 0
                    ? 'bg-red-50 text-red-600'
                    : 'bg-amber-50 text-amber-600'
                )}
                aria-hidden="true"
              >
                {errorCount > 0 && pendingCount === 0 ? (
                  <AlertCircle className="size-4" />
                ) : (
                  <Loader2 className={cn('size-4', pendingCount > 0 && 'animate-spin')} />
                )}
              </span>
            </button>

            <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between gap-3 shadow-2xs">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  {t?.knowledgeStatChunks || 'Total chunks'}
                </p>
                <p className="mt-1 text-lg font-semibold text-foreground tabular-nums">
                  {totalChunks.toLocaleString(locale)}
                </p>
              </div>
              <span
                className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <Layers className="size-4" />
              </span>
            </div>
          </div>
        ) : null}

        {/* Indexed Sources Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="kb-sources-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.knowledgeSourcesTitle || 'Indexed Sources'}
              </h2>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters
                    ? `${filteredAndSortedItems.length}/${items.length}`
                    : items.length}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-2">
              {pendingCount > 0 && (
                <Badge variant="warning" className="tabular-nums gap-1">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  <span>
                    {pendingCount} {t?.knowledgePendingBadge || 'indexing'}
                  </span>
                </Badge>
              )}
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={clearFilters}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <RotateCcw className="size-3" aria-hidden="true" />
                  <span>{t?.knowledgeClearFilters || 'Clear filters'}</span>
                </Button>
              )}
            </div>
          </div>

          {/* Search, Filter & Sort Toolbar */}
          {items.length > 0 && (
            <search className="px-5 py-3 border-b border-border bg-muted/20">
              <div className="flex flex-col md:flex-row md:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    aria-label={t?.knowledgeSearchPh || 'Search by title or URL...'}
                    placeholder={t?.knowledgeSearchPh || 'Search by title or URL...'}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="pl-8 bg-background"
                  />
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <Select
                    value={typeFilter}
                    onValueChange={(v) =>
                      setTypeFilter(
                        v as 'all' | 'file' | 'url' | 'sitemap' | 'llms_txt' | 'text'
                      )
                    }
                  >
                    <SelectTrigger
                      aria-label={t?.knowledgeColType || 'Type'}
                      className="w-full sm:w-36 bg-background"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        {t?.knowledgeFilterTypeAll || 'All types'}
                      </SelectItem>
                      <SelectItem value="file">{t?.knowledgeTypeFile || 'File'}</SelectItem>
                      <SelectItem value="url">{t?.knowledgeTypeUrl || 'URL'}</SelectItem>
                      <SelectItem value="sitemap">
                        {t?.knowledgeTypeSitemap || 'Sitemap'}
                      </SelectItem>
                      <SelectItem value="llms_txt">
                        {t?.knowledgeTypeLlmsTxt || 'llms.txt'}
                      </SelectItem>
                      <SelectItem value="text">{t?.knowledgeTypeText || 'Text'}</SelectItem>
                    </SelectContent>
                  </Select>

                  <Select
                    value={statusFilter}
                    onValueChange={(v) =>
                      setStatusFilter(v as 'all' | KnowledgeStatusGroup)
                    }
                  >
                    <SelectTrigger
                      aria-label={t?.knowledgeColStatus || 'Status'}
                      className="w-full sm:w-36 bg-background"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        {t?.knowledgeFilterStatusAll || 'All statuses'}
                      </SelectItem>
                      <SelectItem value="ready">
                        {t?.knowledgeStatusReady || 'Ready'}
                      </SelectItem>
                      <SelectItem value="indexing">
                        {t?.knowledgeStatusIndexing || 'Indexing...'}
                      </SelectItem>
                      <SelectItem value="error">
                        {t?.knowledgeStatusError || 'Error'}
                      </SelectItem>
                    </SelectContent>
                  </Select>

                  <Select value={sortSelectValue} onValueChange={handleSortSelectChange}>
                    <SelectTrigger
                      aria-label={t?.knowledgeSortLabel || 'Sort by'}
                      className="w-full sm:w-48 bg-background"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="indexedAt_desc">
                        {t?.knowledgeSortNewest || 'Newest first'}
                      </SelectItem>
                      <SelectItem value="indexedAt_asc">
                        {t?.knowledgeSortOldest || 'Oldest first'}
                      </SelectItem>
                      <SelectItem value="title_asc">
                        {t?.knowledgeSortTitleAsc || 'Title (A–Z)'}
                      </SelectItem>
                      <SelectItem value="title_desc">
                        {t?.knowledgeSortTitleDesc || 'Title (Z–A)'}
                      </SelectItem>
                      <SelectItem value="type_asc">
                        {t?.knowledgeSortTypeAsc || 'Type (A–Z)'}
                      </SelectItem>
                      <SelectItem value="type_desc">
                        {t?.knowledgeSortTypeDesc || 'Type (Z–A)'}
                      </SelectItem>
                      <SelectItem value="status_asc">
                        {t?.knowledgeSortStatus || 'Status (Ready first)'}
                      </SelectItem>
                      <SelectItem value="status_desc">
                        {t?.knowledgeSortStatusDesc || 'Status (Errors first)'}
                      </SelectItem>
                      <SelectItem value="chunks_desc">
                        {t?.knowledgeSortChunksDesc || 'Most chunks'}
                      </SelectItem>
                      <SelectItem value="chunks_asc">
                        {t?.knowledgeSortChunksAsc || 'Fewest chunks'}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </search>
          )}

          {isLoading ? (
            <TableRowsSkeleton
              rows={5}
              columns={5}
              label={t?.loadingSection || 'Loading knowledge sources...'}
            />
          ) : items.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-4">
              <div
                className="size-11 rounded-xl bg-muted border border-border/70 text-muted-foreground mx-auto flex items-center justify-center"
                aria-hidden="true"
              >
                <BookOpen className="size-5" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">
                  {t?.knowledgeEmptyTitle || 'No knowledge sources yet'}
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                  {t?.knowledgeEmptyHintCta ||
                    'Upload a PDF/Markdown file, crawl a URL, or add manual text to train your agent.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {!canIndexKnowledge && onNavigate ? (
                  <Button
                    type="button"
                    onClick={() => onNavigate('account/byok/embedding')}
                  >
                    <KeyRound className="size-3.5" aria-hidden="true" />
                    <span>{t?.knowledgeConfigureEmbeddingBtn || 'Configure Embedding'}</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={!canIndexKnowledge}
                    onClick={() => openCreateModal('file')}
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    <span>{t?.knowledgeNewBtn || 'Add source'}</span>
                  </Button>
                )}
              </div>
            </div>
          ) : filteredAndSortedItems.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-3">
              <EmptyState
                compact
                icon={Search}
                title={t?.knowledgeFilteredEmptyTitle || 'No matching sources'}
                hint={
                  t?.knowledgeFilteredEmptyHint ||
                  'Try adjusting your search or filters to see indexed sources.'
                }
              />
              <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>{t?.knowledgeClearFilters || 'Clear filters'}</span>
              </Button>
            </div>
          ) : (
            <div
              role="region"
              tabIndex={0}
              aria-labelledby="kb-sources-heading"
              className="overflow-x-auto"
            >
              <table className="w-full min-w-[680px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.knowledgeSourcesTitle || 'Indexed Sources'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <th
                      scope="col"
                      aria-sort={
                        sortField === 'title'
                          ? sortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                      className="text-muted-foreground h-9 p-0 text-left align-middle font-medium whitespace-nowrap"
                    >
                      <button
                        type="button"
                        onClick={() => handleColumnSort('title')}
                        className="w-full h-9 px-3 flex items-center gap-1.5 text-left hover:text-foreground transition cursor-pointer"
                      >
                        <span>{t?.knowledgeColTitle || 'Title'}</span>
                        {renderSortIcon('title')}
                      </button>
                    </th>
                    <th
                      scope="col"
                      aria-sort={
                        sortField === 'type'
                          ? sortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                      className="text-muted-foreground h-9 p-0 text-left align-middle font-medium whitespace-nowrap w-28"
                    >
                      <button
                        type="button"
                        onClick={() => handleColumnSort('type')}
                        className="w-full h-9 px-3 flex items-center gap-1.5 text-left hover:text-foreground transition cursor-pointer"
                      >
                        <span>{t?.knowledgeColType || 'Type'}</span>
                        {renderSortIcon('type')}
                      </button>
                    </th>
                    <th
                      scope="col"
                      aria-sort={
                        sortField === 'status'
                          ? sortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                      className="text-muted-foreground h-9 p-0 text-left align-middle font-medium whitespace-nowrap w-32"
                    >
                      <button
                        type="button"
                        onClick={() => handleColumnSort('status')}
                        className="w-full h-9 px-3 flex items-center gap-1.5 text-left hover:text-foreground transition cursor-pointer"
                      >
                        <span>{t?.knowledgeColStatus || 'Status'}</span>
                        {renderSortIcon('status')}
                      </button>
                    </th>
                    <th
                      scope="col"
                      aria-sort={
                        sortField === 'chunks'
                          ? sortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                      className="text-muted-foreground h-9 p-0 text-left align-middle font-medium whitespace-nowrap w-24"
                    >
                      <button
                        type="button"
                        onClick={() => handleColumnSort('chunks')}
                        className="w-full h-9 px-3 flex items-center gap-1.5 text-left hover:text-foreground transition cursor-pointer"
                      >
                        <span>{t?.knowledgeColChunks || 'Chunks'}</span>
                        {renderSortIcon('chunks')}
                      </button>
                    </th>
                    <th
                      scope="col"
                      aria-sort={
                        sortField === 'indexedAt'
                          ? sortDir === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                      className="text-muted-foreground h-9 p-0 text-left align-middle font-medium whitespace-nowrap w-40"
                    >
                      <button
                        type="button"
                        onClick={() => handleColumnSort('indexedAt')}
                        className="w-full h-9 px-3 flex items-center gap-1.5 text-left hover:text-foreground transition cursor-pointer"
                      >
                        <span>{t?.knowledgeColIndexedAt || 'Indexed at'}</span>
                        {renderSortIcon('indexedAt')}
                      </button>
                    </th>
                    <th scope="col" className="h-9 px-3 w-20 text-right" />
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredAndSortedItems.map((s) => {
                    const TypeIcon = getKnowledgeTypeIcon(s.type);
                    const isPending = PENDING_KB_STATUSES.has(s.status);
                    const isError = s.status === 'error' || s.status === 'failed';
                    const indexedTs = formatKnowledgeTimestamp(s.updatedAt || s.createdAt, locale);
                    const showSubtitleUrl =
                      s.sourceUrl &&
                      s.sourceUrl.trim() !== '' &&
                      s.sourceUrl.trim() !== String(s.title || '').trim();

                    return (
                      <TableRow key={s.id}>
                        <TableCell className="max-w-[320px]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="size-7 rounded-lg bg-secondary/80 text-secondary-foreground flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              <TypeIcon className="size-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => openEditSource(s)}
                                title={s.title}
                                className="block max-w-full truncate font-medium text-foreground hover:underline text-left cursor-pointer"
                              >
                                {s.title}
                              </button>
                              {showSubtitleUrl && (
                                <p
                                  title={s.sourceUrl}
                                  className="text-[11px] text-muted-foreground truncate mt-0.5"
                                >
                                  {s.sourceUrl}
                                </p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[11px] font-normal">
                            {formatKnowledgeType(s.type, t)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={getKnowledgeStatusVariant(s.status)}
                            title={isError && s.errorMessage ? s.errorMessage : undefined}
                            className="gap-1"
                          >
                            {isPending && (
                              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            )}
                            <span>{formatKnowledgeStatus(s.status, t)}</span>
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-foreground">
                          {Number(s.chunkCount || 0).toLocaleString(locale)}
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground whitespace-nowrap">
                          {isPending ? (
                            <span className="text-[11px] text-muted-foreground/80">
                              {t?.knowledgePendingDateLabel || 'Pending'}
                            </span>
                          ) : indexedTs ? (
                            <time dateTime={indexedTs.iso} title={indexedTs.full}>
                              {indexedTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {(s.type === 'url' || s.type === 'sitemap' || s.type === 'llms_txt') && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                title={
                                  !canIndexKnowledge
                                    ? t?.knowledgeMissingEmbeddingTitle ||
                                      'Embedding provider & model required'
                                    : t?.knowledgeResyncBtn || 'Re-sync now'
                                }
                                disabled={!canIndexKnowledge || resyncingId === s.id}
                                onClick={async () => {
                                  setResyncingId(s.id);
                                  try {
                                    await apiRequest(`/api/agents/${agent.id}/knowledge/${s.id}/resync`, {
                                      method: 'POST',
                                    });
                                    setNotice({
                                      type: 'info',
                                      text: `${s.title}: queued for re-sync.`,
                                    });
                                    await refresh().catch(() => undefined);
                                  } catch (err) {
                                    setNotice({ type: 'err', text: (err as Error).message });
                                  } finally {
                                    setResyncingId(null);
                                  }
                                }}
                                className="text-muted-foreground hover:text-foreground"
                              >
                                <RotateCcw className="size-3.5" aria-hidden="true" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              title={t?.knowledgeViewEditBtn || 'View / Edit'}
                              aria-label={`${t?.knowledgeEditAria || 'View or edit'} ${s.title}`}
                              onClick={() => openEditSource(s)}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${t?.knowledgeDeleteAria || 'Delete'} ${s.title}`}
                              onClick={() => setSourcePendingDelete(s)}
                              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Collapsible className="border-t border-border bg-muted/20">
            <CollapsibleTrigger className="w-full px-5 py-2.5 flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition cursor-pointer group">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Cpu className="size-3.5" aria-hidden="true" />
                <span>{t?.knowledgeTechDetails || 'Technical details'}</span>
              </span>
              <ChevronDown
                className="size-3.5 transition-transform group-data-[state=open]:rotate-180"
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="px-5 pb-3 pt-1 text-xs text-muted-foreground space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  {t?.embeddingModelLabel || 'Embedding model'}:{' '}
                  <code className="font-mono text-foreground">{agent.embeddingModel}</code>
                </span>
                {items.some((s) => s.embeddingDimensions) && (
                  <span>
                    {t?.knowledgeColVector || 'Vector'}:{' '}
                    <code className="font-mono text-foreground">
                      {Array.from(
                        new Set(
                          items
                            .map((s) => s.embeddingDimensions)
                            .filter(Boolean)
                            .map((d) => `${d}d`)
                        )
                      ).join(', ')}
                    </code>
                  </span>
                )}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </Card>

        {/* RAG Retrieval Debugger */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Search className="size-4 text-primary" aria-hidden="true" />
                <span>{t?.ragDebuggerTitle || 'RAG Retrieval Debugger'}</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t?.ragDebuggerSubtitle ||
                  'Test hybrid vector + full-text RRF search and inspect retrieved chunks.'}
              </p>
            </div>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!debugQuery.trim() || debuggingRag) return;
              setDebuggingRag(true);
              try {
                const res = await apiRequest<{ chunks: any[] }>(
                  `/api/agents/${agent.id}/knowledge/debug`,
                  {
                    method: 'POST',
                    body: { query: debugQuery.trim(), limit: 6 },
                  }
                );
                setDebugResults(res.chunks || []);
              } catch (err) {
                setNotice({ type: 'err', text: (err as Error).message });
              } finally {
                setDebuggingRag(false);
              }
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <Input
              value={debugQuery}
              onChange={(e) => setDebugQuery(e.target.value)}
              placeholder={t?.ragDebuggerPh || 'Enter a test user question...'}
              className="flex-1"
            />
            <Button type="submit" disabled={debuggingRag || !debugQuery.trim()}>
              {debuggingRag ? <Spinner size="xs" decorative /> : <Search className="size-3.5" />}
              <span>{t?.ragDebuggerRun || 'Test Retrieval'}</span>
            </Button>
          </form>
          {debugResults !== null && (
            <div className="space-y-2.5">
              {debugResults.length === 0 ? (
                <p className="text-xs text-muted-foreground">No matching chunks found.</p>
              ) : (
                debugResults.map((chunk: any, idx: number) => (
                  <div
                    key={chunk.id || idx}
                    className="rounded-lg border border-border bg-muted/30 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-foreground truncate">
                        #{idx + 1} · {chunk.sourceTitle || 'Source'}
                      </span>
                      <Badge variant="secondary" className="tabular-nums">
                        score {Number(chunk.score ?? chunk.rrfScore ?? 0).toFixed(4)}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed line-clamp-4">
                      {chunk.content}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </Card>

        {/* Unified Create Knowledge Source Modal (File / URL / Manual Text) */}
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            if (!open && !creating) {
              setCreateOpen(false);
              setCreateError(null);
            }
          }}
        >
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{t?.knowledgeModalTitle || 'Add knowledge source'}</DialogTitle>
              <DialogDescription>
                {t?.knowledgeModalDesc ||
                  'Choose how to feed your agent’s knowledge base for Hybrid RAG retrieval.'}
              </DialogDescription>
            </DialogHeader>

            <Tabs
              value={createMode}
              onValueChange={(v) => {
                if (creating) return;
                setCreateMode(v as KnowledgeCreateMode);
                setCreateError(null);
              }}
              className="space-y-4"
            >
              <TabsList className="grid grid-cols-1 sm:grid-cols-3 h-auto w-full gap-1.5 p-1.5 rounded-xl bg-zinc-100 border border-zinc-200/90">
                {[
                  {
                    value: 'file' as const,
                    icon: Upload,
                    label: t?.knowledgeModeFile || 'File',
                    sub: t?.knowledgeModeFileSub || 'PDF, MD, or TXT',
                  },
                  {
                    value: 'url' as const,
                    icon: Globe,
                    label: t?.knowledgeModeUrl || 'URL / Website',
                    sub: t?.knowledgeModeUrlSub || 'Page, sitemap, or llms.txt',
                  },
                  {
                    value: 'manual' as const,
                    icon: FileText,
                    label: t?.knowledgeModeManual || 'Manual Text',
                    sub: t?.knowledgeModeManualSub || 'FAQ, policies, or notes',
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <TabsTrigger
                      key={opt.value}
                      value={opt.value}
                      className="group flex flex-col items-start justify-start gap-1 rounded-lg border border-transparent px-3 py-2.5 text-left whitespace-normal text-zinc-700 hover:bg-white/75 hover:text-zinc-950 data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:border-zinc-300 data-[state=active]:shadow-sm transition-all"
                    >
                      <span className="inline-flex items-center gap-2 font-semibold text-xs">
                        <span
                          className="size-5 rounded-md bg-zinc-200/80 text-zinc-700 group-data-[state=active]:bg-zinc-900 group-data-[state=active]:text-white flex items-center justify-center shrink-0 transition-colors"
                          aria-hidden="true"
                        >
                          <Icon className="size-3" />
                        </span>
                        <span>{opt.label}</span>
                      </span>
                      <span className="text-[11px] font-normal text-zinc-600 leading-tight">
                        {opt.sub}
                      </span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>

              {createError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{createError}</AlertDescription>
                </Alert>
              )}

              {/* Mode 1: File Upload */}
              <TabsContent value="file">
                <form onSubmit={submitFileUpload} className="space-y-4">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(false);
                      handlePickedFile(e.dataTransfer.files?.[0]);
                    }}
                    className={cn(
                      'rounded-xl border-2 border-dashed p-6 text-center transition-colors',
                      isDraggingFile
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:border-foreground/30 bg-muted/20'
                    )}
                  >
                    <input
                      ref={fileInputRef}
                      id="kb-upload-file"
                      name="file"
                      type="file"
                      accept=".pdf,.md,.txt"
                      className="visually-hidden"
                      onChange={(e) => handlePickedFile(e.target.files?.[0])}
                    />

                    {selectedFile ? (
                      <div className="space-y-3">
                        <div className="inline-flex items-center gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5 text-left max-w-full shadow-2xs">
                          <span
                            className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            <FileUp className="size-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-foreground truncate max-w-[260px]">
                              {selectedFile.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground tabular-nums">
                              {formatKnowledgeBytes(selectedFile.size)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-center gap-2">
                          <label
                            htmlFor="kb-upload-file"
                            className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'cursor-pointer')}
                          >
                            {t?.knowledgeFileChangeBtn || 'Change file'}
                          </label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setSelectedFile(null);
                              if (fileInputRef.current) fileInputRef.current.value = '';
                            }}
                          >
                            <X className="size-3" aria-hidden="true" />
                            <span>{t?.cancel || 'Cancel'}</span>
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <label
                        htmlFor="kb-upload-file"
                        className="flex flex-col items-center gap-2 cursor-pointer"
                      >
                        <span
                          className="size-10 rounded-xl bg-background border border-border text-muted-foreground flex items-center justify-center shadow-2xs"
                          aria-hidden="true"
                        >
                          <Upload className="size-4" />
                        </span>
                        <span className="text-xs font-medium text-foreground">
                          {t?.knowledgeFileDropTitle || 'Click to choose a file or drag and drop'}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {t?.knowledgeFileDropHint ||
                            'Supported formats: .pdf, .md, .txt (up to 10 MB)'}
                        </span>
                      </label>
                    )}
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                      disabled={creating}
                    >
                      {t?.cancel || 'Cancel'}
                    </Button>
                    <Button type="submit" disabled={creating}>
                      {creating ? (
                        <Spinner size="xs" decorative />
                      ) : (
                        <Upload className="size-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {creating
                          ? t?.knowledgeUploadingMsg || 'Uploading...'
                          : t?.knowledgeUploadSubmitBtn || 'Upload & Index'}
                      </span>
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>

              {/* Mode 2: Crawl URL / Sitemap / llms.txt */}
              <TabsContent value="url">
                <form onSubmit={addUrl} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="kb-crawl-type">
                        {t?.knowledgeSourceTypeLabel || 'Source type'}
                      </Label>
                      <Select
                        value={crawlType}
                        onValueChange={(v) => setCrawlType(v as 'url' | 'sitemap' | 'llms_txt')}
                      >
                        <SelectTrigger id="kb-crawl-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="url">URL</SelectItem>
                          <SelectItem value="sitemap">sitemap.xml</SelectItem>
                          <SelectItem value="llms_txt">llms.txt</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="kb-crawl-url">
                        {t?.knowledgeSourceUrlLabel || 'Source URL'}
                      </Label>
                      <Input
                        id="kb-crawl-url"
                        name="url"
                        type="url"
                        required
                        maxLength={1000}
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="https://docs.example.com/llms.txt"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="kb-crawl-title">
                        {t?.knowledgeCustomTitleOptionalLabel || 'Custom title (optional)'}
                      </Label>
                      <Input
                        id="kb-crawl-title"
                        name="title"
                        maxLength={200}
                        placeholder={
                          t?.knowledgeCustomTitlePh || 'Leave blank to use the page URL'
                        }
                        value={urlTitle}
                        onChange={(e) => setUrlTitle(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="kb-sync-interval">
                        {t?.knowledgeSyncIntervalLabel || 'Auto Re-sync'}
                      </Label>
                      <Select
                        value={syncInterval}
                        onValueChange={(v) => setSyncInterval(v as 'manual' | 'daily' | 'weekly')}
                      >
                        <SelectTrigger id="kb-sync-interval">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="manual">Manual</SelectItem>
                          <SelectItem value="daily">Daily</SelectItem>
                          <SelectItem value="weekly">Weekly</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                      disabled={creating}
                    >
                      {t?.cancel || 'Cancel'}
                    </Button>
                    <Button type="submit" disabled={creating}>
                      {creating ? (
                        <Spinner size="xs" decorative />
                      ) : (
                        <Globe className="size-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {creating
                          ? t?.saving || 'Saving...'
                          : t?.knowledgeStartCrawlBtn || 'Start Crawl'}
                      </span>
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>

              {/* Mode 3: Manual Text / Q&A */}
              <TabsContent value="manual">
                <form onSubmit={addText} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="kb-manual-title">
                      {t?.knowledgeDocTitleLabel || 'Document title'}
                    </Label>
                    <Input
                      id="kb-manual-title"
                      name="title"
                      required
                      minLength={2}
                      maxLength={200}
                      placeholder={t?.knowledgeDocTitlePh || 'e.g. Pricing & Refund Policy'}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="kb-manual-content">
                        {t?.knowledgeDocContentLabel || 'Content'}
                      </Label>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {content.trim().length.toLocaleString(locale)} / 200,000
                      </span>
                    </div>
                    <Textarea
                      id="kb-manual-content"
                      name="content"
                      required
                      minLength={10}
                      maxLength={200000}
                      rows={5}
                      aria-describedby="kb-manual-content-hint"
                      placeholder={
                        t?.knowledgeDocContentPh || 'Paste FAQ, policies, or product rules...'
                      }
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                    />
                    <p id="kb-manual-content-hint" className="text-[11px] text-muted-foreground">
                      {t?.knowledgeMinCharsHint || 'Minimum 10 characters.'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="kb-manual-source-url">
                      {t?.knowledgeSourceUrlOptionalLabel || 'Reference URL (optional)'}
                    </Label>
                    <Input
                      id="kb-manual-source-url"
                      name="sourceUrl"
                      type="url"
                      maxLength={1000}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="https://docs.example.com/..."
                      value={manualSourceUrl}
                      onChange={(e) => setManualSourceUrl(e.target.value)}
                    />
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                      disabled={creating}
                    >
                      {t?.cancel || 'Cancel'}
                    </Button>
                    <Button type="submit" disabled={creating}>
                      {creating ? (
                        <Spinner size="xs" decorative />
                      ) : (
                        <Plus className="size-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {creating
                          ? t?.saving || 'Saving...'
                          : t?.knowledgeAddIndexBtn || 'Add & Index'}
                      </span>
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>
            </Tabs>
          </DialogContent>
        </Dialog>

        {/* View / Edit Knowledge Source Dialog */}
        <Dialog
          open={Boolean(editingSource)}
          onOpenChange={(open) => {
            if (!open) setEditingSource(null);
          }}
        >
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{t?.knowledgeEditTitle || 'Knowledge Source Details'}</DialogTitle>
              <DialogDescription>
                {t?.knowledgeEditDesc ||
                  'Inspect or update this knowledge source. Changing content re-queues indexing.'}
              </DialogDescription>
            </DialogHeader>

            {editingSource && (
              <form onSubmit={handleSaveEdit} className="space-y-4">
                {editError && (
                  <Alert variant="destructive">
                    <AlertDescription>{editError}</AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">{formatKnowledgeType(editingSource.type, t)}</Badge>
                  <Badge variant={getKnowledgeStatusVariant(editingSource.status)}>
                    {formatKnowledgeStatus(editingSource.status, t)}
                  </Badge>
                  <span className="text-muted-foreground tabular-nums">
                    {editingSource.chunkCount} {t?.knowledgeColChunks || 'Chunks'}
                  </span>
                  {editingSource.embeddingDimensions && (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {editingSource.embeddingDimensions}d
                    </span>
                  )}
                </div>

                {(editingSource.createdAt || editingSource.updatedAt) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                    {(() => {
                      const createdTs = formatKnowledgeTimestamp(editingSource.createdAt, locale);
                      const updatedTs = formatKnowledgeTimestamp(editingSource.updatedAt, locale);
                      return (
                        <>
                          {createdTs && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="size-3" aria-hidden="true" />
                              <span>{t?.knowledgeCreatedAtLabel || 'Created'}:</span>
                              <time dateTime={createdTs.iso}>{createdTs.full}</time>
                            </span>
                          )}
                          {updatedTs && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <span>{t?.knowledgeUpdatedAtLabel || 'Indexed / updated'}:</span>
                              <time dateTime={updatedTs.iso}>{updatedTs.full}</time>
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}

                {editingSource.errorMessage && (
                  <Alert variant="destructive">
                    <AlertDescription className="text-xs">
                      {editingSource.errorMessage}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="kb-edit-title">
                    {t?.knowledgeDocTitleLabel || 'Document title'}
                  </Label>
                  <Input
                    id="kb-edit-title"
                    required
                    minLength={2}
                    maxLength={200}
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </div>

                {editingSource.type === 'text' ? (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="kb-edit-content">
                        {t?.knowledgeDocContentLabel || 'Content'}
                      </Label>
                      <Textarea
                        id="kb-edit-content"
                        required
                        minLength={10}
                        maxLength={200000}
                        rows={7}
                        disabled={loadingEditContent}
                        placeholder={loadingEditContent ? t?.loadingSection || 'Loading...' : undefined}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="font-mono text-xs leading-relaxed"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="kb-edit-source-url">
                        {t?.knowledgeSourceUrlOptionalLabel || 'Reference URL (optional)'}
                      </Label>
                      <Input
                        id="kb-edit-source-url"
                        type="url"
                        maxLength={1000}
                        placeholder="https://docs.example.com/..."
                        value={editSourceUrl}
                        onChange={(e) => setEditSourceUrl(e.target.value)}
                      />
                    </div>
                  </>
                ) : editingSource.type === 'url' ||
                  editingSource.type === 'sitemap' ||
                  editingSource.type === 'llms_txt' ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="kb-edit-url">
                      {t?.knowledgeSourceUrlLabel || 'Source URL'}
                    </Label>
                    <Input
                      id="kb-edit-url"
                      type="url"
                      required
                      maxLength={1000}
                      value={editSourceUrl}
                      onChange={(e) => setEditSourceUrl(e.target.value)}
                    />
                  </div>
                ) : (
                  isSafeHttpUrl(editingSource.sourceUrl) && (
                    <div className="text-xs text-muted-foreground break-all">
                      <a
                        href={editingSource.sourceUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline inline-flex items-center gap-1"
                      >
                        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                        <span>{editingSource.sourceUrl}</span>
                      </a>
                    </div>
                  )
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingSource(null)}
                    disabled={savingEdit}
                  >
                    {t?.cancel || 'Cancel'}
                  </Button>
                  <Button type="submit" disabled={savingEdit || loadingEditContent}>
                    {savingEdit && <Spinner size="xs" decorative />}
                    <span>
                      {savingEdit ? t?.saving || 'Saving...' : t?.knowledgeSaveBtn || 'Save changes'}
                    </span>
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Delete Knowledge Source Confirmation */}
        <AlertDialog
          open={Boolean(sourcePendingDelete)}
          onOpenChange={(open) => {
            if (!open && !deletingSource) setSourcePendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t?.knowledgeDeleteTitle || 'Delete knowledge source?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t?.knowledgeDeleteDesc ||
                  'This action cannot be undone. The source and all its indexed chunks will be permanently removed:'}{' '}
                <strong className="text-foreground">{sourcePendingDelete?.title}</strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingSource}>
                {t?.cancel || 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  handleConfirmDelete();
                }}
                disabled={deletingSource}
                className={buttonVariants({ variant: 'destructive' })}
              >
                {deletingSource && <Spinner size="xs" decorative />}
                <span>
                  {deletingSource
                    ? t?.deleting || 'Deleting...'
                    : t?.knowledgeConfirmDeleteBtn || 'Yes, delete'}
                </span>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

type ToolsCreateMode = 'http' | 'mcp';
type ToolsSortField = 'createdAt' | 'name' | 'type' | 'endpoint' | 'mode';

export function ToolsMcpView({
  agent,
  lang = 'en',
  t,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data,
    isLoading,
    isValidating,
    refresh,
    setData,
  } = useCachedQuery<{ tools: any[]; mcpList: any[] }>(
    `agents/${agent.id}/tools-and-mcp`,
    async () => {
      const [tRes, mRes] = await Promise.all([
        apiRequest(`/api/agents/${agent.id}/tools`),
        apiRequest(`/api/agents/${agent.id}/mcp-servers`),
      ]);
      return { tools: tRes.items || [], mcpList: mRes.items || [] };
    }
  );
  const tools = data?.tools || [];
  const mcpList = data?.mcpList || [];

  // Create Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<ToolsCreateMode>('http');
  const [createError, setCreateError] = useState<string | null>(null);

  // HTTP tool form state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH'>('GET');
  const [url, setUrl] = useState('');
  const [requiresConfirmation, setRequiresConfirmation] = useState(false);
  const [creatingTool, setCreatingTool] = useState(false);

  // MCP server form state
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [creatingMcp, setCreatingMcp] = useState(false);

  // Edit HTTP tool modal state
  const [editingTool, setEditingTool] = useState<any | null>(null);
  const [editMethod, setEditMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH'>('GET');
  const [editName, setEditName] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editRequiresConfirmation, setEditRequiresConfirmation] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'http' | 'mcp'; item: any } | null>(
    null
  );
  const [deletingItem, setDeletingItem] = useState(false);

  // Test / Discover output state
  const [runningId, setRunningId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ title: string; payload: unknown } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Search, filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'http' | 'mcp'>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | 'GET' | 'POST' | 'PUT' | 'PATCH'>('all');
  const [sortField, setSortField] = useState<ToolsSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    setCreateOpen(false);
    setCreateError(null);
    setEditingTool(null);
    setPendingDelete(null);
    setTestResult(null);
    setNotice(null);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const combinedItems = useMemo(() => {
    const httpItems = tools.map((tool) => ({
      kind: 'http' as const,
      id: tool.id,
      name: tool.name || '',
      description: tool.description || '',
      method: tool.method || 'GET',
      url: tool.url || '',
      requiresConfirmation: Boolean(tool.requiresConfirmation),
      createdAt: tool.createdAt || null,
      raw: tool,
    }));
    const mcpItems = mcpList.map((server) => ({
      kind: 'mcp' as const,
      id: server.id,
      name: server.name || '',
      description: '',
      method: 'MCP',
      url: server.url || '',
      requiresConfirmation: false,
      createdAt: server.createdAt || null,
      raw: server,
    }));
    return [...httpItems, ...mcpItems];
  }, [tools, mcpList]);

  const hasActiveFilters =
    searchQuery.trim() !== '' || typeFilter !== 'all' || methodFilter !== 'all';

  function clearFilters() {
    setSearchQuery('');
    setTypeFilter('all');
    setMethodFilter('all');
  }

  function handleColumnSort(field: ToolsSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  function handleSortSelectChange(value: string) {
    const [field, dir] = value.split('_') as [ToolsSortField, SortDir];
    if (field && (dir === 'asc' || dir === 'desc')) {
      setSortField(field);
      setSortDir(dir);
    }
  }

  const filteredAndSortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = combinedItems.filter((item) => {
      if (typeFilter !== 'all' && item.kind !== typeFilter) return false;
      if (methodFilter !== 'all') {
        if (item.kind !== 'http' || item.method !== methodFilter) return false;
      }
      if (q) {
        const match =
          item.name.toLowerCase().includes(q) ||
          item.url.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.method.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortField) {
        case 'name':
          return factor * collator.compare(a.name, b.name);
        case 'type':
          return factor * collator.compare(`${a.kind}:${a.method}`, `${b.kind}:${b.method}`);
        case 'endpoint':
          return factor * collator.compare(a.url, b.url);
        case 'mode': {
          const rank = (entry: (typeof filtered)[number]) =>
            entry.kind === 'mcp' ? 2 : entry.requiresConfirmation ? 1 : 0;
          const diff = rank(a) - rank(b);
          return diff !== 0 ? factor * diff : collator.compare(a.name, b.name);
        }
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [combinedItems, searchQuery, typeFilter, methodFilter, sortField, sortDir, collator]);

  function openCreateModal(initialMode: ToolsCreateMode = 'http') {
    setCreateMode(initialMode);
    setCreateError(null);
    setCreateOpen(true);
  }

  function openEditTool(tool: any) {
    setEditingTool(tool);
    setEditMethod((tool.method as 'GET' | 'POST' | 'PUT' | 'PATCH') || 'GET');
    setEditName(tool.name || '');
    setEditUrl(tool.url || '');
    setEditDescription(tool.description || '');
    setEditRequiresConfirmation(Boolean(tool.requiresConfirmation));
    setEditError(null);
  }

  async function createTool(e: React.FormEvent) {
    e.preventDefault();
    if (creatingTool) return;
    setCreatingTool(true);
    setCreateError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/tools`, {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim(),
          method,
          url: url.trim(),
          requiresConfirmation,
          parameters: [],
        },
      });
      setName('');
      setDescription('');
      setUrl('');
      setRequiresConfirmation(false);
      setCreateOpen(false);
      setNotice({ type: 'ok', text: t?.toolsCreatedMsg || 'HTTP tool created.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreatingTool(false);
    }
  }

  async function createMcp(e: React.FormEvent) {
    e.preventDefault();
    if (creatingMcp) return;
    setCreatingMcp(true);
    setCreateError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/mcp-servers`, {
        method: 'POST',
        body: { name: mcpName.trim(), url: mcpUrl.trim(), headers: {} },
      });
      setMcpName('');
      setMcpUrl('');
      setCreateOpen(false);
      setNotice({ type: 'ok', text: t?.toolsMcpCreatedMsg || 'Remote MCP server connected.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreatingMcp(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTool || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/tools/${editingTool.id}`, {
        method: 'PATCH',
        body: {
          name: editName.trim(),
          description: editDescription.trim(),
          method: editMethod,
          url: editUrl.trim(),
          requiresConfirmation: editRequiresConfirmation,
        },
      });
      setEditingTool(null);
      setNotice({ type: 'ok', text: t?.toolsUpdatedMsg || 'HTTP tool updated.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || deletingItem) return;
    const { kind, item } = pendingDelete;
    setDeletingItem(true);
    try {
      const endpoint =
        kind === 'http'
          ? `/api/agents/${agent.id}/tools/${item.id}`
          : `/api/agents/${agent.id}/mcp-servers/${item.id}`;
      await apiRequest(endpoint, { method: 'DELETE' });
      setData((cur) => ({
        tools:
          kind === 'http'
            ? (cur?.tools || []).filter((tItem: any) => tItem.id !== item.id)
            : cur?.tools || [],
        mcpList:
          kind === 'mcp'
            ? (cur?.mcpList || []).filter((mItem: any) => mItem.id !== item.id)
            : cur?.mcpList || [],
      }));
      setPendingDelete(null);
      setNotice({
        type: 'ok',
        text:
          kind === 'http'
            ? t?.toolsDeletedMsg || 'HTTP tool removed.'
            : t?.toolsMcpDeletedMsg || 'Remote MCP server removed.',
      });
      void refresh().catch(() => undefined);
    } catch (err) {
      setPendingDelete(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setDeletingItem(false);
    }
  }

  async function runTest(tool: any) {
    if (runningId) return;
    setRunningId(tool.id);
    try {
      const res = await apiRequest(`/api/agents/${agent.id}/tools/${tool.id}/test`, {
        method: 'POST',
        body: { args: {}, mockSession: { user_id: 'demo-user', email: 'demo@example.com' } },
      });
      setTestResult({
        title: `${t?.toolsTestResultTitle || 'Test output'} — ${tool.name}`,
        payload: res,
      });
    } catch (err) {
      setTestResult({
        title: `${t?.toolsTestResultTitle || 'Test output'} — ${tool.name}`,
        payload: { error: (err as Error).message },
      });
    } finally {
      setRunningId(null);
    }
  }

  async function runDiscoverMcp(server: any) {
    if (runningId) return;
    setRunningId(server.id);
    try {
      const res = await apiRequest(`/api/agents/${agent.id}/mcp-servers/${server.id}/discover`, {
        method: 'POST',
      });
      setTestResult({
        title: `${t?.toolsDiscoverResultTitle || 'Discovered MCP tools'} — ${server.name}`,
        payload: res,
      });
    } catch (err) {
      setTestResult({
        title: `${t?.toolsDiscoverResultTitle || 'Discovered MCP tools'} — ${server.name}`,
        payload: { error: (err as Error).message },
      });
    } finally {
      setRunningId(null);
    }
  }

  const isSubmittingCreate = creatingTool || creatingMcp;

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-5">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.toolsTitle || 'Tools Studio & Remote MCP'}
              </h1>
              {isLoading ? (
                <>
                  <Skeleton className="h-5 w-14 rounded-full" />
                  <Skeleton className="h-5 w-14 rounded-full" />
                </>
              ) : (
                <>
                  <Badge variant="secondary" className="tabular-nums">
                    {tools.length} HTTP
                  </Badge>
                  <Badge variant="secondary" className="tabular-nums">
                    {mcpList.length} MCP
                  </Badge>
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.toolsSubtitle ||
                'Connect custom HTTP APIs and remote MCP servers so your agent can execute live actions.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
            <Button type="button" onClick={() => openCreateModal('http')}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t?.toolsNewBtn || 'Add Tool / MCP'}</span>
            </Button>
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t?.closeNotice}
        />

        {/* Tools & MCP Table Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wrench className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="tools-list-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.toolsListTitle || 'Tools & MCP Integrations'}
              </h2>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters
                    ? `${filteredAndSortedItems.length}/${combinedItems.length}`
                    : combinedItems.length}
                </Badge>
              )}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearFilters}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t?.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {combinedItems.length > 0 && (
            <TableSearchToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t?.toolsSearchPh || 'Search by name, URL, or description...'}
            >
              <Select
                value={typeFilter}
                onValueChange={(v) => {
                  const next = v as 'all' | 'http' | 'mcp';
                  setTypeFilter(next);
                  if (next === 'mcp') setMethodFilter('all');
                }}
              >
                <SelectTrigger
                  aria-label={t?.toolsColType || 'Type'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t?.toolsFilterTypeAll || 'All types'}</SelectItem>
                  <SelectItem value="http">{t?.toolsModeHttp || 'HTTP Tool'}</SelectItem>
                  <SelectItem value="mcp">{t?.toolsModeMcp || 'Remote MCP'}</SelectItem>
                </SelectContent>
              </Select>

              {typeFilter !== 'mcp' && (
                <Select
                  value={methodFilter}
                  onValueChange={(v) =>
                    setMethodFilter(v as 'all' | 'GET' | 'POST' | 'PUT' | 'PATCH')
                  }
                >
                  <SelectTrigger
                    aria-label={t?.toolsMethodLabel || 'Method'}
                    className="w-full sm:w-36 bg-background"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t?.toolsFilterMethodAll || 'All methods'}</SelectItem>
                    <SelectItem value="GET">GET</SelectItem>
                    <SelectItem value="POST">POST</SelectItem>
                    <SelectItem value="PUT">PUT</SelectItem>
                    <SelectItem value="PATCH">PATCH</SelectItem>
                  </SelectContent>
                </Select>
              )}

              <Select
                value={`${sortField}_${sortDir}`}
                onValueChange={handleSortSelectChange}
              >
                <SelectTrigger
                  aria-label={t?.tableSortLabel || 'Sort by'}
                  className="w-full sm:w-44 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="createdAt_desc">
                    {t?.tableSortNewest || 'Newest first'}
                  </SelectItem>
                  <SelectItem value="createdAt_asc">
                    {t?.tableSortOldest || 'Oldest first'}
                  </SelectItem>
                  <SelectItem value="name_asc">{t?.tableSortNameAsc || 'Name (A–Z)'}</SelectItem>
                  <SelectItem value="name_desc">{t?.tableSortNameDesc || 'Name (Z–A)'}</SelectItem>
                  <SelectItem value="type_asc">{t?.toolsColType || 'Type'}</SelectItem>
                </SelectContent>
              </Select>
            </TableSearchToolbar>
          )}

          {isLoading ? (
            <TableRowsSkeleton
              rows={4}
              columns={5}
              label={t?.loadingSection || 'Loading tools...'}
            />
          ) : combinedItems.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-4">
              <div
                className="size-11 rounded-xl bg-muted border border-border/70 text-muted-foreground mx-auto flex items-center justify-center"
                aria-hidden="true"
              >
                <Wrench className="size-5" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">
                  {t?.toolsEmptyTitle || 'No tools or MCP servers yet'}
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                  {t?.toolsEmptyHint ||
                    'Add an HTTP tool or connect a remote MCP server so your agent can execute live actions.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button type="button" onClick={() => openCreateModal('http')}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t?.toolsNewBtn || 'Add Tool / MCP'}</span>
                </Button>
              </div>
            </div>
          ) : filteredAndSortedItems.length === 0 ? (
            <TableFilteredEmpty
              title={t?.tableFilteredEmptyTitle || 'No matching items'}
              hint={t?.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t?.tableClearFilters || 'Clear filters'}
              onClear={clearFilters}
            />
          ) : (
            <TableScrollRegion labelledBy="tools-list-heading">
              <table className="w-full min-w-[720px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.toolsListTitle || 'Tools & MCP Integrations'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t?.toolsColName || 'Name'}
                      active={sortField === 'name'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('name')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.toolsColType || 'Type'}
                      active={sortField === 'type'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('type')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-32"
                    />
                    <SortableTableHead
                      label={t?.toolsColEndpoint || 'Endpoint'}
                      active={sortField === 'endpoint'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('endpoint')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.toolsColMode || 'Execution'}
                      active={sortField === 'mode'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('mode')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-36"
                    />
                    <SortableTableHead
                      label={t?.tableColCreatedAt || 'Created at'}
                      active={sortField === 'createdAt'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('createdAt')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-40"
                    />
                    <th scope="col" className="h-9 px-3 w-36 text-right text-muted-foreground font-medium">
                      <span className="visually-hidden">{t?.tableColActions || 'Actions'}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredAndSortedItems.map((item) => {
                    const isHttp = item.kind === 'http';
                    const Icon = isHttp ? Wrench : Server;
                    const createdTs = formatTimestamp(item.createdAt, locale);

                    return (
                      <TableRow key={`${item.kind}-${item.id}`}>
                        <TableCell className="max-w-[260px]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="size-7 rounded-lg bg-secondary/80 text-secondary-foreground flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              <Icon className="size-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              {isHttp ? (
                                <button
                                  type="button"
                                  onClick={() => openEditTool(item.raw)}
                                  title={item.name}
                                  className="block max-w-full truncate font-mono font-medium text-foreground hover:underline text-left cursor-pointer"
                                >
                                  {item.name}
                                </button>
                              ) : (
                                <span
                                  title={item.name}
                                  className="block max-w-full truncate font-medium text-foreground"
                                >
                                  {item.name}
                                </span>
                              )}
                              {item.description && (
                                <p
                                  title={item.description}
                                  className="text-[11px] text-muted-foreground truncate mt-0.5"
                                >
                                  {item.description}
                                </p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          {isHttp ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Badge variant="outline" className="text-[10px] font-normal">
                                HTTP
                              </Badge>
                              <Badge variant="info" className="font-mono text-[10px]">
                                {item.method}
                              </Badge>
                            </div>
                          ) : (
                            <Badge variant="secondary" className="font-mono text-[10px]">
                              MCP
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[260px]">
                          <code
                            title={item.url}
                            className="block truncate font-mono text-[11px] text-muted-foreground"
                          >
                            {item.url}
                          </code>
                        </TableCell>
                        <TableCell>
                          {isHttp ? (
                            item.requiresConfirmation ? (
                              <Badge variant="warning" className="text-[10px]">
                                {t?.toolsHitlBadge || 'Confirmation required'}
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="text-[10px]">
                                {t?.toolsModeAuto || 'Automatic'}
                              </Badge>
                            )
                          ) : (
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {t?.toolsModeSse || 'HTTP/SSE'}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground whitespace-nowrap">
                          {createdTs ? (
                            <time dateTime={createdTs.iso} title={createdTs.full}>
                              {createdTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {isHttp ? (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={runningId === item.id}
                                  onClick={() => runTest(item.raw)}
                                >
                                  {runningId === item.id ? (
                                    <Spinner size="xs" decorative />
                                  ) : (
                                    <Play className="size-3" aria-hidden="true" />
                                  )}
                                  <span>{t?.toolsTestBtn || 'Test Tool'}</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`Edit ${item.name}`}
                                  onClick={() => openEditTool(item.raw)}
                                  className="text-muted-foreground hover:text-foreground"
                                >
                                  <Pencil className="size-3.5" aria-hidden="true" />
                                </Button>
                              </>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={runningId === item.id}
                                onClick={() => runDiscoverMcp(item.raw)}
                              >
                                {runningId === item.id ? (
                                  <Spinner size="xs" decorative />
                                ) : (
                                  <Search className="size-3" aria-hidden="true" />
                                )}
                                <span>{t?.toolsDiscoverBtn || 'Discover'}</span>
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Delete ${item.name}`}
                              onClick={() => setPendingDelete({ kind: item.kind, item: item.raw })}
                              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollRegion>
          )}

          {testResult && (
            <div className="p-5 border-t border-border bg-muted/20 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Terminal className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{testResult.title}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t?.close || 'Close'}
                  onClick={() => setTestResult(null)}
                >
                  <X className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
              <pre className="p-3.5 rounded-xl bg-zinc-950 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                {JSON.stringify(testResult.payload, null, 2)}
              </pre>
            </div>
          )}
        </Card>

        {/* Create Tool / Remote MCP Modal */}
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            if (!open && !isSubmittingCreate) {
              setCreateOpen(false);
              setCreateError(null);
            }
          }}
        >
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{t?.toolsModalTitle || 'Add Tool or Remote MCP'}</DialogTitle>
              <DialogDescription>
                {t?.toolsModalDesc ||
                  'Connect a custom REST HTTP endpoint or a remote Model Context Protocol server.'}
              </DialogDescription>
            </DialogHeader>

            <Tabs
              value={createMode}
              onValueChange={(v) => {
                if (isSubmittingCreate) return;
                setCreateMode(v as ToolsCreateMode);
                setCreateError(null);
              }}
              className="space-y-4"
            >
              <TabsList className="grid grid-cols-1 sm:grid-cols-2 h-auto w-full gap-1.5 p-1.5 rounded-xl bg-zinc-100 border border-zinc-200/90">
                {[
                  {
                    value: 'http' as const,
                    icon: Wrench,
                    label: t?.toolsModeHttp || 'HTTP Tool',
                    sub: t?.toolsModeHttpSub || 'Custom REST endpoint',
                  },
                  {
                    value: 'mcp' as const,
                    icon: Server,
                    label: t?.toolsModeMcp || 'Remote MCP',
                    sub: t?.toolsModeMcpSub || 'HTTP/SSE server',
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <TabsTrigger
                      key={opt.value}
                      value={opt.value}
                      className="group flex flex-col items-start justify-start gap-1 rounded-lg border border-transparent px-3 py-2.5 text-left whitespace-normal text-zinc-700 hover:bg-white/75 hover:text-zinc-950 data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:border-zinc-300 data-[state=active]:shadow-sm transition-all"
                    >
                      <span className="inline-flex items-center gap-2 font-semibold text-xs">
                        <span
                          className="size-5 rounded-md bg-zinc-200/80 text-zinc-700 group-data-[state=active]:bg-zinc-900 group-data-[state=active]:text-white flex items-center justify-center shrink-0 transition-colors"
                          aria-hidden="true"
                        >
                          <Icon className="size-3" />
                        </span>
                        <span>{opt.label}</span>
                      </span>
                      <span className="text-[11px] font-normal text-zinc-600 leading-tight">
                        {opt.sub}
                      </span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>

              {createError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{createError}</AlertDescription>
                </Alert>
              )}

              <TabsContent value="http">
                <form onSubmit={createTool} className="space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="tool-method">{t?.toolsMethodLabel || 'Method'}</Label>
                      <Select
                        value={method}
                        onValueChange={(v) => setMethod(v as 'GET' | 'POST' | 'PUT' | 'PATCH')}
                      >
                        <SelectTrigger id="tool-method">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="GET">GET</SelectItem>
                          <SelectItem value="POST">POST</SelectItem>
                          <SelectItem value="PUT">PUT</SelectItem>
                          <SelectItem value="PATCH">PATCH</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="tool-name">{t?.toolsNameLabel || 'Tool name'}</Label>
                      <Input
                        id="tool-name"
                        required
                        autoFocus
                        placeholder="get_order_status"
                        className="font-mono"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="tool-url">{t?.toolsEndpointLabel || 'Endpoint URL'}</Label>
                    <Input
                      id="tool-url"
                      required
                      type="url"
                      placeholder="https://api.example.com/orders/{{session.user_id}}"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="tool-desc">
                      {t?.toolsDescLabel || 'Description for the LLM'}
                    </Label>
                    <Input
                      id="tool-desc"
                      required
                      minLength={5}
                      placeholder="Look up the latest order status for the signed-in visitor"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-0.5">
                    <Checkbox
                      id="tool-requires-confirm"
                      checked={requiresConfirmation}
                      onCheckedChange={(checked) => setRequiresConfirmation(checked === true)}
                    />
                    <Label htmlFor="tool-requires-confirm" className="font-normal cursor-pointer">
                      {t?.toolsConfirmLabel || 'Require Human-in-the-Loop confirmation in widget'}
                    </Label>
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                      disabled={creatingTool}
                    >
                      {t?.cancel || 'Cancel'}
                    </Button>
                    <Button type="submit" disabled={creatingTool}>
                      {creatingTool ? (
                        <Spinner size="xs" decorative />
                      ) : (
                        <Plus className="size-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {creatingTool
                          ? t?.saving || 'Saving...'
                          : t?.toolsSaveBtn || 'Save HTTP Tool'}
                      </span>
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>

              <TabsContent value="mcp">
                <form onSubmit={createMcp} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="mcp-name">{t?.toolsMcpNameLabel || 'Server name'}</Label>
                    <Input
                      id="mcp-name"
                      required
                      minLength={2}
                      placeholder="Billing MCP"
                      value={mcpName}
                      onChange={(e) => setMcpName(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="mcp-url">{t?.toolsMcpUrlLabel || 'Server URL'}</Label>
                    <Input
                      id="mcp-url"
                      required
                      type="url"
                      placeholder="https://mcp.example.com/sse"
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                    />
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateOpen(false)}
                      disabled={creatingMcp}
                    >
                      {t?.cancel || 'Cancel'}
                    </Button>
                    <Button type="submit" disabled={creatingMcp}>
                      {creatingMcp ? (
                        <Spinner size="xs" decorative />
                      ) : (
                        <Plus className="size-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {creatingMcp
                          ? t?.saving || 'Saving...'
                          : t?.toolsMcpConnectBtn || 'Connect MCP Server'}
                      </span>
                    </Button>
                  </DialogFooter>
                </form>
              </TabsContent>
            </Tabs>
          </DialogContent>
        </Dialog>

        {/* Edit HTTP Tool Dialog */}
        <Dialog
          open={Boolean(editingTool)}
          onOpenChange={(open) => {
            if (!open && !savingEdit) setEditingTool(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t?.toolsEditTitle || 'Edit HTTP Tool'}</DialogTitle>
              <DialogDescription>
                {t?.toolsEditDesc ||
                  'Update the HTTP endpoint configuration and LLM description.'}
              </DialogDescription>
            </DialogHeader>

            {editingTool && (
              <form onSubmit={handleSaveEdit} className="space-y-3.5">
                {editError && (
                  <Alert variant="destructive">
                    <AlertDescription>{editError}</AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="tool-edit-method">{t?.toolsMethodLabel || 'Method'}</Label>
                    <Select
                      value={editMethod}
                      onValueChange={(v) => setEditMethod(v as 'GET' | 'POST' | 'PUT' | 'PATCH')}
                    >
                      <SelectTrigger id="tool-edit-method">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="GET">GET</SelectItem>
                        <SelectItem value="POST">POST</SelectItem>
                        <SelectItem value="PUT">PUT</SelectItem>
                        <SelectItem value="PATCH">PATCH</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="tool-edit-name">{t?.toolsNameLabel || 'Tool name'}</Label>
                    <Input
                      id="tool-edit-name"
                      required
                      className="font-mono"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tool-edit-url">{t?.toolsEndpointLabel || 'Endpoint URL'}</Label>
                  <Input
                    id="tool-edit-url"
                    required
                    type="url"
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tool-edit-desc">
                    {t?.toolsDescLabel || 'Description for the LLM'}
                  </Label>
                  <Input
                    id="tool-edit-desc"
                    required
                    minLength={5}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  <Checkbox
                    id="tool-edit-confirm"
                    checked={editRequiresConfirmation}
                    onCheckedChange={(checked) => setEditRequiresConfirmation(checked === true)}
                  />
                  <Label htmlFor="tool-edit-confirm" className="font-normal cursor-pointer">
                    {t?.toolsConfirmLabel || 'Require Human-in-the-Loop confirmation in widget'}
                  </Label>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingTool(null)}
                    disabled={savingEdit}
                  >
                    {t?.cancel || 'Cancel'}
                  </Button>
                  <Button type="submit" disabled={savingEdit}>
                    {savingEdit && <Spinner size="xs" decorative />}
                    <span>
                      {savingEdit
                        ? t?.saving || 'Saving...'
                        : t?.knowledgeSaveBtn || 'Save changes'}
                    </span>
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Delete Tool / MCP Confirmation */}
        <AlertDialog
          open={Boolean(pendingDelete)}
          onOpenChange={(open) => {
            if (!open && !deletingItem) setPendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t?.toolsDeleteTitle || 'Delete integration?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t?.toolsDeleteDesc ||
                  'This action cannot be undone. The agent will no longer be able to call:'}{' '}
                <strong className="text-foreground">{pendingDelete?.item?.name}</strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingItem}>
                {t?.cancel || 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  handleConfirmDelete();
                }}
                disabled={deletingItem}
                className={buttonVariants({ variant: 'destructive' })}
              >
                {deletingItem && <Spinner size="xs" decorative />}
                <span>
                  {deletingItem
                    ? t?.deleting || 'Deleting...'
                    : t?.toolsConfirmDeleteBtn || 'Yes, delete'}
                </span>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

type ScheduleRuleSortField = 'day' | 'window' | 'duration' | 'timezone';
type BookingSortField = 'startsAt' | 'visitor' | 'email' | 'status';

function useAgentScheduleData(agentId: string) {
  return useCachedQuery<{ rules: any[]; blocks: any[]; bookings: any[] }>(
    `agents/${agentId}/schedule`,
    () => apiRequest(`/api/agents/${agentId}/schedule`)
  );
}

export function ScheduleView({
  agent,
  lang = 'en',
  t,
  initialBookingId,
  onConsumeInitialBooking,
  onNavigate,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
  initialBookingId?: string | null;
  onConsumeInitialBooking?: () => void;
  onNavigate?: (tab: string) => void;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data: scheduleData,
    isLoading,
    isValidating,
    refresh,
    setData,
  } = useAgentScheduleData(agent.id);
  const data = scheduleData || { rules: [], blocks: [], bookings: [] };

  const [bookingPendingAction, setBookingPendingAction] = useState<{
    booking: any;
    mode: 'cancel' | 'delete';
  } | null>(null);
  const [processingBooking, setProcessingBooking] = useState(false);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Bookings view mode & search / filter / sort
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [bookingsSearch, setBookingsSearch] = useState('');
  const [bookingsStatusFilter, setBookingsStatusFilter] = useState<'all' | 'confirmed' | 'cancelled'>('all');
  const [bookingsSortField, setBookingsSortField] = useState<BookingSortField>('startsAt');
  const [bookingsSortDir, setBookingsSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    setBookingPendingAction(null);
    setNotice(null);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasBookingsFilters = bookingsSearch.trim() !== '' || bookingsStatusFilter !== 'all';

  const filteredBookings = useMemo(() => {
    const q = bookingsSearch.trim().toLowerCase();
    const filtered = data.bookings.filter((b) => {
      const status = b.status === 'cancelled' ? 'cancelled' : 'confirmed';
      if (bookingsStatusFilter !== 'all' && status !== bookingsStatusFilter) return false;
      if (q) {
        const match =
          String(b.visitorName || '').toLowerCase().includes(q) ||
          String(b.visitorEmail || '').toLowerCase().includes(q) ||
          String(b.notes || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const factor = bookingsSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (bookingsSortField) {
        case 'visitor':
          return factor * collator.compare(String(a.visitorName || ''), String(b.visitorName || ''));
        case 'email':
          return factor * collator.compare(String(a.visitorEmail || ''), String(b.visitorEmail || ''));
        case 'status':
          return factor * collator.compare(String(a.status || 'confirmed'), String(b.status || 'confirmed'));
        case 'startsAt':
        default: {
          const aTime = new Date(a.startsAt || 0).getTime();
          const bTime = new Date(b.startsAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [data.bookings, bookingsSearch, bookingsStatusFilter, bookingsSortField, bookingsSortDir, collator]);

  function handleBookingSort(field: BookingSortField) {
    if (bookingsSortField === field) {
      setBookingsSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setBookingsSortField(field);
      setBookingsSortDir('asc');
    }
  }

  async function confirmBookingAction() {
    if (!bookingPendingAction || processingBooking) return;
    const { booking, mode } = bookingPendingAction;
    const prev = scheduleData;
    setProcessingBooking(true);
    try {
      if (mode === 'cancel') {
        await apiRequest(`/api/agents/${agent.id}/bookings/${booking.id}/cancel`, {
          method: 'POST',
        });
        setNotice({ type: 'ok', text: t?.scheduleBookingCancelledMsg || 'Booking cancelled.' });
      } else {
        await apiRequest(`/api/agents/${agent.id}/bookings/${booking.id}`, {
          method: 'DELETE',
        });
        setNotice({ type: 'ok', text: t?.scheduleBookingDeletedMsg || 'Booking deleted.' });
      }
      setBookingPendingAction(null);
      await refresh().catch(() => undefined);
    } catch (err) {
      if (prev) setData(prev);
      setBookingPendingAction(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setProcessingBooking(false);
    }
  }

  const bookingActionDialog = (
    <AlertDialog
      open={Boolean(bookingPendingAction)}
      onOpenChange={(open) => {
        if (!open && !processingBooking) setBookingPendingAction(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {bookingPendingAction?.mode === 'cancel'
              ? t?.scheduleCancelBookingTitle || 'Cancel this booking?'
              : t?.scheduleDeleteBookingTitle || 'Delete this booking?'}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {bookingPendingAction?.mode === 'cancel'
              ? t?.scheduleCancelBookingDesc ||
                'This will mark the scheduled meeting as cancelled:'
              : t?.scheduleDeleteBookingDesc ||
                'This will permanently delete this booking record:'}{' '}
            <strong className="text-foreground">
              {bookingPendingAction?.booking?.visitorName}
            </strong>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={processingBooking}>
            {t?.cancel || 'Cancel'}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              void confirmBookingAction();
            }}
            disabled={processingBooking}
            className={buttonVariants({ variant: 'destructive' })}
          >
            {processingBooking && <Spinner size="xs" decorative />}
            <span>
              {bookingPendingAction?.mode === 'cancel'
                ? processingBooking
                  ? t?.scheduleCancelling || 'Cancelling...'
                  : t?.scheduleConfirmCancelBtn || 'Yes, cancel'
                : processingBooking
                  ? t?.deleting || 'Deleting...'
                  : t?.knowledgeConfirmDeleteBtn || 'Yes, delete'}
            </span>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (viewMode === 'calendar') {
    return (
      <div className="page-enter flex-1 min-h-0 flex flex-col overflow-hidden bg-background">
        {/* Compact Full-Width Top Bar */}
        <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0 bg-card">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-base font-semibold text-foreground tracking-tight">
              {t?.schedule || 'Schedule'}
            </h1>
            {isLoading ? (
              <Skeleton className="h-5 w-16 rounded-full" />
            ) : (
              <Badge variant="secondary" className="tabular-nums">
                {data.bookings.length}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
            <div
              role="group"
              aria-label="Bookings display mode"
              className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
            >
              <button
                type="button"
                aria-pressed={true}
                onClick={() => setViewMode('calendar')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer bg-background text-foreground shadow-xs"
              >
                <Calendar className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleViewCalendar || 'Calendar'}</span>
              </button>
              <button
                type="button"
                aria-pressed={false}
                onClick={() => setViewMode('list')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <List className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleViewList || 'List'}</span>
              </button>
            </div>
            {onNavigate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onNavigate('schedule-rules')}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleConfigureRulesBtn || 'Configure rules'}</span>
              </Button>
            )}
          </div>
        </div>

        {notice && (
          <div className="px-4 pt-2 shrink-0">
            <NoticeBanner
              notice={notice}
              onDismiss={() => setNotice(null)}
              dismissLabel={t?.closeNotice}
            />
          </div>
        )}

        {isLoading ? (
          <div className="p-4 flex-1 min-h-0">
            <TableRowsSkeleton
              rows={6}
              columns={5}
              label={t?.loadingSection || 'Loading bookings...'}
            />
          </div>
        ) : (
          <ScheduleCalendarView
            agentId={agent.id}
            bookings={filteredBookings}
            locale={locale}
            initialBookingId={initialBookingId}
            onConsumeInitialBooking={onConsumeInitialBooking}
            t={t}
            onCancelBooking={(booking) => setBookingPendingAction({ booking, mode: 'cancel' })}
            onDeleteBooking={(booking) => setBookingPendingAction({ booking, mode: 'delete' })}
          />
        )}

        {bookingActionDialog}
      </div>
    );
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.schedule || 'Schedule'}
              </h1>
              {isLoading ? (
                <Skeleton className="h-5 w-24 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {data.bookings.length} {t?.scheduleBookingsTitle || 'Bookings'}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.scheduleBookingsSubtitle ||
                'Manage meetings booked by visitors through your widget.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
            <div
              role="group"
              aria-label="Bookings display mode"
              className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
            >
              <button
                type="button"
                aria-pressed={false}
                onClick={() => setViewMode('calendar')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <Calendar className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleViewCalendar || 'Calendar'}</span>
              </button>
              <button
                type="button"
                aria-pressed={true}
                onClick={() => setViewMode('list')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer bg-background text-foreground shadow-xs"
              >
                <List className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleViewList || 'List'}</span>
              </button>
            </div>
            {onNavigate && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onNavigate('schedule-rules')}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleConfigureRulesBtn || 'Configure rules'}</span>
              </Button>
            )}
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t?.closeNotice}
        />

        {/* Bookings Table Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="schedule-bookings-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.scheduleBookingsTitle || 'Bookings'}
              </h2>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasBookingsFilters
                    ? `${filteredBookings.length}/${data.bookings.length}`
                    : data.bookings.length}
                </Badge>
              )}
            </div>

            {hasBookingsFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setBookingsSearch('');
                  setBookingsStatusFilter('all');
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t?.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {data.bookings.length > 0 && (
            <TableSearchToolbar
              searchValue={bookingsSearch}
              onSearchChange={setBookingsSearch}
              searchPlaceholder={t?.scheduleBookingsSearchPh || 'Search visitor name or email...'}
            >
              <Select
                value={bookingsStatusFilter}
                onValueChange={(v) =>
                  setBookingsStatusFilter(v as 'all' | 'confirmed' | 'cancelled')
                }
              >
                <SelectTrigger
                  aria-label={t?.tableColStatus || 'Status'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t?.tableStatusFilterAll || 'All statuses'}
                  </SelectItem>
                  <SelectItem value="confirmed">
                    {t?.scheduleBookingStatusConfirmed || 'Confirmed'}
                  </SelectItem>
                  <SelectItem value="cancelled">
                    {t?.scheduleBookingStatusCancelled || 'Cancelled'}
                  </SelectItem>
                </SelectContent>
              </Select>

              {viewMode === 'list' && (
                <Select
                  value={`${bookingsSortField}_${bookingsSortDir}`}
                  onValueChange={(value) => {
                    const [field, dir] = value.split('_') as [BookingSortField, SortDir];
                    if (field && (dir === 'asc' || dir === 'desc')) {
                      setBookingsSortField(field);
                      setBookingsSortDir(dir);
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label={t?.tableSortLabel || 'Sort by'}
                    className="w-full sm:w-44 bg-background"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="startsAt_desc">
                      {t?.scheduleSortUpcoming || 'Date (newest first)'}
                    </SelectItem>
                    <SelectItem value="startsAt_asc">
                      {t?.scheduleSortOldest || 'Date (oldest first)'}
                    </SelectItem>
                    <SelectItem value="visitor_asc">
                      {t?.tableSortNameAsc || 'Name (A–Z)'}
                    </SelectItem>
                    <SelectItem value="status_asc">{t?.tableColStatus || 'Status'}</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </TableSearchToolbar>
          )}

          {isLoading ? (
            <TableRowsSkeleton
              rows={3}
              columns={5}
              label={t?.loadingSection || 'Loading bookings...'}
            />
          ) : data.bookings.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title={t?.scheduleBookingsEmptyTitle || 'No bookings yet'}
              hint={
                t?.scheduleBookingsEmptyHint ||
                'Confirmed meetings scheduled through your widget will appear here.'
              }
              compact
            />
          ) : filteredBookings.length === 0 ? (
            <TableFilteredEmpty
              title={t?.tableFilteredEmptyTitle || 'No matching items'}
              hint={t?.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t?.tableClearFilters || 'Clear filters'}
              onClear={() => {
                setBookingsSearch('');
                setBookingsStatusFilter('all');
              }}
            />
          ) : (
            <TableScrollRegion labelledBy="schedule-bookings-heading">
              <table className="w-full min-w-[660px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.scheduleBookingsTitle || 'Bookings'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t?.scheduleColVisitor || 'Visitor'}
                      active={bookingsSortField === 'visitor'}
                      direction={bookingsSortDir}
                      onSort={() => handleBookingSort('visitor')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.scheduleColEmail || 'Email'}
                      active={bookingsSortField === 'email'}
                      direction={bookingsSortDir}
                      onSort={() => handleBookingSort('email')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.scheduleColDateTime || 'Date & time'}
                      active={bookingsSortField === 'startsAt'}
                      direction={bookingsSortDir}
                      onSort={() => handleBookingSort('startsAt')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-44"
                    />
                    <SortableTableHead
                      label={t?.tableColStatus || 'Status'}
                      active={bookingsSortField === 'status'}
                      direction={bookingsSortDir}
                      onSort={() => handleBookingSort('status')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-28"
                    />
                    <th scope="col" className="h-9 px-3 w-36 text-right">
                      <span className="visually-hidden">{t?.tableColActions || 'Actions'}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredBookings.map((b) => {
                    const isCancelled = b.status === 'cancelled';
                    const startTs = formatTimestamp(b.startsAt, locale);
                    return (
                      <TableRow key={b.id}>
                        <TableCell className="font-medium text-foreground max-w-[180px] truncate">
                          {b.visitorName}
                        </TableCell>
                        <TableCell className="text-muted-foreground max-w-[200px] truncate">
                          {b.visitorEmail}
                        </TableCell>
                        <TableCell className="tabular-nums text-foreground whitespace-nowrap">
                          {startTs ? (
                            <time dateTime={startTs.iso} title={startTs.full}>
                              {startTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={isCancelled ? 'outline' : 'success'}
                            className="text-[10px]"
                          >
                            {isCancelled
                              ? t?.scheduleBookingStatusCancelled || 'Cancelled'
                              : t?.scheduleBookingStatusConfirmed || 'Confirmed'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button variant="outline" size="xs" asChild>
                              <a href={`/api/widget/${agent.id}/bookings/${b.id}/ics`}>
                                <Download className="size-3" aria-hidden="true" />
                                <span>.ics</span>
                              </a>
                            </Button>
                            {!isCancelled && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                title={t?.scheduleCancelBookingAction || 'Cancel booking'}
                                aria-label={`${t?.scheduleCancelBookingAction || 'Cancel booking'}: ${b.visitorName}`}
                                onClick={() => setBookingPendingAction({ booking: b, mode: 'cancel' })}
                                className="text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10"
                              >
                                <Ban className="size-3.5" aria-hidden="true" />
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              title={t?.scheduleDeleteBookingAction || 'Delete booking'}
                              aria-label={`${t?.scheduleDeleteBookingAction || 'Delete booking'}: ${b.visitorName}`}
                              onClick={() => setBookingPendingAction({ booking: b, mode: 'delete' })}
                              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
        </Card>

        {bookingActionDialog}
      </div>
    </div>
  );
}

export function ScheduleRulesView({
  agent,
  lang = 'en',
  t,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const weekdays = WEEKDAY_LABELS[lang] || WEEKDAY_LABELS.en;
  const {
    data: scheduleData,
    isLoading,
    isValidating,
    refresh,
    setData,
  } = useAgentScheduleData(agent.id);
  const data = scheduleData || { rules: [], blocks: [], bookings: [] };

  const defaultTimezone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);
  const timezoneOptions = useMemo(
    () =>
      Array.from(
        new Set([
          defaultTimezone,
          'UTC',
          'America/Sao_Paulo',
          'America/New_York',
          'America/Chicago',
          'America/Los_Angeles',
          'Europe/London',
          'Europe/Lisbon',
          'Europe/Madrid',
          'Asia/Tokyo',
        ])
      ),
    [defaultTimezone]
  );

  // Create Availability Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [daySelection, setDaySelection] = useState<string>('1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [slotDurationMinutes, setSlotDurationMinutes] = useState('30');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [creatingRule, setCreatingRule] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Delete confirmation modal
  const [rulePendingDelete, setRulePendingDelete] = useState<any | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Rules search / filter / sort
  const [rulesSearch, setRulesSearch] = useState('');
  const [rulesDayFilter, setRulesDayFilter] = useState<string>('all');
  const [rulesSortField, setRulesSortField] = useState<ScheduleRuleSortField>('day');
  const [rulesSortDir, setRulesSortDir] = useState<SortDir>('asc');

  useEffect(() => {
    setCreateOpen(false);
    setCreateError(null);
    setRulePendingDelete(null);
    setNotice(null);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasRulesFilters = rulesSearch.trim() !== '' || rulesDayFilter !== 'all';

  const filteredRules = useMemo(() => {
    const q = rulesSearch.trim().toLowerCase();
    const filtered = data.rules.filter((r) => {
      if (rulesDayFilter !== 'all' && String(r.dayOfWeek) !== rulesDayFilter) return false;
      if (q) {
        const dayLabel = (weekdays[r.dayOfWeek] || '').toLowerCase();
        const match =
          dayLabel.includes(q) ||
          String(r.startTime || '').toLowerCase().includes(q) ||
          String(r.endTime || '').toLowerCase().includes(q) ||
          String(r.timezone || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const factor = rulesSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (rulesSortField) {
        case 'window':
          return factor * collator.compare(`${a.startTime}-${a.endTime}`, `${b.startTime}-${b.endTime}`);
        case 'duration':
          return factor * ((Number(a.slotDurationMinutes) || 0) - (Number(b.slotDurationMinutes) || 0));
        case 'timezone':
          return factor * collator.compare(String(a.timezone || ''), String(b.timezone || ''));
        case 'day':
        default: {
          const dayDiff = (Number(a.dayOfWeek) || 0) - (Number(b.dayOfWeek) || 0);
          return dayDiff !== 0
            ? factor * dayDiff
            : collator.compare(String(a.startTime || ''), String(b.startTime || ''));
        }
      }
    });
  }, [data.rules, rulesSearch, rulesDayFilter, rulesSortField, rulesSortDir, weekdays, collator]);

  function handleRuleSort(field: ScheduleRuleSortField) {
    if (rulesSortField === field) {
      setRulesSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setRulesSortField(field);
      setRulesSortDir('asc');
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    if (creatingRule) return;
    if (startTime >= endTime) {
      setCreateError(t?.scheduleInvalidTimeRange || 'End time must be after start time.');
      return;
    }
    const targetDays =
      daySelection === 'weekdays'
        ? [1, 2, 3, 4, 5]
        : daySelection === 'all_days'
          ? [0, 1, 2, 3, 4, 5, 6]
          : [Number(daySelection)];
    setCreatingRule(true);
    setCreateError(null);
    try {
      const duration = Number(slotDurationMinutes) || 30;
      await Promise.all(
        targetDays.map((day) =>
          apiRequest(`/api/agents/${agent.id}/availability-rules`, {
            method: 'POST',
            body: {
              dayOfWeek: day,
              startTime,
              endTime,
              slotDurationMinutes: duration,
              timezone: timezone || defaultTimezone,
            },
          })
        )
      );
      setCreateOpen(false);
      setNotice({
        type: 'ok',
        text:
          targetDays.length > 1
            ? t?.scheduleRulesBulkCreatedMsg || 'Availability rules added for selected days.'
            : t?.scheduleRuleCreatedMsg || 'Availability rule added.',
      });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreatingRule(false);
    }
  }

  async function confirmDeleteRule() {
    if (!rulePendingDelete || deletingRule) return;
    const targetId = rulePendingDelete.id;
    const prev = scheduleData;
    setDeletingRule(true);
    setData((cur) => ({
      blocks: cur?.blocks || [],
      bookings: cur?.bookings || [],
      rules: (cur?.rules || []).filter((item: any) => item.id !== targetId),
    }));
    try {
      await apiRequest(`/api/agents/${agent.id}/availability-rules/${targetId}`, {
        method: 'DELETE',
      });
      setRulePendingDelete(null);
      setNotice({ type: 'ok', text: t?.scheduleRuleDeletedMsg || 'Availability rule deleted.' });
      void refresh().catch(() => undefined);
    } catch (err) {
      if (prev) setData(prev);
      setRulePendingDelete(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setDeletingRule(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.scheduleRulesTitle || 'Weekly Rules'}
              </h1>
              {isLoading ? (
                <Skeleton className="h-5 w-20 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {data.rules.length}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.scheduleRulesSubtitle ||
                'Configure weekly availability windows offered to visitors during scheduling.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
            <Button
              type="button"
              onClick={() => {
                setCreateError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t?.scheduleNewRuleBtn || 'New Availability'}</span>
            </Button>
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t?.closeNotice}
        />

        {/* Weekly Rules Table Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="schedule-rules-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.scheduleRulesTitle || 'Weekly Rules'}
              </h2>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasRulesFilters ? `${filteredRules.length}/${data.rules.length}` : data.rules.length}
                </Badge>
              )}
            </div>

            {hasRulesFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setRulesSearch('');
                  setRulesDayFilter('all');
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t?.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {data.rules.length > 0 && (
            <TableSearchToolbar
              searchValue={rulesSearch}
              onSearchChange={setRulesSearch}
              searchPlaceholder={t?.scheduleRulesSearchPh || 'Search day, time, or timezone...'}
            >
              <Select value={rulesDayFilter} onValueChange={setRulesDayFilter}>
                <SelectTrigger
                  aria-label={t?.scheduleColDay || 'Day'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t?.scheduleFilterAllDays || 'All days'}</SelectItem>
                  {weekdays.map((d, i) => (
                    <SelectItem key={d} value={String(i)}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={`${rulesSortField}_${rulesSortDir}`}
                onValueChange={(value) => {
                  const [field, dir] = value.split('_') as [ScheduleRuleSortField, SortDir];
                  if (field && (dir === 'asc' || dir === 'desc')) {
                    setRulesSortField(field);
                    setRulesSortDir(dir);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t?.tableSortLabel || 'Sort by'}
                  className="w-full sm:w-48 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="day_asc">
                    {t?.scheduleSortDayAsc || 'Day of week (Sun–Sat)'}
                  </SelectItem>
                  <SelectItem value="window_asc">
                    {t?.scheduleSortStartAsc || 'Start time (earliest)'}
                  </SelectItem>
                  <SelectItem value="duration_asc">
                    {t?.scheduleColDuration || 'Duration'}
                  </SelectItem>
                </SelectContent>
              </Select>
            </TableSearchToolbar>
          )}

          {isLoading ? (
            <TableRowsSkeleton
              rows={3}
              columns={4}
              label={t?.loadingSection || 'Loading availability rules...'}
            />
          ) : data.rules.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-4">
              <EmptyState
                icon={Clock}
                title={t?.scheduleRulesEmptyTitle || 'No availability rules yet'}
                hint={
                  t?.scheduleRulesEmptyHint ||
                  'Add at least one weekly window so visitors can book meetings.'
                }
                compact
              />
              <Button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t?.scheduleNewRuleBtn || 'New Availability'}</span>
              </Button>
            </div>
          ) : filteredRules.length === 0 ? (
            <TableFilteredEmpty
              title={t?.tableFilteredEmptyTitle || 'No matching items'}
              hint={t?.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t?.tableClearFilters || 'Clear filters'}
              onClear={() => {
                setRulesSearch('');
                setRulesDayFilter('all');
              }}
            />
          ) : (
            <TableScrollRegion labelledBy="schedule-rules-heading">
              <table className="w-full min-w-[540px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.scheduleRulesTitle || 'Weekly Rules'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t?.scheduleColDay || 'Day'}
                      active={rulesSortField === 'day'}
                      direction={rulesSortDir}
                      onSort={() => handleRuleSort('day')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-28"
                    />
                    <SortableTableHead
                      label={t?.scheduleColWindow || 'Window'}
                      active={rulesSortField === 'window'}
                      direction={rulesSortDir}
                      onSort={() => handleRuleSort('window')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.scheduleColDuration || 'Duration'}
                      active={rulesSortField === 'duration'}
                      direction={rulesSortDir}
                      onSort={() => handleRuleSort('duration')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-28"
                    />
                    <SortableTableHead
                      label={t?.scheduleColTimezone || 'Timezone'}
                      active={rulesSortField === 'timezone'}
                      direction={rulesSortDir}
                      onSort={() => handleRuleSort('timezone')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-32"
                    />
                    <th scope="col" className="h-9 px-3 w-16 text-right">
                      <span className="visually-hidden">{t?.tableColActions || 'Actions'}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredRules.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Badge variant="outline" className="w-12 justify-center">
                          {weekdays[r.dayOfWeek] ?? `Day ${r.dayOfWeek}`}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium text-foreground tabular-nums">
                        {r.startTime}–{r.endTime}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {r.slotDurationMinutes} min
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px]">
                          {r.timezone}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete availability rule ${weekdays[r.dayOfWeek] ?? r.dayOfWeek} ${r.startTime}-${r.endTime}`}
                          onClick={() => setRulePendingDelete(r)}
                          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
        </Card>

        {/* Create Availability Modal */}
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            if (!open && !creatingRule) {
              setCreateOpen(false);
              setCreateError(null);
            }
          }}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t?.scheduleAddRuleTitle || 'Add Availability Window'}</DialogTitle>
              <DialogDescription>
                {t?.scheduleModalDesc ||
                  'Set recurring booking windows for your agent to offer visitors.'}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreateRule} className="space-y-4">
              {createError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{createError}</AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sched-day">{t?.scheduleDayLabel || 'Day'}</Label>
                  <Select value={daySelection} onValueChange={setDaySelection}>
                    <SelectTrigger id="sched-day" autoFocus>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="weekdays">
                        {t?.scheduleWeekdaysOption || 'Weekdays (Mon–Fri)'}
                      </SelectItem>
                      <SelectItem value="all_days">
                        {t?.scheduleAllDaysOption || 'Every day (Sun–Sat)'}
                      </SelectItem>
                      <SelectSeparator />
                      {weekdays.map((d, i) => (
                        <SelectItem key={d} value={String(i)}>
                          {d}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sched-duration">
                    {t?.scheduleSlotDurationLabel || 'Slot duration'}
                  </Label>
                  <Select value={slotDurationMinutes} onValueChange={setSlotDurationMinutes}>
                    <SelectTrigger id="sched-duration">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="15">15 min</SelectItem>
                      <SelectItem value="30">30 min</SelectItem>
                      <SelectItem value="45">45 min</SelectItem>
                      <SelectItem value="60">60 min</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sched-start">{t?.scheduleStartLabel || 'Start'}</Label>
                  <Input
                    id="sched-start"
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="sched-end">{t?.scheduleEndLabel || 'End'}</Label>
                  <Input
                    id="sched-end"
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sched-timezone">{t?.scheduleTimezoneLabel || 'Timezone'}</Label>
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger id="sched-timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {timezoneOptions.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={creatingRule}
                >
                  {t?.cancel || 'Cancel'}
                </Button>
                <Button type="submit" disabled={creatingRule}>
                  {creatingRule ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {creatingRule
                      ? t?.saving || 'Saving...'
                      : t?.scheduleAddRuleBtn || 'Add Availability Rule'}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Delete Availability Rule Confirmation */}
        <AlertDialog
          open={Boolean(rulePendingDelete)}
          onOpenChange={(open) => {
            if (!open && !deletingRule) setRulePendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t?.scheduleDeleteRuleTitle || 'Delete availability rule?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t?.scheduleDeleteRuleDesc ||
                  'Visitors will no longer be offered slots from this window:'}{' '}
                <strong className="text-foreground">
                  {rulePendingDelete
                    ? `${weekdays[rulePendingDelete.dayOfWeek] ?? rulePendingDelete.dayOfWeek} ${rulePendingDelete.startTime}–${rulePendingDelete.endTime}`
                    : ''}
                </strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingRule}>
                {t?.cancel || 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void confirmDeleteRule();
                }}
                disabled={deletingRule}
                className={buttonVariants({ variant: 'destructive' })}
              >
                {deletingRule && <Spinner size="xs" decorative />}
                <span>
                  {deletingRule
                    ? t?.deleting || 'Deleting...'
                    : t?.knowledgeConfirmDeleteBtn || 'Yes, delete'}
                </span>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

type ProductSortField = 'createdAt' | 'name' | 'price' | 'status';

export function ProductsView({
  agent,
  lang = 'en',
  t,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data: productsData,
    isLoading: loading,
    isValidating,
    refresh,
    setData,
  } = useCachedQuery<{ items: any[] }>(`agents/${agent.id}/products`, () =>
    apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/products`)
  );
  const items = productsData?.items || [];

  // Create Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceLabel, setPriceLabel] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');

  // Edit Modal state
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [editName, setEditName] = useState('');
  const [editPriceLabel, setEditPriceLabel] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCheckoutUrl, setEditCheckoutUrl] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete Confirmation state
  const [productPendingDelete, setProductPendingDelete] = useState<any | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Search, filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortField, setSortField] = useState<ProductSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    setNotice(null);
    setCreateOpen(false);
    setCreateError(null);
    setEditingProduct(null);
    setProductPendingDelete(null);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasActiveFilters = searchQuery.trim() !== '' || statusFilter !== 'all';

  function clearFilters() {
    setSearchQuery('');
    setStatusFilter('all');
  }

  function handleColumnSort(field: ProductSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  const filteredAndSortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((p) => {
      const isActive = p.active !== false;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      if (q) {
        const match =
          String(p.name || '').toLowerCase().includes(q) ||
          String(p.description || '').toLowerCase().includes(q) ||
          String(p.priceLabel || '').toLowerCase().includes(q) ||
          String(p.checkoutUrl || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortField) {
        case 'name':
          return factor * collator.compare(String(a.name || ''), String(b.name || ''));
        case 'price':
          return factor * collator.compare(String(a.priceLabel || ''), String(b.priceLabel || ''));
        case 'status': {
          const diff = Number(b.active !== false) - Number(a.active !== false);
          return diff !== 0 ? factor * diff : collator.compare(String(a.name || ''), String(b.name || ''));
        }
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [items, searchQuery, statusFilter, sortField, sortDir, collator]);

  function openCreateModal() {
    setCreateError(null);
    setCreateOpen(true);
  }

  function openEditProduct(p: any) {
    setEditingProduct(p);
    setEditName(p.name || '');
    setEditPriceLabel(p.priceLabel || '');
    setEditDescription(p.description || '');
    setEditCheckoutUrl(p.checkoutUrl || '');
    setEditActive(p.active !== false);
    setEditError(null);
  }

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setCreateError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/products`, {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim(),
          priceLabel: priceLabel.trim(),
          checkoutUrl: checkoutUrl.trim(),
        },
      });
      setName('');
      setDescription('');
      setPriceLabel('');
      setCheckoutUrl('');
      setCreateOpen(false);
      setNotice({ type: 'ok', text: t?.productsCreatedMsg || 'Product card added.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProduct || savingEdit) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/products/${editingProduct.id}`, {
        method: 'PATCH',
        body: {
          name: editName.trim(),
          priceLabel: editPriceLabel.trim(),
          description: editDescription.trim(),
          checkoutUrl: editCheckoutUrl.trim(),
          active: editActive,
        },
      });
      setEditingProduct(null);
      setNotice({ type: 'ok', text: t?.productsUpdatedMsg || 'Product card updated.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!productPendingDelete || deletingProduct) return;
    const targetId = productPendingDelete.id;
    setDeletingProduct(true);
    try {
      await apiRequest(`/api/agents/${agent.id}/products/${targetId}`, {
        method: 'DELETE',
      });
      setData((prev) => ({
        items: (prev?.items || []).filter((item: any) => item.id !== targetId),
      }));
      setProductPendingDelete(null);
      setNotice({ type: 'ok', text: t?.productsDeletedMsg || 'Product card deleted.' });
      void refresh().catch(() => undefined);
    } catch (err) {
      setProductPendingDelete(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setDeletingProduct(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="w-full space-y-5">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.productsTitle || 'Products & Checkout Cards'}
              </h1>
              {loading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {items.length}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.productsSubtitle ||
                'Create structured product cards your agent can display inline during sales chats.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
            <Button type="button" onClick={openCreateModal}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t?.productsNewBtn || 'New Product'}</span>
            </Button>
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t?.closeNotice}
        />

        {/* Products Table Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShoppingBag className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="products-list-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.productsListTitle || 'Configured Products'}
              </h2>
              {loading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters
                    ? `${filteredAndSortedItems.length}/${items.length}`
                    : items.length}
                </Badge>
              )}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearFilters}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t?.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {items.length > 0 && (
            <TableSearchToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={
                t?.productsSearchPh || 'Search by name, description, price, or URL...'
              }
            >
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}
              >
                <SelectTrigger
                  aria-label={t?.tableColStatus || 'Status'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t?.tableStatusFilterAll || 'All statuses'}
                  </SelectItem>
                  <SelectItem value="active">{t?.tableStatusActive || 'Active'}</SelectItem>
                  <SelectItem value="inactive">
                    {t?.tableStatusInactive || 'Inactive'}
                  </SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={`${sortField}_${sortDir}`}
                onValueChange={(value) => {
                  const [field, dir] = value.split('_') as [ProductSortField, SortDir];
                  if (field && (dir === 'asc' || dir === 'desc')) {
                    setSortField(field);
                    setSortDir(dir);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t?.tableSortLabel || 'Sort by'}
                  className="w-full sm:w-44 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="createdAt_desc">
                    {t?.tableSortNewest || 'Newest first'}
                  </SelectItem>
                  <SelectItem value="createdAt_asc">
                    {t?.tableSortOldest || 'Oldest first'}
                  </SelectItem>
                  <SelectItem value="name_asc">{t?.tableSortNameAsc || 'Name (A–Z)'}</SelectItem>
                  <SelectItem value="name_desc">{t?.tableSortNameDesc || 'Name (Z–A)'}</SelectItem>
                  <SelectItem value="price_asc">
                    {t?.productsSortPriceAsc || 'Price (A–Z)'}
                  </SelectItem>
                </SelectContent>
              </Select>
            </TableSearchToolbar>
          )}

          {loading ? (
            <TableRowsSkeleton
              rows={4}
              columns={5}
              label={t?.productsLoading || 'Loading products...'}
            />
          ) : items.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-4">
              <EmptyState
                icon={ShoppingBag}
                title={t?.productsEmptyTitle || 'No products configured yet'}
                hint={
                  t?.productsEmptyHint ||
                  'Add your first product or plan so your agent can recommend checkout cards in chat.'
                }
                compact
              />
              <Button type="button" onClick={openCreateModal}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t?.productsNewBtn || 'New Product'}</span>
              </Button>
            </div>
          ) : filteredAndSortedItems.length === 0 ? (
            <TableFilteredEmpty
              title={t?.tableFilteredEmptyTitle || 'No matching items'}
              hint={t?.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t?.tableClearFilters || 'Clear filters'}
              onClear={clearFilters}
            />
          ) : (
            <TableScrollRegion labelledBy="products-list-heading">
              <table className="w-full min-w-[700px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.productsListTitle || 'Configured Products'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t?.productsColProduct || 'Product'}
                      active={sortField === 'name'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('name')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <SortableTableHead
                      label={t?.productsColPrice || 'Price'}
                      active={sortField === 'price'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('price')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-32"
                    />
                    <th scope="col" className="text-muted-foreground h-9 px-3 text-left align-middle font-medium whitespace-nowrap">
                      {t?.productsColCheckout || 'Checkout URL'}
                    </th>
                    <SortableTableHead
                      label={t?.tableColStatus || 'Status'}
                      active={sortField === 'status'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('status')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-28"
                    />
                    <SortableTableHead
                      label={t?.tableColCreatedAt || 'Created at'}
                      active={sortField === 'createdAt'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('createdAt')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-40"
                    />
                    <th scope="col" className="h-9 px-3 w-20 text-right">
                      <span className="visually-hidden">{t?.tableColActions || 'Actions'}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredAndSortedItems.map((p) => {
                    const isActive = p.active !== false;
                    const createdTs = formatTimestamp(p.createdAt, locale);
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="max-w-[280px]">
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              title={p.name}
                              className="block max-w-full truncate font-medium text-foreground hover:underline text-left cursor-pointer"
                            >
                              {p.name}
                            </button>
                            {p.description && (
                              <p
                                title={p.description}
                                className="text-[11px] text-muted-foreground truncate mt-0.5"
                              >
                                {p.description}
                              </p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-semibold tabular-nums text-foreground whitespace-nowrap">
                          {p.priceLabel}
                        </TableCell>
                        <TableCell className="max-w-[220px]">
                          {isSafeHttpUrl(p.checkoutUrl) ? (
                            <a
                              href={p.checkoutUrl.trim()}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={p.checkoutUrl}
                              className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 max-w-full"
                            >
                              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{p.checkoutUrl}</span>
                            </a>
                          ) : (
                            <span className="text-muted-foreground truncate block">
                              {p.checkoutUrl || '—'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={isActive ? 'success' : 'outline'} className="text-[10px]">
                            {isActive
                              ? t?.tableStatusActive || 'Active'
                              : t?.tableStatusInactive || 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground whitespace-nowrap">
                          {createdTs ? (
                            <time dateTime={createdTs.iso} title={createdTs.full}>
                              {createdTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${t?.productsEditAria || 'Edit product'} ${p.name}`}
                              onClick={() => openEditProduct(p)}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`${t?.productsDeleteAria || 'Delete product'} ${p.name}`}
                              onClick={() => setProductPendingDelete(p)}
                              className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
        </Card>

        {/* Create Product Modal */}
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            if (!open && !submitting) {
              setCreateOpen(false);
              setCreateError(null);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t?.productsAddTitle || 'New Product Card'}</DialogTitle>
              <DialogDescription>
                {t?.productsAddDesc ||
                  'Add a plan or product with pricing and a direct checkout link.'}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreateProduct} className="space-y-3.5">
              {createError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{createError}</AlertDescription>
                </Alert>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="prod-name">
                    {t?.productsNameLabel || 'Product / Plan Name'}
                  </Label>
                  <Input
                    id="prod-name"
                    required
                    autoFocus
                    minLength={2}
                    maxLength={150}
                    placeholder={t?.productsNamePh || 'e.g. Pro Plan'}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-price">{t?.productsPriceLabel || 'Price label'}</Label>
                  <Input
                    id="prod-price"
                    required
                    minLength={1}
                    maxLength={60}
                    placeholder={t?.productsPricePh || 'e.g. $49/mo'}
                    value={priceLabel}
                    onChange={(e) => setPriceLabel(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-desc">{t?.productsDescLabel || 'Short description'}</Label>
                <Textarea
                  id="prod-desc"
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={3}
                  placeholder={
                    t?.productsDescPh ||
                    'Unlimited conversations, priority support, and custom domain'
                  }
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-url">{t?.productsCheckoutLabel || 'Checkout URL'}</Label>
                <Input
                  id="prod-url"
                  required
                  type="url"
                  maxLength={1000}
                  placeholder={t?.productsCheckoutPh || 'https://checkout.example.com/pro'}
                  value={checkoutUrl}
                  onChange={(e) => setCheckoutUrl(e.target.value)}
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={submitting}
                >
                  {t?.cancel || 'Cancel'}
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {submitting
                      ? t?.saving || 'Saving...'
                      : t?.productsAddBtn || 'Add Product Card'}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Edit Product Dialog */}
        <Dialog
          open={Boolean(editingProduct)}
          onOpenChange={(open) => {
            if (!open && !savingEdit) setEditingProduct(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t?.productsEditTitle || 'Edit Product Card'}</DialogTitle>
              <DialogDescription>
                {t?.productsEditDesc || 'Update the product details and checkout link.'}
              </DialogDescription>
            </DialogHeader>

            {editingProduct && (
              <form onSubmit={handleSaveEdit} className="space-y-3.5">
                {editError && (
                  <Alert variant="destructive">
                    <AlertDescription>{editError}</AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="prod-edit-name">
                      {t?.productsNameLabel || 'Product / Plan Name'}
                    </Label>
                    <Input
                      id="prod-edit-name"
                      required
                      minLength={2}
                      maxLength={150}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="prod-edit-price">
                      {t?.productsPriceLabel || 'Price label'}
                    </Label>
                    <Input
                      id="prod-edit-price"
                      required
                      minLength={1}
                      maxLength={60}
                      value={editPriceLabel}
                      onChange={(e) => setEditPriceLabel(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-edit-desc">
                    {t?.productsDescLabel || 'Short description'}
                  </Label>
                  <Textarea
                    id="prod-edit-desc"
                    required
                    minLength={5}
                    maxLength={1000}
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="prod-edit-url">
                    {t?.productsCheckoutLabel || 'Checkout URL'}
                  </Label>
                  <Input
                    id="prod-edit-url"
                    required
                    type="url"
                    maxLength={1000}
                    value={editCheckoutUrl}
                    onChange={(e) => setEditCheckoutUrl(e.target.value)}
                  />
                </div>

                <div className="flex items-center gap-2 pt-0.5">
                  <Checkbox
                    id="prod-edit-active"
                    checked={editActive}
                    onCheckedChange={(checked) => setEditActive(checked === true)}
                  />
                  <Label htmlFor="prod-edit-active" className="font-normal cursor-pointer">
                    {t?.productsActiveLabel || 'Active (visible in agent recommendations)'}
                  </Label>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditingProduct(null)}
                    disabled={savingEdit}
                  >
                    {t?.cancel || 'Cancel'}
                  </Button>
                  <Button type="submit" disabled={savingEdit}>
                    {savingEdit && <Spinner size="xs" decorative />}
                    <span>
                      {savingEdit ? t?.saving || 'Saving...' : t?.productsSaveBtn || 'Save product'}
                    </span>
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Delete Product Confirmation */}
        <AlertDialog
          open={Boolean(productPendingDelete)}
          onOpenChange={(open) => {
            if (!open && !deletingProduct) setProductPendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t?.productsDeleteTitle || 'Delete this product?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t?.productsDeleteDesc ||
                  'This action cannot be undone. The product card will no longer be recommended by the agent:'}{' '}
                <strong className="text-foreground">{productPendingDelete?.name}</strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingProduct}>
                {t?.cancel || 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  handleConfirmDelete();
                }}
                disabled={deletingProduct}
                className={buttonVariants({ variant: 'destructive' })}
              >
                {deletingProduct && <Spinner size="xs" decorative />}
                <span>
                  {deletingProduct
                    ? t?.deleting || 'Deleting...'
                    : t?.productsConfirmDeleteBtn || 'Yes, delete product'}
                </span>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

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

type WebhookSortField = 'createdAt' | 'url' | 'status';

export function WebhooksView({
  agent,
  lang = 'en',
  t,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t?: Record<string, string>;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const {
    data: hooksData,
    isLoading,
    isValidating,
    refresh,
    setData,
  } = useCachedQuery<{ items: any[] }>(`agents/${agent.id}/webhooks`, () =>
    apiRequest<{ items: any[] }>(`/api/agents/${agent.id}/webhooks`)
  );
  const hooks = hooksData?.items || [];

  // Create Webhook Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEvent[]>([...WEBHOOK_EVENTS]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Delete confirmation state
  const [hookPendingDelete, setHookPendingDelete] = useState<any | null>(null);
  const [deletingHook, setDeletingHook] = useState(false);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Search, filter & sort state
  const [searchQuery, setSearchQuery] = useState('');
  const [eventFilter, setEventFilter] = useState<'all' | WebhookEvent>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortField, setSortField] = useState<WebhookSortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    setCreateOpen(false);
    setCreateError(null);
    setHookPendingDelete(null);
    setNotice(null);
  }, [agent.id]);

  const collator = useMemo(
    () => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
    [locale]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' || eventFilter !== 'all' || statusFilter !== 'all';

  function clearFilters() {
    setSearchQuery('');
    setEventFilter('all');
    setStatusFilter('all');
  }

  function handleColumnSort(field: WebhookSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = hooks.filter((h) => {
      const isActive = h.active !== false;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      if (eventFilter !== 'all') {
        const events = Array.isArray(h.events) ? h.events : [];
        if (!events.includes(eventFilter)) return false;
      }
      if (q) {
        const eventsText = Array.isArray(h.events) ? h.events.join(' ').toLowerCase() : '';
        const match =
          String(h.url || '').toLowerCase().includes(q) || eventsText.includes(q);
        if (!match) return false;
      }
      return true;
    });

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'url':
          return factor * collator.compare(String(a.url || ''), String(b.url || ''));
        case 'status': {
          const diff = Number(b.active !== false) - Number(a.active !== false);
          return diff !== 0 ? factor * diff : collator.compare(String(a.url || ''), String(b.url || ''));
        }
        case 'createdAt':
        default: {
          const aTime = new Date(a.createdAt || 0).getTime();
          const bTime = new Date(b.createdAt || 0).getTime();
          return factor * (aTime - bTime);
        }
      }
    });
  }, [hooks, searchQuery, eventFilter, statusFilter, sortField, sortDir, collator]);

  function openCreateModal() {
    setCreateError(null);
    setSelectedEvents([...WEBHOOK_EVENTS]);
    setCreateOpen(true);
  }

  function toggleEvent(ev: WebhookEvent, checked: boolean) {
    setSelectedEvents((prev) =>
      checked ? Array.from(new Set([...prev, ev])) : prev.filter((item) => item !== ev)
    );
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    if (selectedEvents.length === 0) {
      setCreateError(t?.webhooksEventsRequiredErr || 'Select at least one event.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await apiRequest(`/api/agents/${agent.id}/webhooks`, {
        method: 'POST',
        body: {
          url: url.trim(),
          secret,
          events: selectedEvents,
        },
      });
      setUrl('');
      setSecret('');
      setSelectedEvents([...WEBHOOK_EVENTS]);
      setCreateOpen(false);
      setNotice({ type: 'ok', text: t?.webhooksCreatedMsg || 'Webhook endpoint added.' });
      await refresh().catch(() => undefined);
    } catch (err) {
      setCreateError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!hookPendingDelete || deletingHook) return;
    const targetId = hookPendingDelete.id;
    const prev = hooksData;
    setDeletingHook(true);
    setData((cur) => ({
      items: (cur?.items || []).filter((item: any) => item.id !== targetId),
    }));
    try {
      await apiRequest(`/api/agents/${agent.id}/webhooks/${targetId}`, {
        method: 'DELETE',
      });
      setHookPendingDelete(null);
      setNotice({ type: 'ok', text: t?.webhooksDeletedMsg || 'Webhook endpoint removed.' });
      void refresh().catch(() => undefined);
    } catch (err) {
      if (prev) setData(prev);
      setHookPendingDelete(null);
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setDeletingHook(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.webhooksTitle || 'Outbound Webhooks'}
              </h1>
              <Badge variant="secondary" className="font-mono text-[11px]">
                HMAC-SHA256
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.webhooksSubtitle ||
                'Receive HMAC-SHA256 signed HTTP events when tickets, bookings, or leads are created.'}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <BackgroundSyncIndicator active={isValidating && !isLoading} label={t?.syncing} />
            <Button type="button" onClick={openCreateModal}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t?.webhooksNewBtn || 'New Webhook'}</span>
            </Button>
          </div>
        </div>

        <NoticeBanner
          notice={notice}
          onDismiss={() => setNotice(null)}
          dismissLabel={t?.closeNotice}
        />

        {/* Configured Webhooks Table Card */}
        <Card className="overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Webhook className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h2 id="webhooks-list-heading" className="text-sm font-semibold text-foreground truncate">
                {t?.webhooksListTitle || 'Configured Endpoints'}
              </h2>
              {isLoading ? (
                <Skeleton className="h-5 w-7 rounded-full" />
              ) : (
                <Badge variant="secondary" className="tabular-nums">
                  {hasActiveFilters ? `${filteredAndSorted.length}/${hooks.length}` : hooks.length}
                </Badge>
              )}
            </div>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={clearFilters}
                className="text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                <span>{t?.tableClearFilters || 'Clear filters'}</span>
              </Button>
            )}
          </div>

          {hooks.length > 0 && (
            <TableSearchToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t?.webhooksSearchPh || 'Search by endpoint URL or event...'}
            >
              <Select
                value={eventFilter}
                onValueChange={(v) => setEventFilter(v as 'all' | WebhookEvent)}
              >
                <SelectTrigger
                  aria-label={t?.webhooksColEvents || 'Events'}
                  className="w-full sm:w-44 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t?.webhooksFilterEventAll || 'All events'}
                  </SelectItem>
                  {WEBHOOK_EVENTS.map((ev) => (
                    <SelectItem key={ev} value={ev}>
                      {ev}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | 'active' | 'inactive')}
              >
                <SelectTrigger
                  aria-label={t?.tableColStatus || 'Status'}
                  className="w-full sm:w-36 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t?.tableStatusFilterAll || 'All statuses'}
                  </SelectItem>
                  <SelectItem value="active">{t?.tableStatusActive || 'Active'}</SelectItem>
                  <SelectItem value="inactive">
                    {t?.tableStatusInactive || 'Inactive'}
                  </SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={`${sortField}_${sortDir}`}
                onValueChange={(value) => {
                  const [field, dir] = value.split('_') as [WebhookSortField, SortDir];
                  if (field && (dir === 'asc' || dir === 'desc')) {
                    setSortField(field);
                    setSortDir(dir);
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t?.tableSortLabel || 'Sort by'}
                  className="w-full sm:w-44 bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="createdAt_desc">
                    {t?.tableSortNewest || 'Newest first'}
                  </SelectItem>
                  <SelectItem value="createdAt_asc">
                    {t?.tableSortOldest || 'Oldest first'}
                  </SelectItem>
                  <SelectItem value="url_asc">URL (A–Z)</SelectItem>
                  <SelectItem value="url_desc">URL (Z–A)</SelectItem>
                </SelectContent>
              </Select>
            </TableSearchToolbar>
          )}

          {isLoading ? (
            <TableRowsSkeleton
              rows={3}
              columns={4}
              label={t?.loadingSection || 'Loading webhooks...'}
            />
          ) : hooks.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-4">
              <EmptyState
                icon={Webhook}
                title={t?.webhooksEmptyTitle || 'No webhooks configured yet'}
                hint={
                  t?.webhooksEmptyHint ||
                  'Add an endpoint URL and signing secret to stream real-time events to your backend.'
                }
                compact
              />
              <Button type="button" onClick={openCreateModal}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t?.webhooksNewBtn || 'New Webhook'}</span>
              </Button>
            </div>
          ) : filteredAndSorted.length === 0 ? (
            <TableFilteredEmpty
              title={t?.tableFilteredEmptyTitle || 'No matching items'}
              hint={t?.tableFilteredEmptyHint || 'Try adjusting your search or filters.'}
              clearLabel={t?.tableClearFilters || 'Clear filters'}
              onClear={clearFilters}
            />
          ) : (
            <TableScrollRegion labelledBy="webhooks-list-heading">
              <table className="w-full min-w-[660px] caption-bottom text-xs">
                <caption className="visually-hidden">
                  {t?.webhooksListTitle || 'Configured Endpoints'}
                </caption>
                <thead className="[&_tr]:border-b bg-muted/40">
                  <tr className="border-b border-border">
                    <SortableTableHead
                      label={t?.webhooksColUrl || 'Endpoint URL'}
                      active={sortField === 'url'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('url')}
                      sortDescription={t?.tableSortableDesc}
                    />
                    <th scope="col" className="text-muted-foreground h-9 px-3 text-left align-middle font-medium whitespace-nowrap">
                      {t?.webhooksColEvents || 'Events'}
                    </th>
                    <SortableTableHead
                      label={t?.tableColStatus || 'Status'}
                      active={sortField === 'status'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('status')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-28"
                    />
                    <SortableTableHead
                      label={t?.tableColCreatedAt || 'Created at'}
                      active={sortField === 'createdAt'}
                      direction={sortDir}
                      onSort={() => handleColumnSort('createdAt')}
                      sortDescription={t?.tableSortableDesc}
                      className="w-40"
                    />
                    <th scope="col" className="h-9 px-3 w-16 text-right">
                      <span className="visually-hidden">{t?.tableColActions || 'Actions'}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_tr:last-child]:border-0">
                  {filteredAndSorted.map((h) => {
                    const isActive = h.active !== false;
                    const createdTs = formatTimestamp(h.createdAt, locale);
                    return (
                      <TableRow key={h.id}>
                        <TableCell className="max-w-[280px]">
                          <code
                            title={h.url}
                            className="block truncate font-mono font-medium text-foreground"
                          >
                            {h.url}
                          </code>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {(h.events || []).map((ev: string) => (
                              <Badge key={ev} variant="secondary" className="font-mono text-[10px]">
                                {ev}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={isActive ? 'success' : 'outline'} className="text-[10px]">
                            {isActive
                              ? t?.tableStatusActive || 'Active'
                              : t?.tableStatusInactive || 'Inactive'}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground whitespace-nowrap">
                          {createdTs ? (
                            <time dateTime={createdTs.iso} title={createdTs.full}>
                              {createdTs.short}
                            </time>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Delete webhook ${h.url}`}
                            onClick={() => setHookPendingDelete(h)}
                            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
        </Card>

        {/* Create Webhook Modal */}
        <Dialog
          open={createOpen}
          onOpenChange={(open) => {
            if (!open && !creating) {
              setCreateOpen(false);
              setCreateError(null);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t?.webhooksAddTitle || 'Add Webhook Endpoint'}</DialogTitle>
              <DialogDescription>
                {t?.webhooksAddDesc ||
                  'Payloads are signed with your secret and delivered for ticket, booking, and lead events.'}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreateWebhook} className="space-y-4">
              {createError && (
                <Alert variant="destructive">
                  <AlertDescription className="text-xs">{createError}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="webhook-url">{t?.webhooksUrlLabel || 'Endpoint URL'}</Label>
                <Input
                  id="webhook-url"
                  required
                  autoFocus
                  type="url"
                  placeholder="https://hooks.example.com/askmink"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="webhook-secret">
                  {t?.webhooksSecretLabel || 'HMAC Secret (min 16 chars)'}
                </Label>
                <Input
                  id="webhook-secret"
                  required
                  type="password"
                  minLength={16}
                  placeholder="whsec_••••••••••••••••"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label>{t?.webhooksEventsLabel || 'Subscribed events'}</Label>
                <div className="flex flex-wrap gap-3 pt-0.5">
                  {WEBHOOK_EVENTS.map((ev) => {
                    const checked = selectedEvents.includes(ev);
                    return (
                      <div key={ev} className="flex items-center gap-2">
                        <Checkbox
                          id={`webhook-ev-${ev}`}
                          checked={checked}
                          onCheckedChange={(val) => toggleEvent(ev, val === true)}
                        />
                        <Label
                          htmlFor={`webhook-ev-${ev}`}
                          className="font-mono text-xs font-normal cursor-pointer"
                        >
                          {ev}
                        </Label>
                      </div>
                    );
                  })}
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={creating}
                >
                  {t?.cancel || 'Cancel'}
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    <Plus className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {creating ? t?.saving || 'Saving...' : t?.webhooksAddBtn || 'Add Webhook'}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Delete Webhook Confirmation */}
        <AlertDialog
          open={Boolean(hookPendingDelete)}
          onOpenChange={(open) => {
            if (!open && !deletingHook) setHookPendingDelete(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t?.webhooksDeleteTitle || 'Delete webhook endpoint?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t?.webhooksDeleteDesc || 'Events will stop being delivered to:'}{' '}
                <strong className="text-foreground font-mono break-all">
                  {hookPendingDelete?.url}
                </strong>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingHook}>
                {t?.cancel || 'Cancel'}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  void handleConfirmDelete();
                }}
                disabled={deletingHook}
                className={buttonVariants({ variant: 'destructive' })}
              >
                {deletingHook && <Spinner size="xs" decorative />}
                <span>
                  {deletingHook
                    ? t?.deleting || 'Deleting...'
                    : t?.knowledgeConfirmDeleteBtn || 'Yes, delete'}
                </span>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}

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

  const [notice, setNotice] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [modalPurpose, setModalPurpose] = useState<'chat' | 'embedding' | null>(null);
  const [pendingAddModelKeyId, setPendingAddModelKeyId] = useState<string | null>(null);

  useEffect(() => {
    if (!notice || notice.type === 'err') return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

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

        {error && !notice && (
          <Alert variant="destructive" className="flex items-center justify-between gap-3">
            <AlertDescription>{error.message}</AlertDescription>
            <Button type="button" variant="outline" size="xs" onClick={() => void refresh()}>
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>{t?.retry || 'Retry'}</span>
            </Button>
          </Alert>
        )}

        {notice && (
          <Alert
            variant={notice.type === 'err' ? 'destructive' : notice.type === 'ok' ? 'success' : 'info'}
            className="flex items-center justify-between gap-3"
          >
            <AlertDescription>{notice.text}</AlertDescription>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t?.closeNotice || 'Dismiss notice'}
              className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 transition cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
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

            <TabsContent value="chat" className="mt-0">
              <ByokPurposeSection
                purpose="chat"
                settings={settings}
                keys={chatKeys}
                modelDetails={data?.modelDetails}
                t={t}
                onAddProviderClick={() => setModalPurpose('chat')}
                onMutateOptimistic={handleMutateOptimistic}
                onBackgroundSync={handleBackgroundSync}
                onNotify={setNotice}
                pendingAddModelKeyId={pendingAddModelKeyId}
                onConsumePendingAddModel={() => setPendingAddModelKeyId(null)}
              />
            </TabsContent>

            <TabsContent value="embedding" className="mt-0">
              <ByokPurposeSection
                purpose="embedding"
                settings={settings}
                keys={embeddingKeys}
                modelDetails={data?.modelDetails}
                t={t}
                onAddProviderClick={() => setModalPurpose('embedding')}
                onMutateOptimistic={handleMutateOptimistic}
                onBackgroundSync={handleBackgroundSync}
                onNotify={setNotice}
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
          onNotify={setNotice}
        />
      </div>
    </div>
  );
}

export function AccountSettingsView({
  t,
  onAccountUpdated,
}: {
  t?: Record<string, string>;
  onAccountUpdated: () => Promise<void> | void;
}) {
  const {
    data: settingsData,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{ settings: { allowedDomains?: string[] } }>('account/settings', () =>
    apiRequest<{ settings: { allowedDomains?: string[] } }>('/api/account/settings')
  );

  const serverDomains = Array.isArray(settingsData?.settings?.allowedDomains)
    ? settingsData!.settings.allowedDomains
    : [];
  const serverDomainsText = serverDomains.join('\n');

  const [domainsText, setDomainsText] = useState(serverDomainsText);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!dirty && settingsData) {
      setDomainsText(serverDomainsText);
    }
  }, [serverDomainsText, dirty, settingsData]);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  useEffect(() => {
    if (!notice || notice.type !== 'ok') return;
    const timer = window.setTimeout(() => {
      setNotice(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => {
      setJustSaved(false);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const parsedDomains = domainsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  async function handleSaveDomains(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice(null);
    setJustSaved(false);
    try {
      const res = await apiRequest<{ settings: { allowedDomains: string[] } }>(
        '/api/account/settings',
        {
          method: 'PATCH',
          body: { allowedDomains: parsedDomains },
        }
      );
      const nextDomains = res.settings?.allowedDomains || [];
      setData({ settings: { allowedDomains: nextDomains } });
      setDomainsText(nextDomains.join('\n'));
      setDirty(false);
      setNotice({
        type: 'ok',
        text: t?.globalDomainsSavedMsg || 'Allowed domains updated globally for all agents.',
      });
      setJustSaved(true);
      void Promise.resolve(onAccountUpdated()).catch(() => undefined);
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-foreground tracking-tight">
              {t?.accountSettingsTitle || 'Account Settings'}
            </h1>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.accountSettingsSubtitle ||
                'Manage global settings applied to all agents in your account.'}
            </p>
          </div>
          <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
        </div>

        {notice && (
          <Alert
            variant={notice.type === 'ok' ? 'success' : 'destructive'}
            role={notice.type === 'err' ? 'alert' : 'status'}
            className="flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              {notice.type === 'ok' && (
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              )}
              <AlertDescription className="font-medium">{notice.text}</AlertDescription>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t?.closeNotice || 'Dismiss notice'}
              className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 transition cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </Alert>
        )}

        <Card className="p-5">
          {loading ? (
            <div className="space-y-4" aria-busy="true">
              <span className="sr-only">{t?.loadingSection || 'Loading settings...'}</span>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 flex-1">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-72 max-w-full" />
                  </div>
                </div>
                <Skeleton className="h-5 w-7 rounded-full shrink-0" />
              </div>
              <Skeleton className="h-32 w-full rounded-lg" />
              <div className="flex justify-end">
                <Skeleton className="h-8 w-28 rounded-md" />
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveDomains} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    <Globe className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <Label
                      htmlFor="account-allowed-domains"
                      className="text-sm font-semibold text-foreground"
                    >
                      {t?.globalDomainsTitle || 'Allowed Domains'}
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t?.globalDomainsSubtitle ||
                        'Authorized origins allowed to embed any agent in this account (one per line).'}
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  {parsedDomains.length}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <Textarea
                  id="account-allowed-domains"
                  name="allowed_domains"
                  rows={6}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={'https://seusite.com.br\nhttp://localhost:5173'}
                  value={domainsText}
                  onChange={(e) => {
                    setDomainsText(e.target.value);
                    setDirty(true);
                    setJustSaved(false);
                  }}
                  aria-describedby="account-allowed-domains-hint"
                  className="font-mono text-xs leading-relaxed"
                />
                <p id="account-allowed-domains-hint" className="text-[11px] text-muted-foreground">
                  {t?.globalDomainsHint ||
                    'Example: https://yourdomain.com (include protocol http:// or https://).'}
                </p>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={saving}>
                  {saving ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    justSaved && <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {saving
                      ? t?.saving || 'Saving...'
                      : justSaved
                        ? t?.savedShort || 'Saved!'
                        : t?.byokSaveDomains || 'Save Domains'}
                  </span>
                </Button>
              </div>
            </form>
          )}
        </Card>

        <ApiKeysCard t={t} />
      </div>
    </div>
  );
}

function ApiKeysCard({ t }: { t?: Record<string, string> }) {
  const {
    data: keysData,
    isLoading,
    refresh,
  } = useCachedQuery<{ items: any[] }>('api-keys', () =>
    apiRequest<{ items: any[] }>('/api/api-keys')
  );
  const items = keysData?.items || [];
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdKeyOnce, setCreatedKeyOnce] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateKey(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiRequest<{ item: any; apiKeyOnce: string }>('/api/api-keys', {
        method: 'POST',
        body: { name: name.trim(), scopes: ['chat', 'read', 'mcp'] },
      });
      setCreatedKeyOnce(res.apiKeyOnce);
      setName('');
      await refresh().catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden="true" />
            <span>{t?.apiKeysTitle || 'Headless API Keys & MCP Server'}</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            {t?.apiKeysSubtitle ||
              'Use Bearer amk_... keys for /api/v1/* Headless endpoints and /api/mcp (Model Context Protocol).'}
          </p>
        </div>
        <a
          href="/api/openapi.json"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-primary hover:underline shrink-0"
        >
          OpenAPI 3.1
        </a>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {createdKeyOnce && (
        <Alert variant="success" className="space-y-2">
          <AlertDescription className="text-xs font-medium">
            Copy this API key now — it will not be shown again:
          </AlertDescription>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded bg-background/80 px-2.5 py-1.5 font-mono text-xs border border-border break-all">
              {createdKeyOnce}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(createdKeyOnce);
                setCopiedKey(true);
                setTimeout(() => setCopiedKey(false), 1500);
              }}
            >
              {copiedKey ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Alert>
      )}

      <form onSubmit={handleCreateKey} className="flex flex-col sm:flex-row gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Production Backend / Claude MCP"
          maxLength={100}
          className="flex-1"
        />
        <Button type="submit" disabled={creating || name.trim().length < 2}>
          {creating && <Spinner size="xs" decorative />}
          <span>Create API Key</span>
        </Button>
      </form>

      {isLoading ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No active API keys yet.</p>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border">
          {items.map((k: any) => (
            <div key={k.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-foreground truncate">{k.name}</div>
                <div className="text-[11px] text-muted-foreground font-mono">
                  {k.keyPrefix}•••••••• · {(k.scopes || []).join(', ')}
                </div>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={`Revoke ${k.name}`}
                onClick={async () => {
                  await apiRequest(`/api/api-keys/${k.id}`, { method: 'DELETE' });
                  await refresh().catch(() => undefined);
                }}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function AccountProfileView({
  t,
  onProfileUpdated,
  onNavigateToByok,
  onLogout,
}: {
  t?: Record<string, string>;
  onProfileUpdated?: (profile: { name: string }) => void;
  onNavigateToByok?: () => void;
  onLogout?: () => void;
}) {
  const {
    data: profileData,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{ profile: any }>('account/profile', () =>
    apiRequest<{ profile: any }>('/api/account/profile')
  );
  const profile = profileData?.profile ?? null;

  const [name, setName] = useState(profile?.name || '');
  const [profileDirty, setProfileDirty] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!profileDirty && profile) {
      setName(profile.name || '');
    }
  }, [profile?.name, profileDirty, profile]);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    setNotice(null);
    try {
      const res = await apiRequest<{ profile: any }>('/api/account/profile', {
        method: 'PATCH',
        body: {
          name: name.trim(),
        },
      });
      setData((prev) => ({ profile: { ...(prev?.profile || {}), ...res.profile } }));
      setProfileDirty(false);
      onProfileUpdated?.({ name: res.profile.name });
      setNotice({ type: 'ok', text: t?.profileSavedMsg || 'Profile updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (savingPw) return;
    setSavingPw(true);
    setNotice(null);
    try {
      await apiRequest('/api/account/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice({ type: 'ok', text: t?.profilePwUpdatedMsg || 'Password updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingPw(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t?.profileTitle || 'Account Profile'}
              </h1>
              <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t?.profileSubtitle ||
                'Manage your personal details, workspace name, and account security.'}
            </p>
          </div>
        </div>

        {notice && (
          <Alert variant={notice.type === 'ok' ? 'success' : 'destructive'}>
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        {/* Summary Header Card */}
        {loading ? (
          <>
            <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4" aria-busy="true">
              <span className="sr-only">{t?.loadingSection || 'Loading profile...'}</span>
              <div className="flex items-center gap-3.5 min-w-0">
                <Skeleton className="size-12 rounded-full shrink-0" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
              <div className="flex flex-wrap gap-5">
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-8 w-16" />
              </div>
            </Card>
            <Card className="p-5 space-y-4" aria-busy="true">
              <Skeleton className="h-4 w-32" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-8 w-28" />
            </Card>
          </>
        ) : (
          <>
            <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <Avatar className="size-12">
                  <AvatarFallback className="bg-primary text-primary-foreground text-base font-semibold">
                    {(profile?.name || 'U').slice(0, 1).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground truncate">
                    {profile?.name || '—'}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {profile?.email || '—'}
                  </div>
                </div>
              </div>

              <dl className="flex flex-wrap gap-5 text-xs">
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t?.profileRoleLabel || 'Role'}
                  </dt>
                  <dd className="font-semibold text-foreground uppercase mt-0.5">
                    {profile?.role || 'owner'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t?.profileAuthMethodLabel || 'Authentication'}
                  </dt>
                  <dd className="font-semibold text-foreground uppercase mt-0.5">
                    {profile?.authProvider || 'local'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">
                    {t?.profileAgentsCountLabel || 'Active agents'}
                  </dt>
                  <dd className="font-semibold text-foreground tabular-nums mt-0.5">
                    {profile?.agentsCount ?? 0}
                  </dd>
                </div>
              </dl>
            </Card>

            {/* Personal & Workspace Form */}
            <Card className="p-5">
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="flex items-center gap-2">
                  <User className="size-4 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-foreground">
                    {t?.profileTitle || 'Account Profile'}
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-name">{t?.profileNameLabel || 'Full name'}</Label>
                    <Input
                      id="profile-name"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        setProfileDirty(true);
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="profile-email">{t?.profileEmailLabel || 'Email address'}</Label>
                    <Input
                      id="profile-email"
                      readOnly
                      value={profile?.email || ''}
                      className="bg-muted text-muted-foreground"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <Button type="submit" disabled={savingProfile}>
                    {savingProfile && <Spinner size="xs" decorative />}
                    <span>
                      {savingProfile ? t?.saving || 'Saving...' : t?.profileSaveBtn || 'Save Profile'}
                    </span>
                  </Button>

                  {onLogout && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={onLogout}
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      {t?.logout || 'Sign out'}
                    </Button>
                  )}
                </div>
              </form>
            </Card>
          </>
        )}

        {/* Change Password */}
        {!loading && profile?.authProvider === 'local' && (
          <Card className="p-5">
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t?.profileSecurityTitle || 'Change Password'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t?.profileSecuritySubtitle || 'Use at least 8 characters (12+ recommended).'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="profile-curr-pw">
                    {t?.profileCurrentPw || 'Current password'}
                  </Label>
                  <Input
                    id="profile-curr-pw"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-new-pw">{t?.profileNewPw || 'New password'}</Label>
                  <Input
                    id="profile-new-pw"
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" disabled={savingPw}>
                {savingPw && <Spinner size="xs" decorative />}
                <span>
                  {savingPw ? t?.saving || 'Saving...' : t?.profileUpdatePwBtn || 'Update Password'}
                </span>
              </Button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}

export function AccountWorkspaceView({
  appMode = 'self-hosted',
  isPlus = false,
  t,
  onNavigate,
  onWorkspaceUpdated,
  onAccountUpdated,
}: {
  appMode?: 'self-hosted' | 'cloud';
  isPlus?: boolean;
  t?: Record<string, string>;
  onNavigate?: (tab: string) => void;
  onWorkspaceUpdated?: (workspace: { id: string; name: string }) => void;
  onAccountUpdated?: () => Promise<void> | void;
}) {
  const {
    data,
    isLoading: loading,
    isValidating,
    error: queryError,
    setData,
  } = useCachedQuery<{
    workspace: {
      id: string;
      name: string;
      role: string;
      mode: 'cloud' | 'self-hosted';
      isPlus: boolean;
      plan: 'free' | 'plus' | 'self-hosted';
    };
  }>('account/workspace', () => apiRequest('/api/account/workspace'));

  const {
    data: settingsData,
    isLoading: settingsLoading,
    setData: setSettingsData,
  } = useCachedQuery<{ settings: { allowedDomains?: string[] } }>('account/settings', () =>
    apiRequest<{ settings: { allowedDomains?: string[] } }>('/api/account/settings')
  );

  const serverDomains = Array.isArray(settingsData?.settings?.allowedDomains)
    ? settingsData!.settings.allowedDomains
    : [];
  const serverDomainsText = serverDomains.join('\n');

  const workspace = data?.workspace ?? null;
  const [name, setName] = useState(workspace?.name || '');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [domainsText, setDomainsText] = useState(serverDomainsText);
  const [domainsDirty, setDomainsDirty] = useState(false);
  const [savingDomains, setSavingDomains] = useState(false);
  const [justSavedDomains, setJustSavedDomains] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!dirty && workspace) {
      setName(workspace.name || '');
    }
  }, [workspace?.name, dirty, workspace]);

  useEffect(() => {
    if (!domainsDirty && settingsData) {
      setDomainsText(serverDomainsText);
    }
  }, [serverDomainsText, domainsDirty, settingsData]);

  useEffect(() => {
    if (queryError) {
      setNotice({ type: 'err', text: queryError.message });
    }
  }, [queryError]);

  const parsedDomains = domainsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  async function handleSaveDomains(e: React.FormEvent) {
    e.preventDefault();
    if (savingDomains) return;
    setSavingDomains(true);
    setNotice(null);
    setJustSavedDomains(false);
    try {
      const res = await apiRequest<{ settings: { allowedDomains: string[] } }>(
        '/api/account/settings',
        {
          method: 'PATCH',
          body: { allowedDomains: parsedDomains },
        }
      );
      const nextDomains = res.settings?.allowedDomains || [];
      setSettingsData({ settings: { allowedDomains: nextDomains } });
      setDomainsText(nextDomains.join('\n'));
      setDomainsDirty(false);
      setNotice({
        type: 'ok',
        text: t?.globalDomainsSavedMsg || 'Allowed domains updated globally for all agents.',
      });
      setJustSavedDomains(true);
      void Promise.resolve(onAccountUpdated?.()).catch(() => undefined);
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSavingDomains(false);
    }
  }

  const canEdit = workspace?.role === 'owner' || workspace?.role === 'admin';
  const effectiveMode = workspace?.mode ?? appMode;
  const effectiveIsPlus = workspace ? workspace.isPlus : isPlus;
  const effectivePlan =
    workspace?.plan ?? (effectiveMode !== 'cloud' ? 'self-hosted' : effectiveIsPlus ? 'plus' : 'free');

  async function handleSaveWorkspace(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !canEdit) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        workspace: {
          id: string;
          name: string;
          role: string;
          mode: 'cloud' | 'self-hosted';
          isPlus: boolean;
          plan: 'free' | 'plus' | 'self-hosted';
        };
      }>('/api/account/workspace', {
        method: 'PATCH',
        body: { name: name.trim() },
      });
      setData({ workspace: res.workspace });
      setDirty(false);
      onWorkspaceUpdated?.({ id: res.workspace.id, name: res.workspace.name });
      setNotice({ type: 'ok', text: t?.workspaceSavedMsg || 'Workspace updated successfully.' });
    } catch (err) {
      setNotice({ type: 'err', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold text-foreground tracking-tight">
              {t?.workspaceSettingsTitle || 'Workspace Settings'}
            </h1>
            <BackgroundSyncIndicator active={isValidating && !loading} label={t?.syncing} />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {t?.workspaceSettingsSubtitle ||
              'Manage the active workspace name and view its current plan.'}
          </p>
        </div>

        {notice && (
          <Alert variant={notice.type === 'ok' ? 'success' : 'destructive'}>
            <AlertDescription>{notice.text}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <Card className="p-5 space-y-4" aria-busy="true">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-8 w-32" />
          </Card>
        ) : (
          <Card className="p-5 space-y-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <Building2 className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">
                    {t?.workspaceCurrentPlanLabel || 'Current plan'}
                  </div>
                  <div className="mt-1 flex items-center gap-2 flex-wrap">
                    {effectivePlan === 'self-hosted' ? (
                      <Badge variant="success">
                        {t?.planSelfHostedBadge || 'Self-hosted'}
                      </Badge>
                    ) : effectivePlan === 'plus' ? (
                      <Badge variant="default" className="gap-1">
                        <Sparkles className="size-3" aria-hidden="true" />
                        <span>{t?.planPlusBadge || 'Plus plan'}</span>
                      </Badge>
                    ) : (
                      <Badge variant="secondary">{t?.planFreeBadge || 'Free plan'}</Badge>
                    )}
                  </div>
                </div>
              </div>

              {effectiveMode === 'cloud' && onNavigate && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('account/quota')}
                >
                  <span>{t?.quotaViewDetails || 'View quota'}</span>
                </Button>
              )}
            </div>

            <form onSubmit={handleSaveWorkspace} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="workspace-settings-name">
                  {t?.workspaceNameLabel || t?.profileWorkspaceLabel || 'Workspace name'}
                </Label>
                <Input
                  id="workspace-settings-name"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setDirty(true);
                  }}
                  disabled={!canEdit}
                />
              </div>

              {canEdit && (
                <Button type="submit" disabled={saving}>
                  {saving && <Spinner size="xs" decorative />}
                  <span>
                    {saving
                      ? t?.saving || 'Saving...'
                      : t?.workspaceSaveBtn || 'Save Workspace'}
                  </span>
                </Button>
              )}
            </form>
          </Card>
        )}

        {/* Allowed Domains */}
        <Card className="p-5">
          {settingsLoading ? (
            <div className="space-y-4" aria-busy="true">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-28 w-full rounded-lg" />
              <div className="flex justify-end">
                <Skeleton className="h-8 w-28 rounded-md" />
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveDomains} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0 mt-0.5"
                    aria-hidden="true"
                  >
                    <Globe className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <Label
                      htmlFor="account-allowed-domains"
                      className="text-sm font-semibold text-foreground"
                    >
                      {t?.globalDomainsTitle || 'Allowed Domains'}
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t?.globalDomainsSubtitle ||
                        'Authorized origins allowed to embed any agent in this account (one per line).'}
                    </p>
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  {parsedDomains.length}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <Textarea
                  id="account-allowed-domains"
                  name="allowed_domains"
                  rows={5}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={'https://seusite.com.br\nhttp://localhost:5173'}
                  value={domainsText}
                  onChange={(e) => {
                    setDomainsText(e.target.value);
                    setDomainsDirty(true);
                    setJustSavedDomains(false);
                  }}
                  aria-describedby="account-allowed-domains-hint"
                  className="font-mono text-xs leading-relaxed"
                />
                <p id="account-allowed-domains-hint" className="text-[11px] text-muted-foreground">
                  {t?.globalDomainsHint ||
                    'Example: https://yourdomain.com (include protocol http:// or https://).'}
                </p>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={savingDomains}>
                  {savingDomains ? (
                    <Spinner size="xs" decorative />
                  ) : (
                    justSavedDomains && <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {savingDomains
                      ? t?.saving || 'Saving...'
                      : justSavedDomains
                        ? t?.savedShort || 'Saved!'
                        : t?.byokSaveDomains || 'Save Domains'}
                  </span>
                </Button>
              </div>
            </form>
          )}
        </Card>

        <ApiKeysCard t={t} />
      </div>
    </div>
  );
}
