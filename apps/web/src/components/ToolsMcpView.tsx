import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Server,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import {
  NoticeBanner,
  SortableTableHead,
  TableFilteredEmpty,
  TableScrollRegion,
  TableSearchToolbar,
  VIEW_LOCALES,
  formatTimestamp,
  type SortDir,
} from '@/components/DataTableControls';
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
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  BackgroundSyncIndicator,
  Skeleton,
  TableRowsSkeleton,
} from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableCell,
  TableRow,
} from '@/components/ui/table';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';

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

