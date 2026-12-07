import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Webhook,
} from 'lucide-react';
import type {
  SupportedLanguage,
  WebhookEvent,
} from '@askmink/shared';
import { WEBHOOK_EVENTS } from '@askmink/shared';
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
  Table,
  TableCell,
  TableRow,
} from '@/components/ui/table';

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

