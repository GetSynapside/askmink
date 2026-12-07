import {
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Ban,
  Calendar,
  Clock,
  Download,
  List,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { ScheduleCalendarView } from '@/components/ScheduleCalendarView';
import {
  NoticeBanner,
  SortableTableHead,
  TableFilteredEmpty,
  TableScrollRegion,
  TableSearchToolbar,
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

