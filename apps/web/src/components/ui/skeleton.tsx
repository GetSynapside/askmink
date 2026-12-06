import * as React from 'react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        'rounded-md bg-muted/85 animate-pulse motion-reduce:animate-none',
        className
      )}
      {...props}
    />
  );
}

function BackgroundSyncIndicator({
  active,
  label,
  className,
}: {
  active: boolean;
  label?: string;
  className?: string;
}) {
  if (!active) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground select-none',
        className
      )}
    >
      <Spinner size="xs" decorative />
      <span>{label || 'Updating...'}</span>
    </span>
  );
}

function TableRowsSkeleton({
  rows = 5,
  columns = 5,
  label,
}: {
  rows?: number;
  columns?: number;
  label?: string;
}) {
  return (
    <div className="divide-y divide-border" aria-busy="true">
      {label && <span className="sr-only">{label}</span>}
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div key={rowIdx} className="px-4 py-3.5 flex items-center gap-3">
          <Skeleton className="size-7 rounded-lg shrink-0" />
          <div className="flex-1 min-w-0 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, columns - 1)}, minmax(0, 1fr))` }}>
            {Array.from({ length: Math.max(1, columns - 1) }).map((__, colIdx) => (
              <Skeleton
                key={colIdx}
                className={cn('h-3.5', colIdx === 0 ? 'w-3/4' : 'w-1/2')}
              />
            ))}
          </div>
          <Skeleton className="h-6 w-14 rounded-md shrink-0" />
        </div>
      ))}
    </div>
  );
}

function CardListSkeleton({
  count = 3,
  label,
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div className="space-y-3" aria-busy="true">
      {label && <span className="sr-only">{label}</span>}
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} className="p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Skeleton className="h-4 w-44 max-w-full" />
              <Skeleton className="h-4 w-14 rounded-full" />
            </div>
            <Skeleton className="h-7 w-24 rounded-md shrink-0" />
          </div>
          <Skeleton className="h-3 w-5/6" />
          <Skeleton className="h-3 w-1/2" />
        </Card>
      ))}
    </div>
  );
}

function ByokSectionSkeleton({
  label,
  purpose = 'chat',
}: {
  label?: string;
  purpose?: 'chat' | 'embedding';
}) {
  const isChat = purpose === 'chat';
  return (
    <div className="space-y-4" aria-busy="true">
      {label && <span className="sr-only">{label}</span>}

      {/* TabsList variant="line" skeleton */}
      <div className="flex items-center gap-4 border-b border-border pb-2.5">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-24" />
      </div>

      {/* Section description + action */}
      <div className="flex items-center justify-between gap-3 px-0.5">
        <Skeleton className="h-3.5 w-80 max-w-full" />
        <Skeleton className="h-7 w-40 rounded-md shrink-0" />
      </div>

      {/* Active provider card (expanded with table) */}
      <Card className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 flex-1">
            <Skeleton className="size-4 mt-0.5 rounded-sm shrink-0" />
            <div className="space-y-1.5 flex-1">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-12 rounded-full" />
              </div>
              <Skeleton className="h-3 w-36" />
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Skeleton className="h-7 w-28 rounded-md" />
            <Skeleton className="size-7 rounded-md" />
          </div>
        </div>

        <div className="border-t border-border pt-3 space-y-3">
          {/* Search & filter toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-8 flex-1 min-w-[200px] max-w-sm rounded-md" />
            {isChat && <Skeleton className="h-8 w-40 rounded-md" />}
            <Skeleton className="h-8 w-40 rounded-md" />
          </div>

          {/* Table skeleton */}
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="bg-muted/40 border-b border-border px-3 py-2.5 flex items-center gap-4">
              <Skeleton className="h-3 w-24 flex-1" />
              <Skeleton className="h-3 w-24 shrink-0" />
              <Skeleton className="h-3 w-16 shrink-0" />
              {isChat && <Skeleton className="h-3 w-32 shrink-0" />}
              <Skeleton className="h-3 w-16 shrink-0" />
            </div>

            {/* Active expanded row */}
            <div className="px-3 py-3 border-b border-border bg-muted/20 space-y-2.5">
              <div className="flex items-center gap-4">
                <Skeleton className="size-3.5 rounded-sm shrink-0" />
                <Skeleton className="h-3.5 w-48 flex-1" />
                <Skeleton className="h-3.5 w-28 shrink-0" />
                <Skeleton className="h-3.5 w-14 shrink-0" />
                {isChat && <Skeleton className="h-7 w-40 rounded-md shrink-0" />}
                <div className="w-16 shrink-0" />
              </div>
              <div className="pl-6 space-y-1.5">
                <Skeleton className="h-3 w-3/4" />
                <div className="flex gap-1.5">
                  <Skeleton className="h-4 w-16 rounded-full" />
                  <Skeleton className="h-4 w-20 rounded-full" />
                  <Skeleton className="h-4 w-14 rounded-full" />
                </div>
              </div>
            </div>

            {/* Collapsed rows */}
            {[0, 1].map((row) => (
              <div
                key={row}
                className="px-3 py-2.5 border-b last:border-b-0 border-border flex items-center gap-4"
              >
                <Skeleton className="size-3.5 rounded-sm shrink-0" />
                <Skeleton className="h-3.5 w-44 flex-1" />
                <Skeleton className="h-3.5 w-28 shrink-0" />
                <Skeleton className="h-3.5 w-14 shrink-0" />
                {isChat && <Skeleton className="h-5 w-28 rounded-full shrink-0" />}
                <Skeleton className="h-7 w-16 rounded-md shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* Secondary collapsed provider card */}
      <Card className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 flex-1">
            <Skeleton className="size-4 mt-0.5 rounded-sm shrink-0" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-32" />
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Skeleton className="h-7 w-28 rounded-md" />
            <Skeleton className="size-7 rounded-md" />
          </div>
        </div>
      </Card>
    </div>
  );
}

export {
  BackgroundSyncIndicator,
  ByokSectionSkeleton,
  CardListSkeleton,
  Skeleton,
  TableRowsSkeleton,
};
