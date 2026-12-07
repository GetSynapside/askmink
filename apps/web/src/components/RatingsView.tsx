import { useMemo, useState } from 'react';
import {
  ExternalLink,
  MessageSquare,
  RotateCcw,
  Search,
  Star,
} from 'lucide-react';
import type { SupportedLanguage } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import { cn } from '@/lib/utils';
import {
  TableFilteredEmpty,
  formatTimestamp,
} from '@/components/DataTableControls';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import {
  BackgroundSyncIndicator,
  Skeleton,
} from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const VIEW_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

interface RatingItem {
  id: string;
  status: string;
  language: string;
  pageUrl: string;
  visitorEmail: string | null;
  messageCount: number;
  rating: number;
  ratingComment: string | null;
  createdAt: string;
  updatedAt: string;
}

interface RatingsSummary {
  count: number;
  average: number;
  distribution: Record<number, number>;
}

interface RatingsResponse {
  items: RatingItem[];
  summary: RatingsSummary;
}

function renderStars(score: number) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${score}/5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(
            'size-3.5',
            n <= score
              ? 'fill-amber-400 text-amber-400'
              : 'fill-transparent text-slate-300'
          )}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

export function RatingsView({
  agent,
  lang = 'en',
  t,
  onOpenConversation,
}: {
  agent: any;
  lang?: SupportedLanguage;
  t: Record<string, string>;
  onOpenConversation?: (conversationId: string) => void;
}) {
  const locale = VIEW_LOCALES[lang] || 'en-US';
  const { data, isLoading, isValidating, error } = useCachedQuery<RatingsResponse>(
    `agents/${agent.id}/ratings`,
    () => apiRequest<RatingsResponse>(`/api/agents/${agent.id}/ratings`)
  );

  const items = data?.items || [];
  const summary: RatingsSummary = data?.summary || {
    count: 0,
    average: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };

  const [query, setQuery] = useState('');
  const [starFilter, setStarFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (starFilter !== 'all' && item.rating !== Number(starFilter)) return false;
      if (!q) return true;
      return (
        (item.visitorEmail || '').toLowerCase().includes(q) ||
        (item.ratingComment || '').toLowerCase().includes(q) ||
        (item.pageUrl || '').toLowerCase().includes(q)
      );
    });
  }, [items, query, starFilter]);

  const countLabel =
    summary.count === 1
      ? t.ratingsCountSingleLabel || 'rating'
      : t.ratingsCountLabel || 'ratings';

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-background">
      {/* Header */}
      <div className="px-6 py-4 border-b border-border bg-card flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold text-foreground">
              {t.ratingsTitle || 'Conversation Ratings'}
            </h1>
            {isValidating && <BackgroundSyncIndicator active label={t.syncing} />}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t.ratingsSubtitle || 'Scores and feedback submitted by visitors at the end of conversations.'}
          </p>
        </div>

        {/* Compact CSAT KPI pill */}
        <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl border border-border bg-muted/40">
          <div className="flex items-center gap-1.5">
            <Star className="size-4 fill-amber-400 text-amber-400" aria-hidden="true" />
            <span className="text-base font-semibold text-foreground tabular-nums">
              {summary.count > 0 ? summary.average.toFixed(1) : '—'}
            </span>
            <span className="text-xs text-muted-foreground">/ 5</span>
          </div>
          <div className="h-4 w-px bg-border" aria-hidden="true" />
          <span className="text-xs text-muted-foreground tabular-nums">
            {summary.count.toLocaleString(locale)} {countLabel}
          </span>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto sidebar-scroll p-6 space-y-5">
        {isLoading && !data ? (
          <Card className="p-5 space-y-3" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-7 w-24" />
              </div>
            ))}
          </Card>
        ) : error && !data ? (
          <Alert variant="destructive">
            <AlertDescription>{error.message || 'Failed to load ratings.'}</AlertDescription>
          </Alert>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Star}
            title={t.noRatingsYet || 'No conversation ratings recorded yet.'}
            hint={
              t.noRatingsHint ||
              'Ratings submitted by visitors at the end of widget conversations will appear here.'
            }
          />
        ) : (
          <>
            {/* Distribution Strip */}
            <Card className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = summary.distribution?.[star] ?? 0;
                  const pct = summary.count > 0 ? Math.round((count / summary.count) * 100) : 0;
                  const active = starFilter === String(star);
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setStarFilter(active ? 'all' : String(star))}
                      className={cn(
                        'p-2.5 rounded-lg border text-left transition cursor-pointer',
                        active
                          ? 'border-amber-400 bg-amber-50/70'
                          : 'border-border bg-muted/30 hover:bg-muted/60'
                      )}
                    >
                      <div className="flex items-center justify-between gap-1 text-xs">
                        <span className="inline-flex items-center gap-1 font-medium text-foreground tabular-nums">
                          <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
                          {star}
                        </span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full bg-amber-400 rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search
                  className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.ratingsSearchPh || 'Search by visitor email, comment, or page...'}
                  className="pl-8 h-8 text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <Select value={starFilter} onValueChange={setStarFilter}>
                  <SelectTrigger className="h-8 w-[150px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t.ratingFilterAll || 'All stars'}</SelectItem>
                    {[5, 4, 3, 2, 1].map((s) => (
                      <SelectItem key={s} value={String(s)}>
                        {s} {s === 1 ? (t.ratingStarUnit || 'star') : (t.ratingStarsUnit || 'stars')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {(query || starFilter !== 'all') && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setQuery('');
                      setStarFilter('all');
                    }}
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    <span>{t.resetFilters || 'Reset'}</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Table */}
            {filtered.length === 0 ? (
              <TableFilteredEmpty
                title={t.noMatchingResults || 'No matching ratings found.'}
                hint={t.tryDifferentFilters || 'Try adjusting your search or star filter.'}
                clearLabel={t.resetFilters || 'Reset'}
                onClear={() => {
                  setQuery('');
                  setStarFilter('all');
                }}
              />
            ) : (
              <Card className="overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.ratingScoreCol || 'Rating'}</TableHead>
                      <TableHead>{t.ratingVisitorCol || 'Visitor'}</TableHead>
                      <TableHead>{t.ratingDateCol || 'Date'}</TableHead>
                      <TableHead className="text-right" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            {renderStars(item.rating)}
                            <Badge variant="outline" className="tabular-nums text-[11px]">
                              {item.rating}/5
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-foreground truncate max-w-[200px]">
                              {item.visitorEmail || t.anonymousVisitor || 'Anonymous visitor'}
                            </div>
                            <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                              <MessageSquare className="size-3 shrink-0" aria-hidden="true" />
                              <span className="tabular-nums">
                                {item.messageCount} {t.messagesShort || 'msgs'}
                              </span>
                              {item.pageUrl && (
                                <span className="truncate max-w-[140px]">· {item.pageUrl}</span>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {(() => {
                            const ts = formatTimestamp(item.updatedAt || item.createdAt, locale);
                            return ts ? (
                              <time dateTime={ts.iso} title={ts.full}>
                                {ts.short}
                              </time>
                            ) : (
                              '—'
                            );
                          })()}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {onOpenConversation && (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => onOpenConversation(item.id)}
                            >
                              <span>{t.openConversation || 'Open conversation'}</span>
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
