import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  ExternalLink,
  FileText,
  FileUp,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import { isSafeHttpUrl } from '@/components/SafeMarkdown';
import {
  Alert,
  AlertDescription,
  AlertTitle,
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
import { Card } from '@/components/ui/card';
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
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  BackgroundSyncIndicator,
  Skeleton,
  TableRowsSkeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  TableCell,
  TableRow,
} from '@/components/ui/table';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const VIEW_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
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

