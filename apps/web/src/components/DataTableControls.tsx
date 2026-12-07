import type { SupportedLanguage } from '@askmink/shared';
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, RotateCcw, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';

export type SortDir = 'asc' | 'desc';

export const VIEW_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

/**
 * Formats an ISO timestamp for display and semantic `<time>` attributes.
 */
export function formatTimestamp(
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

/**
 * Semantic sortable column header (`<th scope="col">` with nested `<button>` and `aria-sort`).
 */
export function SortableTableHead({
  label,
  active,
  direction,
  onSort,
  sortDescription = 'Sortable',
  className,
}: {
  label: string;
  active: boolean;
  direction: SortDir;
  onSort: () => void;
  sortDescription?: string;
  className?: string;
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn(
        'text-muted-foreground h-9 p-0 text-left align-middle font-medium whitespace-nowrap',
        className
      )}
    >
      <button
        type="button"
        aria-description={sortDescription}
        onClick={onSort}
        className="w-full min-h-9 px-3 flex items-center gap-1.5 text-left hover:text-foreground transition cursor-pointer"
      >
        <span>{label}</span>
        {!active ? (
          <ArrowUpDown className="size-3 opacity-40 shrink-0" aria-hidden="true" />
        ) : direction === 'asc' ? (
          <ArrowUp className="size-3 text-foreground shrink-0" aria-hidden="true" />
        ) : (
          <ArrowDown className="size-3 text-foreground shrink-0" aria-hidden="true" />
        )}
      </button>
    </th>
  );
}

/**
 * Keyboard-accessible horizontal scroll wrapper for responsive data tables.
 */
export function TableScrollRegion({
  labelledBy,
  children,
}: {
  labelledBy: string;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      tabIndex={0}
      aria-labelledby={labelledBy}
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]"
    >
      {children}
    </div>
  );
}

/**
 * Search, filter, and sort toolbar rendered inside a `<search>` landmark.
 */
export function TableSearchToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  className,
  children,
}: {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <search className={cn('px-5 py-3 border-b border-border bg-muted/20', className)}>
      <div className="flex flex-col md:flex-row md:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search
            className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="pl-8 bg-background"
          />
        </div>
        {children && (
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">{children}</div>
        )}
      </div>
    </search>
  );
}

/**
 * Empty state displayed when active search or filters match zero rows.
 */
export function TableFilteredEmpty({
  title,
  hint,
  clearLabel,
  onClear,
}: {
  title: string;
  hint: string;
  clearLabel: string;
  onClear: () => void;
}) {
  return (
    <div className="px-6 py-10 text-center space-y-3">
      <EmptyState compact icon={Search} title={title} hint={hint} />
      <Button type="button" variant="outline" size="sm" onClick={onClear}>
        <RotateCcw className="size-3.5" aria-hidden="true" />
        <span>{clearLabel}</span>
      </Button>
    </div>
  );
}

/**
 * Dismissible page-level status/error notice banner.
 */
export function NoticeBanner({
  notice,
  onDismiss,
  dismissLabel = 'Dismiss notice',
}: {
  notice: { type: 'info' | 'ok' | 'err'; text: string } | null;
  onDismiss: () => void;
  dismissLabel?: string;
}) {
  if (!notice) return null;
  return (
    <Alert
      variant={notice.type === 'err' ? 'destructive' : notice.type === 'ok' ? 'success' : 'info'}
      className="flex items-center justify-between gap-3"
    >
      <AlertDescription>{notice.text}</AlertDescription>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={dismissLabel}
        className="shrink-0 rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5 transition cursor-pointer"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </Alert>
  );
}
