import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Mail,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type CalendarDisplayMode = 'day' | 'week' | 'month';

interface NormalizedBooking {
  raw: any;
  id: string;
  visitorName: string;
  visitorEmail: string;
  notes: string;
  isCancelled: boolean;
  start: Date;
  end: Date;
  dayKey: string;
}

const HOUR_HEIGHT = 48; // px per hour
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeek(date: Date): Date {
  const d = startOfDay(date);
  d.setDate(d.getDate() - d.getDay());
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

function formatTimeShort(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

interface PositionedEvent {
  event: NormalizedBooking;
  topPx: number;
  heightPx: number;
  col: number;
  totalCols: number;
}

/**
 * Computes non-overlapping horizontal columns for events on a single day.
 */
function layoutDayEvents(events: NormalizedBooking[]): PositionedEvent[] {
  if (events.length === 0) return [];
  const sorted = [...events].sort((a, b) => a.start.getTime() - b.start.getTime());

  const groups: NormalizedBooking[][] = [];
  let currentGroup: NormalizedBooking[] = [];
  let groupEnd = 0;

  for (const ev of sorted) {
    const startMs = ev.start.getTime();
    const endMs = Math.max(ev.end.getTime(), startMs + 15 * 60 * 1000);
    if (currentGroup.length === 0 || startMs < groupEnd) {
      currentGroup.push(ev);
      groupEnd = Math.max(groupEnd, endMs);
    } else {
      groups.push(currentGroup);
      currentGroup = [ev];
      groupEnd = endMs;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  const result: PositionedEvent[] = [];

  for (const group of groups) {
    const colEnds: number[] = [];
    const assigned: { event: NormalizedBooking; col: number }[] = [];

    for (const ev of group) {
      const startMs = ev.start.getTime();
      const endMs = Math.max(ev.end.getTime(), startMs + 15 * 60 * 1000);
      let placedCol = colEnds.findIndex((end) => end <= startMs);
      if (placedCol === -1) {
        placedCol = colEnds.length;
        colEnds.push(endMs);
      } else {
        colEnds[placedCol] = endMs;
      }
      assigned.push({ event: ev, col: placedCol });
    }

    const totalCols = Math.max(1, colEnds.length);
    for (const { event, col } of assigned) {
      const startMinutes = event.start.getHours() * 60 + event.start.getMinutes();
      const durationMinutes = Math.max(
        20,
        (event.end.getTime() - event.start.getTime()) / 60000
      );
      const topPx = (startMinutes / 60) * HOUR_HEIGHT;
      const heightPx = Math.max(24, (durationMinutes / 60) * HOUR_HEIGHT);
      result.push({ event, topPx, heightPx, col, totalCols });
    }
  }

  return result;
}

export function ScheduleCalendarView({
  agentId,
  bookings,
  locale,
  t,
  initialBookingId,
  onConsumeInitialBooking,
  onCancelBooking,
  onDeleteBooking,
}: {
  agentId: string;
  bookings: any[];
  locale: string;
  t?: Record<string, string>;
  initialBookingId?: string | null;
  onConsumeInitialBooking?: () => void;
  onCancelBooking: (booking: any) => void;
  onDeleteBooking: (booking: any) => void;
}) {
  const [mode, setMode] = useState<CalendarDisplayMode>('week');
  const [cursorDate, setCursorDate] = useState<Date>(() => startOfDay(new Date()));
  const [selectedBooking, setSelectedBooking] = useState<NormalizedBooking | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);

  const today = useMemo(() => startOfDay(new Date()), []);
  const todayKey = toDayKey(today);

  const normalizedBookings = useMemo<NormalizedBooking[]>(() => {
    return bookings
      .map((b) => {
        const start = new Date(b.startsAt);
        if (Number.isNaN(start.getTime())) return null;
        const parsedEnd = b.endsAt ? new Date(b.endsAt) : null;
        const end =
          parsedEnd && !Number.isNaN(parsedEnd.getTime()) && parsedEnd > start
            ? parsedEnd
            : new Date(start.getTime() + 30 * 60 * 1000);
        return {
          raw: b,
          id: String(b.id),
          visitorName: String(b.visitorName || '—'),
          visitorEmail: String(b.visitorEmail || '—'),
          notes: String(b.notes || ''),
          isCancelled: b.status === 'cancelled',
          start,
          end,
          dayKey: toDayKey(start),
        };
      })
      .filter((item): item is NormalizedBooking => item !== null)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [bookings]);

  useEffect(() => {
    if (!initialBookingId || normalizedBookings.length === 0) return;
    const match = normalizedBookings.find((b) => b.id === initialBookingId);
    if (match) {
      setCursorDate(startOfDay(match.start));
      setSelectedBooking(match);
      onConsumeInitialBooking?.();
    }
  }, [initialBookingId, normalizedBookings, onConsumeInitialBooking]);

  const bookingsByDay = useMemo(() => {
    const map = new Map<string, NormalizedBooking[]>();
    for (const item of normalizedBookings) {
      const list = map.get(item.dayKey);
      if (list) list.push(item);
      else map.set(item.dayKey, [item]);
    }
    return map;
  }, [normalizedBookings]);

  // Auto-scroll timeline to 08:00 when switching to Day or Week view
  useEffect(() => {
    if ((mode === 'week' || mode === 'day') && timelineScrollRef.current) {
      timelineScrollRef.current.scrollTop = 8 * HOUR_HEIGHT - 12;
    }
  }, [mode]);

  function handleNavigatePeriod(direction: -1 | 1) {
    setCursorDate((prev) => {
      if (mode === 'day') return addDays(prev, direction);
      if (mode === 'week') return addDays(prev, direction * 7);
      return addMonths(prev, direction);
    });
  }

  function openDayView(date: Date) {
    setCursorDate(startOfDay(date));
    setMode('day');
  }

  const periodLabel = useMemo(() => {
    if (mode === 'day') {
      return new Intl.DateTimeFormat(locale, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }).format(cursorDate);
    }
    if (mode === 'week') {
      const start = startOfWeek(cursorDate);
      const end = addDays(start, 6);
      const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
      if (sameMonth) {
        const monthYear = new Intl.DateTimeFormat(locale, {
          month: 'long',
          year: 'numeric',
        }).format(start);
        return `${start.getDate()}–${end.getDate()} · ${monthYear}`;
      }
      const fmt = new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
      });
      return `${fmt.format(start)} – ${fmt.format(end)}, ${end.getFullYear()}`;
    }
    return new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
    }).format(cursorDate);
  }, [cursorDate, locale, mode]);

  const weekDays = useMemo(() => {
    const start = startOfWeek(cursorDate);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursorDate]);

  const weekdayHeaders = useMemo(() => {
    const base = startOfWeek(today);
    const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    return Array.from({ length: 7 }, (_, i) => fmt.format(addDays(base, i)));
  }, [locale, today]);

  const monthGridDays = useMemo(() => {
    const firstOfMonth = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const gridStart = startOfWeek(firstOfMonth);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [cursorDate]);

  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const nowTopPx = (nowMinutes / 60) * HOUR_HEIGHT;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-background">
      {/* Calendar Toolbar */}
      <div className="px-4 py-2 border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0 bg-card">
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCursorDate(today)}
          >
            {t?.scheduleCalToday || 'Today'}
          </Button>
          <div className="inline-flex items-center rounded-md border border-border bg-background">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t?.scheduleCalPrev || 'Previous'}
              onClick={() => handleNavigatePeriod(-1)}
              className="rounded-r-none"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t?.scheduleCalNext || 'Next'}
              onClick={() => handleNavigatePeriod(1)}
              className="rounded-l-none border-l border-border"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <h3 className="text-sm font-semibold text-foreground capitalize ml-1">
            {periodLabel}
          </h3>
        </div>

        <div
          role="group"
          aria-label="Calendar view mode"
          className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
        >
          {(
            [
              { id: 'day', label: t?.scheduleCalDay || 'Day' },
              { id: 'week', label: t?.scheduleCalWeek || 'Week' },
              { id: 'month', label: t?.scheduleCalMonth || 'Month' },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(item.id)}
                className={cn(
                  'px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* MONTH VIEW - full height, zero vertical scroll */}
      {mode === 'month' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-x-auto overflow-y-hidden">
          <div className="min-w-[680px] flex-1 min-h-0 flex flex-col">
            <div className="grid grid-cols-7 border-b border-border bg-muted/30 shrink-0">
              {weekdayHeaders.map((label) => (
                <div
                  key={label}
                  className="py-1.5 px-2 text-center text-[11px] font-medium uppercase tracking-wider text-muted-foreground border-r last:border-r-0 border-border"
                >
                  {label}
                </div>
              ))}
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-7 grid-rows-6">
              {monthGridDays.map((day) => {
                const key = toDayKey(day);
                const isCurrentMonth = day.getMonth() === cursorDate.getMonth();
                const isToday = key === todayKey;
                const dayEvents = bookingsByDay.get(key) || [];
                const visibleEvents = dayEvents.slice(0, 3);
                const overflowCount = dayEvents.length - visibleEvents.length;

                return (
                  <div
                    key={key}
                    className={cn(
                      'min-h-0 overflow-hidden p-1.5 border-b border-r border-border flex flex-col gap-0.5 transition-colors',
                      '[&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0',
                      !isCurrentMonth && 'bg-muted/20 text-muted-foreground/60'
                    )}
                  >
                    <div className="flex items-center justify-center sm:justify-between px-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openDayView(day)}
                        className={cn(
                          'size-6 rounded-full text-xs font-medium inline-flex items-center justify-center transition-colors cursor-pointer',
                          isToday
                            ? 'bg-primary text-primary-foreground'
                            : 'hover:bg-accent text-foreground',
                          !isCurrentMonth && !isToday && 'text-muted-foreground'
                        )}
                      >
                        {day.getDate()}
                      </button>
                    </div>

                    <div className="flex-1 min-h-0 flex flex-col gap-0.5 overflow-hidden">
                      {visibleEvents.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => setSelectedBooking(ev)}
                          className={cn(
                            'w-full text-left px-1.5 py-0.5 rounded text-[11px] leading-tight truncate transition-colors cursor-pointer border shrink-0',
                            ev.isCancelled
                              ? 'bg-muted text-muted-foreground border-border line-through'
                              : 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                          )}
                          title={`${formatTimeShort(ev.start, locale)} · ${ev.visitorName}`}
                        >
                          <span className="font-semibold tabular-nums mr-1">
                            {formatTimeShort(ev.start, locale)}
                          </span>
                          <span>{ev.visitorName}</span>
                        </button>
                      ))}
                      {overflowCount > 0 && (
                        <button
                          type="button"
                          onClick={() => openDayView(day)}
                          className="text-left px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                        >
                          +{overflowCount} {t?.scheduleCalMore || 'more'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* WEEK & DAY TIMELINE VIEW - single internal scroll with sticky day header */}
      {(mode === 'week' || mode === 'day') && (
        <div
          ref={timelineScrollRef}
          className="flex-1 min-h-0 overflow-auto relative"
        >
          {/* Sticky Day Header */}
          <div className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-xs">
            <div
              className={cn(
                'grid',
                mode === 'week'
                  ? 'min-w-[720px] grid-cols-[60px_repeat(7,minmax(0,1fr))]'
                  : 'grid-cols-[60px_minmax(0,1fr)]'
              )}
            >
              <div className="border-r border-border py-2 px-1 text-[10px] text-muted-foreground text-right pr-2 flex items-end justify-end">
                GMT{new Date().getTimezoneOffset() <= 0 ? '+' : '-'}
                {Math.abs(Math.floor(new Date().getTimezoneOffset() / 60))}
              </div>
              {(mode === 'week' ? weekDays : [cursorDate]).map((day) => {
                const key = toDayKey(day);
                const isToday = key === todayKey;
                const weekdayShort = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(day);
                return (
                  <div
                    key={key}
                    className="py-1.5 px-2 border-r last:border-r-0 border-border flex flex-col items-center gap-0.5"
                  >
                    <span
                      className={cn(
                        'text-[10px] uppercase tracking-wider font-medium',
                        isToday ? 'text-primary' : 'text-muted-foreground'
                      )}
                    >
                      {weekdayShort}
                    </span>
                    <button
                      type="button"
                      onClick={() => openDayView(day)}
                      className={cn(
                        'size-7 rounded-full text-sm font-semibold inline-flex items-center justify-center transition-colors cursor-pointer tabular-nums',
                        isToday
                          ? 'bg-primary text-primary-foreground'
                          : 'text-foreground hover:bg-accent'
                      )}
                    >
                      {day.getDate()}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Hourly Grid */}
          <div
            className={cn(
              'grid relative',
              mode === 'week'
                ? 'min-w-[720px] grid-cols-[60px_repeat(7,minmax(0,1fr))]'
                : 'grid-cols-[60px_minmax(0,1fr)]'
            )}
            style={{ height: `${24 * HOUR_HEIGHT}px` }}
          >
              {/* Time Gutter */}
              <div className="border-r border-border relative bg-muted/10 select-none">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    className="absolute left-0 right-0 pr-2 text-right text-[10px] text-muted-foreground tabular-nums -translate-y-2"
                    style={{ top: `${hour * HOUR_HEIGHT}px` }}
                  >
                    {hour > 0 ? `${String(hour).padStart(2, '0')}:00` : ''}
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              {(mode === 'week' ? weekDays : [cursorDate]).map((day) => {
                const key = toDayKey(day);
                const isToday = key === todayKey;
                const positioned = layoutDayEvents(bookingsByDay.get(key) || []);

                return (
                  <div
                    key={key}
                    className="relative border-r last:border-r-0 border-border"
                  >
                    {/* Hour grid lines */}
                    {HOURS.map((hour) => (
                      <div
                        key={hour}
                        className="absolute left-0 right-0 border-t border-border/80 pointer-events-none"
                        style={{ top: `${hour * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                      />
                    ))}

                    {/* Current time indicator */}
                    {isToday && (
                      <div
                        className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                        style={{ top: `${nowTopPx}px` }}
                      >
                        <span className="size-2 rounded-full bg-destructive -ml-1 shrink-0" />
                        <span className="h-[1.5px] w-full bg-destructive" />
                      </div>
                    )}

                    {/* Events */}
                    {positioned.map(({ event, topPx, heightPx, col, totalCols }) => {
                      const widthPct = 100 / totalCols;
                      const leftPct = col * widthPct;
                      const isCompact = heightPx < 40;

                      return (
                        <button
                          key={event.id}
                          type="button"
                          onClick={() => setSelectedBooking(event)}
                          style={{
                            top: `${topPx + 1}px`,
                            height: `${Math.max(22, heightPx - 2)}px`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                          }}
                          className={cn(
                            'absolute z-10 rounded-md px-2 py-0.5 text-left overflow-hidden border transition-colors cursor-pointer flex flex-col justify-center shadow-2xs',
                            event.isCancelled
                              ? 'bg-muted text-muted-foreground border-border'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                          )}
                        >
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <span
                              className={cn(
                                'text-[11px] font-semibold truncate',
                                event.isCancelled && 'line-through'
                              )}
                            >
                              {isCompact && (
                                <span className="font-normal opacity-90 tabular-nums mr-1">
                                  {formatTimeShort(event.start, locale)}
                                </span>
                              )}
                              {event.visitorName}
                            </span>
                            {!isCompact && mode === 'day' && (
                              <Badge
                                variant={event.isCancelled ? 'outline' : 'secondary'}
                                className="text-[9px] shrink-0"
                              >
                                {event.isCancelled
                                  ? t?.scheduleBookingStatusCancelled || 'Cancelled'
                                  : t?.scheduleBookingStatusConfirmed || 'Confirmed'}
                              </Badge>
                            )}
                          </div>
                          {!isCompact && (
                            <span className="text-[10px] opacity-90 tabular-nums truncate">
                              {formatTimeShort(event.start, locale)} – {formatTimeShort(event.end, locale)}
                            </span>
                          )}
                          {mode === 'day' && heightPx >= 56 && event.visitorEmail !== '—' && (
                            <span className="text-[10px] opacity-85 truncate mt-0.5">
                              {event.visitorEmail}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
      )}

      {/* Booking Details Modal */}
      <Dialog
        open={Boolean(selectedBooking)}
        onOpenChange={(open) => {
          if (!open) setSelectedBooking(null);
        }}
      >
        <DialogContent className="max-w-md">
          {selectedBooking && (
            <>
              <DialogHeader className="space-y-1.5">
                <div className="flex items-center gap-2 pr-6">
                  <DialogTitle className="truncate text-base">
                    {selectedBooking.visitorName}
                  </DialogTitle>
                  <Badge
                    variant={selectedBooking.isCancelled ? 'outline' : 'success'}
                    className="text-[10px] shrink-0"
                  >
                    {selectedBooking.isCancelled
                      ? t?.scheduleBookingStatusCancelled || 'Cancelled'
                      : t?.scheduleBookingStatusConfirmed || 'Confirmed'}
                  </Badge>
                </div>
                <DialogDescription className="flex items-center gap-1.5 text-xs text-muted-foreground capitalize">
                  <Calendar className="size-3.5 shrink-0" aria-hidden="true" />
                  <time dateTime={selectedBooking.start.toISOString()}>
                    {new Intl.DateTimeFormat(locale, {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    }).format(selectedBooking.start)}
                  </time>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatTimeShort(selectedBooking.start, locale)} –{' '}
                    {formatTimeShort(selectedBooking.end, locale)}
                  </span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-1 text-xs">
                {selectedBooking.visitorEmail && selectedBooking.visitorEmail !== '—' && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                    <a
                      href={`mailto:${selectedBooking.visitorEmail}`}
                      className="truncate hover:text-foreground hover:underline"
                    >
                      {selectedBooking.visitorEmail}
                    </a>
                  </div>
                )}

                {selectedBooking.notes && (
                  <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
                    <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                      {t?.scheduleCalNotesLabel || 'Notes'}
                    </p>
                    <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                      {selectedBooking.notes}
                    </p>
                  </div>
                )}
              </div>

              <DialogFooter className="border-t border-border pt-3 flex-row items-center justify-between gap-2 sm:justify-between">
                <Button variant="outline" size="sm" asChild>
                  <a href={`/api/widget/${agentId}/bookings/${selectedBooking.id}/ics`}>
                    <Download className="size-3.5" aria-hidden="true" />
                    <span>{t?.scheduleDownloadIcs || 'Download .ics'}</span>
                  </a>
                </Button>

                <div className="flex items-center gap-1.5">
                  {!selectedBooking.isCancelled && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        const raw = selectedBooking.raw;
                        setSelectedBooking(null);
                        onCancelBooking(raw);
                      }}
                      className="text-amber-600 hover:text-amber-700 hover:bg-amber-500/10"
                    >
                      <Ban className="size-3.5" aria-hidden="true" />
                      <span>{t?.cancel || 'Cancel'}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const raw = selectedBooking.raw;
                      setSelectedBooking(null);
                      onDeleteBooking(raw);
                    }}
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    <span>{t?.scheduleDeleteShort || 'Delete'}</span>
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
