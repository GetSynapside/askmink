import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Gauge,
  MessageSquare,
  Sparkles,
  Users,
} from 'lucide-react';
import type { SupportedLanguage, WorkspaceQuotaSummary } from '@askmink/shared';
import { apiRequest } from '@/lib/api';
import { useCachedQuery } from '@/lib/query-cache';
import {
  formatQuotaResetInfo,
  getQuotaTone,
  PLUS_PRICING_URL,
  QUOTA_LOCALES,
} from '@/lib/quota';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { BackgroundSyncIndicator, Skeleton } from '@/components/ui/skeleton';

interface QuotaResponse {
  quota: WorkspaceQuotaSummary;
  agentsCount: number;
}

export function QuotaView({
  currentUser,
  appMode,
  isPlus,
  activeAgentId,
  lang = 'en',
  t,
  onNavigate,
}: {
  currentUser: { userId: string; workspaceId?: string; workspaceName?: string; role: string };
  appMode: 'self-hosted' | 'cloud';
  isPlus: boolean;
  activeAgentId?: string;
  lang?: SupportedLanguage;
  t: Record<string, string>;
  onNavigate: (tab: string) => void;
}) {
  const locale = QUOTA_LOCALES[lang] || 'en-US';
  const cacheKey = `account/quota/${currentUser.workspaceId || currentUser.userId}`;
  const {
    data,
    isLoading: loading,
    isValidating,
    error,
  } = useCachedQuery<QuotaResponse>(cacheKey, () => apiRequest<QuotaResponse>('/api/account/quota'));

  const quota = data?.quota ?? null;
  const effectiveIsPlus = quota ? quota.isPlus : isPlus;
  const isCloud = (quota?.mode ?? appMode) === 'cloud';
  const isFreeCloud = isCloud && !effectiveIsPlus;

  const convUsed = quota?.conversations.used ?? 0;
  const convLimit = quota?.conversations.limit ?? (isFreeCloud ? 500 : null);
  const convRemaining = quota?.conversations.remaining ?? (convLimit !== null ? Math.max(0, convLimit - convUsed) : null);
  const convTone = getQuotaTone(convUsed, convLimit);

  const teamMembers = quota?.team.members ?? 0;
  const teamPending = quota?.team.pendingInvitations ?? 0;
  const teamUsedSlots = quota?.team.usedSlots ?? teamMembers + teamPending;
  const teamLimit = quota?.team.limit ?? (isFreeCloud ? 3 : null);
  const teamRemaining = quota?.team.remaining ?? (teamLimit !== null ? Math.max(0, teamLimit - teamUsedSlots) : null);
  const teamTone = getQuotaTone(teamUsedSlots, teamLimit);

  const kbUsed = quota?.knowledgeSources.used ?? 0;
  const kbLimit = quota?.knowledgeSources.limit ?? (isFreeCloud ? 50 : null);
  const kbRemaining = quota?.knowledgeSources.remaining ?? (kbLimit !== null ? Math.max(0, kbLimit - kbUsed) : null);
  const kbTone = getQuotaTone(kbUsed, kbLimit);

  const resetInfo = quota?.period.resetsAt
    ? formatQuotaResetInfo(quota.period.resetsAt, locale, t)
    : { dateLabel: '—', dateTimeLabel: '—', relativeLabel: '' };
  const periodStartLabel = quota?.period.start
    ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }).format(
        new Date(quota.period.start)
      )
    : '—';

  const planBadge = !isCloud ? (
    <Badge variant="success">{t.planSelfHostedBadge || 'Self-hosted'}</Badge>
  ) : effectiveIsPlus ? (
    <Badge variant="default" className="gap-1">
      <Sparkles className="size-3" aria-hidden="true" />
      <span>{t.planPlusBadge || 'Plus plan'}</span>
    </Badge>
  ) : (
    <Badge variant="secondary">{t.planFreeBadge || 'Free plan'}</Badge>
  );

  return (
    <div className="page-enter flex-1 overflow-y-auto sidebar-scroll p-5 lg:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-semibold text-foreground tracking-tight">
                {t.quotaTitle || 'Workspace Quota & Plan'}
              </h1>
              {planBadge}
              <BackgroundSyncIndicator active={isValidating && !loading} label={t.syncing} />
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t.quotaSubtitle ||
                'Monthly usage limits and active plan details for this workspace.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button type="button" variant="outline" onClick={() => onNavigate('account/team')}>
              <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span>{t.quotaTeamManageBtn || 'Manage team'}</span>
            </Button>
            {isFreeCloud && (
              <Button asChild>
                <a href={PLUS_PRICING_URL} target="_blank" rel="noopener noreferrer">
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>{t.quotaUpgradePlusBtn || 'Upgrade to Plus'}</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              </Button>
            )}
          </div>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription className="text-xs">{error.message}</AlertDescription>
          </Alert>
        )}

        {!isCloud && !loading && (
          <Alert variant="success">
            <CheckCircle2 className="size-4" aria-hidden="true" />
            <AlertTitle className="text-xs font-semibold">
              {t.planSelfHostedBadge || 'Self-hosted'} · {t.quotaUnlimited || 'Unlimited'}
            </AlertTitle>
            <AlertDescription className="text-xs">
              {t.quotaSelfHostedDesc ||
                'You are running Askmink Self-hosted. All workspace quotas (conversations, team users, and knowledge sources) are unlimited.'}
            </AlertDescription>
          </Alert>
        )}

        {isCloud && effectiveIsPlus && !loading && (
          <Alert variant="info">
            <Sparkles className="size-4" aria-hidden="true" />
            <AlertTitle className="text-xs font-semibold">
              {t.planPlusBadge || 'Plus plan'} · {t.quotaUnlimited || 'Unlimited'}
            </AlertTitle>
            <AlertDescription className="text-xs">
              {t.quotaPlusActiveDesc ||
                'This workspace has Askmink Plus enabled: unlimited monthly conversations, unlimited team users, unlimited knowledge sources, and branding removal.'}
            </AlertDescription>
          </Alert>
        )}

        {isFreeCloud && !loading && convTone.status === 'full' && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle className="text-xs font-semibold">
              {t.quotaReachedTitle || 'Monthly conversation limit reached (500/500)'}
            </AlertTitle>
            <AlertDescription className="text-xs">
              {t.quotaReachedDesc ||
                'New visitor conversations, tickets, and leads from the widget are paused until the monthly reset or Plus upgrade. Playground remains available.'}
            </AlertDescription>
          </Alert>
        )}

        {isFreeCloud && !loading && convTone.status === 'warn' && (
          <Alert variant="warning">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle className="text-xs font-semibold">
              {t.quotaNearLimitTitle || 'Approaching monthly conversation limit'}
            </AlertTitle>
            <AlertDescription className="text-xs">
              {t.quotaNearLimitDesc ||
                'Your workspace has used most of its 500 monthly Free conversations. Upgrade to Plus for unlimited conversations.'}
            </AlertDescription>
          </Alert>
        )}

        {/* Primary Monthly Conversations Card */}
        <Card className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span
                className="size-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <MessageSquare className="size-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">
                  {t.quotaMonthlyConversationsWorkspace || 'Workspace monthly conversations'}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t.quotaExcludesPlayground || 'Per workspace · Playground tests do not count'}
                </p>
              </div>
            </div>

            {loading ? (
              <Skeleton className="h-7 w-28" />
            ) : convLimit !== null ? (
              <div className="flex items-baseline gap-1.5 sm:text-right shrink-0">
                <span className="text-2xl font-semibold text-foreground tabular-nums">
                  {convUsed.toLocaleString(locale)}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  / {convLimit.toLocaleString(locale)}
                </span>
                <Badge
                  variant={
                    convTone.status === 'full'
                      ? 'destructive'
                      : convTone.status === 'warn'
                        ? 'warning'
                        : 'secondary'
                  }
                  className="ml-1.5 tabular-nums"
                >
                  {convTone.pct}%
                </Badge>
              </div>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xl font-semibold text-foreground tabular-nums">
                  {convUsed.toLocaleString(locale)}
                </span>
                <Badge variant="success">{t.quotaUnlimited || 'Unlimited'}</Badge>
              </div>
            )}
          </div>

          {loading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-2.5 w-full rounded-full" />
              <Skeleton className="h-14 w-full rounded-xl" />
            </div>
          ) : (
            <>
              {convLimit !== null && (
                <div className="space-y-2">
                  <Progress
                    value={convTone.pct}
                    className={cn('h-2.5', convTone.trackClass)}
                    indicatorClassName={convTone.indicatorClass}
                    aria-label={
                      t.quotaMonthlyConversationsWorkspace || 'Workspace monthly conversations'
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {(convRemaining ?? 0).toLocaleString(locale)}{' '}
                      {t.quotaRemaining || 'remaining this month'}
                    </span>
                    <span className="tabular-nums">
                      {convUsed.toLocaleString(locale)} {t.quotaUsedOf || 'used of'}{' '}
                      {convLimit.toLocaleString(locale)}
                    </span>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <CalendarClock
                    className="size-4 text-muted-foreground shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 text-xs space-y-0.5">
                    <div className="font-medium text-foreground">
                      {t.quotaResetsOn || 'Resets on'}{' '}
                      <span className="font-semibold">{resetInfo.dateTimeLabel}</span>
                      {resetInfo.relativeLabel && (
                        <span className="text-muted-foreground font-normal">
                          {' '}
                          ({resetInfo.relativeLabel})
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {t.quotaResetsMonthlyRule ||
                        'Resets automatically on the 1st of every month at 00:00 UTC.'}
                    </p>
                  </div>
                </div>

                <div className="text-[11px] text-muted-foreground sm:text-right shrink-0">
                  <div>{t.quotaCycleLabel || 'Current monthly cycle'}</div>
                  <div className="font-medium text-foreground tabular-nums">
                    {periodStartLabel} – {resetInfo.dateLabel}
                  </div>
                </div>
              </div>
            </>
          )}
        </Card>

        {/* Secondary Resource Limits Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <Users className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-foreground">
                      {t.quotaTeamTitle || 'Team users'}
                    </h2>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {(t.quotaTeamBreakdown || '{members} active · {pending} pending invites')
                        .replace('{members}', String(teamMembers))
                        .replace('{pending}', String(teamPending))}
                    </p>
                  </div>
                </div>

                {loading ? (
                  <Skeleton className="h-6 w-14" />
                ) : teamLimit !== null ? (
                  <span className="text-lg font-semibold text-foreground tabular-nums shrink-0">
                    {teamUsedSlots} / {teamLimit}
                  </span>
                ) : (
                  <Badge variant="success" className="shrink-0">
                    {teamUsedSlots} · {t.quotaUnlimited || 'Unlimited'}
                  </Badge>
                )}
              </div>

              {!loading && teamLimit !== null && (
                <div className="space-y-1.5">
                  <Progress
                    value={teamTone.pct}
                    className={teamTone.trackClass}
                    indicatorClassName={teamTone.indicatorClass}
                    aria-label={t.quotaTeamTitle || 'Team users'}
                  />
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {(t.quotaTeamSeatsLeft || '{remaining} seats available').replace(
                      '{remaining}',
                      String(teamRemaining ?? 0)
                    )}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onNavigate('account/team')}
              >
                <Users className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{t.quotaTeamManageBtn || 'Manage team'}</span>
              </Button>
            </div>
          </Card>

          <Card className="p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <BookOpen className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-foreground">
                      {t.quotaKnowledgeTitle || 'Knowledge base sources'}
                    </h2>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t.quotaKnowledgeDesc ||
                        'Total indexed files, URLs, and Q&A across all workspace agents.'}
                    </p>
                  </div>
                </div>

                {loading ? (
                  <Skeleton className="h-6 w-14" />
                ) : kbLimit !== null ? (
                  <span className="text-lg font-semibold text-foreground tabular-nums shrink-0">
                    {kbUsed} / {kbLimit}
                  </span>
                ) : (
                  <Badge variant="success" className="shrink-0">
                    {kbUsed} · {t.quotaUnlimited || 'Unlimited'}
                  </Badge>
                )}
              </div>

              {!loading && kbLimit !== null && (
                <div className="space-y-1.5">
                  <Progress
                    value={kbTone.pct}
                    className={kbTone.trackClass}
                    indicatorClassName={kbTone.indicatorClass}
                    aria-label={t.quotaKnowledgeTitle || 'Knowledge base sources'}
                  />
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                    <span>
                      {(kbRemaining ?? 0).toLocaleString(locale)}{' '}
                      {t.teamSeatsLabel ? `${kbTone.pct}%` : `${kbTone.pct}%`}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {activeAgentId && (
              <div className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onNavigate('knowledge')}
                >
                  <BookOpen className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{t.quotaKnowledgeOpenBtn || 'Open knowledge base'}</span>
                </Button>
              </div>
            )}
          </Card>
        </div>

        {/* Free vs Plus Comparison Card */}
        {isFreeCloud && (
          <Card className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Gauge className="size-4 text-muted-foreground" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-foreground">
                  {t.quotaFreeLimitsTitle || 'Free plan limits (Cloud)'}
                </h2>
              </div>
              <Button asChild size="sm">
                <a href={PLUS_PRICING_URL} target="_blank" rel="noopener noreferrer">
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>{t.quotaUpgradePlusBtn || 'Upgrade to Plus'}</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-1.5">
                <div className="font-semibold text-foreground">
                  {t.quotaCompareFreeTitle || 'Free (US$ 0/mo)'}
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {t.quotaCompareFreeItems ||
                    'Up to 500 conversations/month · Up to 3 team users · Up to 50 knowledge files · Powered by Askmink badge'}
                </p>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-1.5">
                <div className="font-semibold text-blue-900">
                  {t.quotaComparePlusTitle || 'Plus (US$ 9/mo)'}
                </div>
                <p className="text-blue-900/90 leading-relaxed">
                  {t.quotaComparePlusItems ||
                    'Unlimited conversations · Unlimited team users · Unlimited knowledge base · Remove Askmink branding'}
                </p>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
