import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Calendar,
  CalendarClock,
  Check,
  ChevronRight,
  Gauge,
  LifeBuoy,
  Lock,
  MessageSquare,
  Paintbrush,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_SYSTEM_PROMPTS_BY_LANG,
  type SupportedLanguage,
  type WorkspaceQuotaSummary,
} from '@askmink/shared';
import { getAgentTemplates } from '@/lib/workflow';
import { formatQuotaResetInfo, getQuotaTone, PLUS_PRICING_URL } from '@/lib/quota';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { BackgroundSyncIndicator, Skeleton } from '@/components/ui/skeleton';

interface OverviewViewProps {
  agent: any;
  overview: any;
  overviewLoading?: boolean;
  overviewValidating?: boolean;
  appMode?: 'self-hosted' | 'cloud';
  isPlus?: boolean;
  lang: SupportedLanguage;
  t: Record<string, string>;
  onNavigate: (tab: string) => void;
  onOpenEmbed: () => void;
}

const LOCALE_MAP: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

const STARTER_PROMPTS_SET = new Set<string>([
  ...Object.values(DEFAULT_SYSTEM_PROMPTS_BY_LANG).map((p) => p.trim()),
  ...(['en', 'pt', 'es'] as SupportedLanguage[]).flatMap((l) =>
    getAgentTemplates(l).map((tpl) => tpl.systemPrompt.trim())
  ),
]);

function readManualChecklistOverrides(agentId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`askmink_checklist_manual_${agentId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'boolean') result[key] = val;
    }
    return result;
  } catch {
    return {};
  }
}

export function OverviewView({
  agent,
  overview,
  overviewLoading = false,
  overviewValidating = false,
  appMode = 'self-hosted',
  isPlus = false,
  lang,
  t,
  onNavigate,
  onOpenEmbed,
}: OverviewViewProps) {
  const sideLoading = overviewLoading && !overview;
  const sideValidating = overviewValidating;
  const recentConversations: any[] = overview?.recentConversations || [];
  const recentLeads: any[] = overview?.recentLeads || [];
  const aiStatus = overview?.aiStatus || {
    gateway: false,
    keys: 0,
    chatModel: agent.chatModel,
    embeddingModel: agent.embeddingModel,
  };

  const [checklistHidden, setChecklistHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`askmink_checklist_hidden_${agent.id}`) === '1';
    } catch {
      return false;
    }
  });
  const [manualChecklistOverrides, setManualChecklistOverrides] = useState<Record<string, boolean>>(
    () => readManualChecklistOverrides(agent.id)
  );

  useEffect(() => {
    try {
      setChecklistHidden(localStorage.getItem(`askmink_checklist_hidden_${agent.id}`) === '1');
    } catch {
      setChecklistHidden(false);
    }
    setManualChecklistOverrides(readManualChecklistOverrides(agent.id));
  }, [agent.id]);

  const kpis = overview?.kpis ?? { conversations: 0, openTickets: 0, bookings: 0, leads: 0 };
  const knowledge = overview?.knowledge ?? { total: 0, ready: 0, chunks: 0 };
  const usage = overview?.usage ?? {
    turns: 0,
    tokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    toolCalls: 0,
  };
  const ratings = overview?.ratings ?? {
    count: 0,
    average: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
  const ratingCount = Number(ratings.count ?? 0);
  const ratingAverage = Number(ratings.average ?? 0);
  const recentTickets: any[] = overview?.recentTickets ?? [];
  const upcomingBookings: any[] = overview?.upcomingBookings ?? [];

  const locale = LOCALE_MAP[lang] || 'en-US';
  const quota = overview?.quota as WorkspaceQuotaSummary | undefined;
  const isFreeCloud = (quota?.mode ?? appMode) === 'cloud' && !(quota?.isPlus ?? isPlus);
  const convUsed = quota?.conversations.used ?? 0;
  const convLimit = quota?.conversations.limit ?? (isFreeCloud ? 500 : null);
  const convRemaining =
    quota?.conversations.remaining ??
    (convLimit !== null ? Math.max(0, convLimit - convUsed) : null);
  const convTone = getQuotaTone(convUsed, convLimit);
  const resetInfo = quota?.period.resetsAt
    ? formatQuotaResetInfo(quota.period.resetsAt, locale, t)
    : null;
  const inputTokens = Number(usage.inputTokens ?? 0);
  const outputTokens = Number(usage.outputTokens ?? 0);
  const thinkingTokens = Number(usage.thinkingTokens ?? 0);
  const totalSplitTokens = inputTokens + outputTokens;
  const hasUsage = usage.tokens > 0 || totalSplitTokens > 0 || usage.turns > 0 || usage.toolCalls > 0;
  const inputSharePct =
    totalSplitTokens > 0 ? Math.round((inputTokens / totalSplitTokens) * 100) : 0;
  const outputSharePct = totalSplitTokens > 0 ? 100 - inputSharePct : 0;
  const chatSharePct =
    usage.turns + usage.toolCalls > 0
      ? Math.round((usage.turns / (usage.turns + usage.toolCalls)) * 100)
      : 0;

  let behaviorEdited = false;
  let widgetCustomized = false;
  let embedCopied = false;
  try {
    behaviorEdited = localStorage.getItem(`askmink_check_behavior_${agent.id}`) === '1';
    widgetCustomized = localStorage.getItem(`askmink_check_widget_${agent.id}`) === '1';
    embedCopied = localStorage.getItem(`askmink_check_embed_${agent.id}`) === '1';
  } catch {
    // Ignore storage read errors
  }

  const trimmedPrompt = (agent.systemPrompt || '').trim();
  const behaviorDone =
    behaviorEdited || (trimmedPrompt.length > 0 && !STARTER_PROMPTS_SET.has(trimmedPrompt));

  const activeChatModel = aiStatus.chatModel || agent.chatModel || '';
  const activeEmbeddingModel = aiStatus.embeddingModel || agent.embeddingModel || '';
  const aiReady = aiStatus.gateway || (aiStatus.keys > 0 && Boolean(activeChatModel));

  const rawChecklistItems = [
    {
      id: 'ai',
      label: t.checkItemAi,
      manualToggle: false,
      blocked: false,
      autoDone: aiReady,
      onClick: () => onNavigate('account/byok'),
    },
    {
      id: 'agent',
      label: t.checkItemAgent,
      manualToggle: true,
      blocked: false,
      autoDone: behaviorDone,
      onClick: () => onNavigate('behavior'),
    },
    {
      id: 'knowledge',
      label: t.checkItemKnowledge,
      manualToggle: true,
      blocked: false,
      autoDone: knowledge.total > 0,
      onClick: () => onNavigate('knowledge'),
    },
    {
      id: 'widget',
      label: t.checkItemWidget,
      manualToggle: true,
      blocked: false,
      autoDone: widgetCustomized,
      onClick: () => onNavigate('widget'),
    },
    {
      id: 'test',
      label: t.checkItemTest,
      manualToggle: true,
      blocked: !aiReady,
      autoDone: usage.turns > 0 || kpis.conversations > 0,
      onClick: () => onNavigate('playground'),
    },
    {
      id: 'embed',
      label: t.checkItemEmbed,
      manualToggle: false,
      blocked: !aiReady,
      autoDone: embedCopied,
      onClick: () => onOpenEmbed(),
    },
  ];
  const checklistItems = rawChecklistItems.map((item) => ({
    ...item,
    done: item.manualToggle ? (manualChecklistOverrides[item.id] ?? item.autoDone) : item.autoDone,
  }));
  const checklistDoneCount = checklistItems.filter((i) => i.done).length;
  const checklistProgressPct = Math.round((checklistDoneCount / checklistItems.length) * 100);

  function toggleManualChecklistItem(itemId: string, currentDone: boolean) {
    setManualChecklistOverrides((prev) => {
      const next = { ...prev, [itemId]: !currentDone };
      try {
        localStorage.setItem(`askmink_checklist_manual_${agent.id}`, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  function toggleChecklistHidden(next: boolean) {
    setChecklistHidden(next);
    try {
      if (next) localStorage.setItem(`askmink_checklist_hidden_${agent.id}`, '1');
      else localStorage.removeItem(`askmink_checklist_hidden_${agent.id}`);
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <div className="page-enter flex flex-col xl:flex-row flex-1 min-h-0 overflow-y-auto xl:overflow-hidden">
      {/* Center Dashboard Column */}
      <div className="flex-1 xl:overflow-y-auto sidebar-scroll">
        <div className="max-w-6xl mx-auto p-5 lg:p-6 space-y-6">
          {/* Clean Agent Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-xl font-semibold text-foreground tracking-tight truncate">
                  {agent.name}
                </h1>
                <Badge variant="success" className="gap-1.5">
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  {t.online}
                </Badge>
                <BackgroundSyncIndicator
                  active={(overviewValidating || sideValidating) && !overviewLoading && !sideLoading}
                  label={t.syncing}
                />
              </div>
              <p className="text-xs text-muted-foreground mt-1">{t.overviewSubtitle}</p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {checklistHidden && checklistDoneCount < checklistItems.length && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => toggleChecklistHidden(false)}
                >
                  {t.checklistShow} ({checklistDoneCount}/{checklistItems.length})
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => onNavigate('widget')}>
                <Paintbrush className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{t.customizeWidget}</span>
              </Button>
              <Button type="button" onClick={() => onNavigate('playground')}>
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>{t.openPlayground}</span>
              </Button>
            </div>
          </div>

          <div
            className={cn(
              !checklistHidden &&
                'grid grid-cols-1 lg:grid-cols-[minmax(270px,3fr)_minmax(0,7fr)] gap-5 items-start'
            )}
          >
            {/* Left 30% Column: Essential Launch Checklist */}
            {!checklistHidden && (
              <Card className="p-4 space-y-3 lg:sticky lg:top-6">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-sm font-semibold text-foreground truncate">
                        {t.checklistTitle}
                      </h2>
                      <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">
                        {checklistDoneCount}/{checklistItems.length}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => toggleChecklistHidden(true)}
                      aria-label={t.checklistDismiss}
                      title={t.checklistDismiss}
                      className="text-muted-foreground hover:text-foreground -mr-1.5"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>

                  <Progress
                    value={checklistProgressPct}
                    className="h-1.5"
                    aria-label={t.checklistTitle}
                  />

                  {checklistDoneCount === checklistItems.length && (
                    <p className="text-xs font-medium text-emerald-700">{t.checklistAllDone}</p>
                  )}
                </div>

                <ol className="divide-y divide-border/60">
                  {checklistItems.map((item) => {
                    const canManualToggle = item.manualToggle && !item.blocked;
                    const checkCircleClass = cn(
                      'size-5 rounded-full flex items-center justify-center shrink-0 transition-colors',
                      item.done
                        ? 'bg-emerald-500 text-white'
                        : 'bg-muted text-muted-foreground border border-border/80'
                    );

                    return (
                      <li key={item.id} className="flex items-center gap-1.5 py-1">
                        {canManualToggle ? (
                          <button
                            type="button"
                            aria-pressed={item.done}
                            aria-label={item.label}
                            onClick={() => toggleManualChecklistItem(item.id, item.done)}
                            className={cn(
                              checkCircleClass,
                              'cursor-pointer hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                            )}
                          >
                            <Check className="size-3" aria-hidden="true" />
                          </button>
                        ) : (
                          <span
                            className={cn(checkCircleClass, item.blocked && 'opacity-55')}
                            aria-hidden="true"
                          >
                            <Check className="size-3" />
                          </span>
                        )}

                        <button
                          type="button"
                          aria-disabled={item.blocked || undefined}
                          title={item.blocked ? t.checkItemBlockedByAi : undefined}
                          onClick={() => {
                            if (!item.blocked) item.onClick();
                          }}
                          className={cn(
                            'flex-1 min-w-0 py-1.5 px-1.5 -mr-1.5 rounded-md flex items-center justify-between gap-2 text-left transition-colors',
                            item.blocked
                              ? 'opacity-55 cursor-not-allowed'
                              : 'hover:bg-muted/50 cursor-pointer'
                          )}
                        >
                          <span
                            className={cn(
                              'text-[13px] leading-snug truncate',
                              item.done
                                ? 'text-muted-foreground line-through'
                                : item.blocked
                                  ? 'text-muted-foreground font-medium'
                                  : 'text-foreground font-medium'
                            )}
                          >
                            {item.label}
                          </span>

                          {!item.done &&
                            (item.blocked ? (
                              <Lock
                                className="size-3.5 text-muted-foreground shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="size-3.5 text-muted-foreground shrink-0"
                                aria-hidden="true"
                              />
                            ))}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </Card>
            )}

            {/* Right 70% Column (or Full Width when checklist hidden) */}
            <div className="min-w-0 space-y-6">
              {/* 4-Column Operational KPI Grid */}
              <section
                aria-label="KPIs"
                className={cn(
                  'grid grid-cols-1 sm:grid-cols-2 gap-3.5',
                  checklistHidden ? 'lg:grid-cols-4' : '2xl:grid-cols-4'
                )}
              >
            {[
              {
                id: 'inbox',
                label: t.conversations,
                value: kpis.conversations,
                sub: `${usage.turns.toLocaleString(locale)} ${t.turnsMetered}`,
                icon: MessageSquare,
                iconClass: 'bg-blue-50 text-blue-600',
              },
              {
                id: 'tickets',
                label: t.openTickets,
                value: kpis.openTickets,
                sub: t.linkedToInbox,
                icon: LifeBuoy,
                iconClass: 'bg-red-50 text-red-600',
              },
              {
                id: 'schedule',
                label: t.bookings,
                value: kpis.bookings,
                sub: t.confirmedMeetings,
                icon: Calendar,
                iconClass: 'bg-emerald-50 text-emerald-600',
              },
              {
                id: 'leads',
                label: t.leads,
                value: kpis.leads,
                sub: t.capturedInChat,
                icon: Users,
                iconClass: 'bg-violet-50 text-violet-600',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.label}
                  type="button"
                  onClick={() => onNavigate(card.id)}
                  className="group bg-card border border-border hover:border-foreground/25 rounded-xl p-4 text-left transition flex flex-col justify-between shadow-2xs cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                    <span
                      className={cn('size-7 rounded-lg flex items-center justify-center', card.iconClass)}
                      aria-hidden="true"
                    >
                      <Icon className="size-3.5" />
                    </span>
                  </div>
                  <div className="mt-3 text-2xl font-semibold text-foreground tabular-nums">
                    {overviewLoading && !overview ? (
                      <Skeleton className="h-7 w-12" />
                    ) : (
                      Number(card.value).toLocaleString(locale)
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="min-w-0 flex-1 whitespace-normal leading-snug">{card.sub}</span>
                    <ArrowUpRight
                      className="size-3.5 opacity-0 group-hover:opacity-100 transition shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </section>

          {/* Cloud Free Monthly Conversation Quota */}
          {isFreeCloud && (
            <Card className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <Gauge className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-semibold text-foreground">
                        {t.quotaMonthlyConversationsWorkspace || 'Workspace monthly conversations'}
                      </h2>
                      <Badge variant="secondary">{t.planFreeBadge || 'Free plan'}</Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t.quotaExcludesPlayground || 'Per workspace · Playground tests do not count'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {overviewLoading && !overview ? (
                    <Skeleton className="h-6 w-20" />
                  ) : (
                    <div className="flex items-baseline gap-1.5 mr-1">
                      <span className="text-lg font-semibold text-foreground tabular-nums">
                        {convUsed.toLocaleString(locale)}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        / {(convLimit ?? 500).toLocaleString(locale)}
                      </span>
                      <Badge
                        variant={
                          convTone.status === 'full'
                            ? 'destructive'
                            : convTone.status === 'warn'
                              ? 'warning'
                              : 'secondary'
                        }
                        className="ml-1 tabular-nums"
                      >
                        {convTone.pct}%
                      </Badge>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onNavigate('account/quota')}
                  >
                    <span>{t.quotaViewDetails || 'View quota'}</span>
                  </Button>
                  <Button asChild size="xs">
                    <a href={PLUS_PRICING_URL} target="_blank" rel="noopener noreferrer">
                      <Sparkles className="size-3" aria-hidden="true" />
                      <span>{t.quotaUpgradePlusBtn || 'Upgrade to Plus'}</span>
                    </a>
                  </Button>
                </div>
              </div>

              {overviewLoading && !overview ? (
                <Skeleton className="h-2 w-full rounded-full" />
              ) : (
                <>
                  <Progress
                    value={convTone.pct}
                    className={convTone.trackClass}
                    indicatorClassName={convTone.indicatorClass}
                    aria-label={
                      t.quotaMonthlyConversationsWorkspace || 'Workspace monthly conversations'
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="tabular-nums">
                      {(convRemaining ?? 0).toLocaleString(locale)}{' '}
                      {t.quotaRemaining || 'remaining this month'}
                    </span>
                    {resetInfo && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="size-3 shrink-0" aria-hidden="true" />
                        <span>
                          {t.quotaResetsOn || 'Resets on'}{' '}
                          <strong className="font-medium text-foreground">
                            {resetInfo.dateTimeLabel}
                          </strong>
                          {resetInfo.relativeLabel ? ` (${resetInfo.relativeLabel})` : ''}
                        </span>
                      </span>
                    )}
                  </div>

                  {convTone.status === 'full' && (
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

                  {convTone.status === 'warn' && (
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
                </>
              )}
            </Card>
          )}

          {/* Usage & Capacity + Customer Satisfaction */}
          <div
            className={cn(
              'grid grid-cols-1 gap-6',
              checklistHidden ? 'lg:grid-cols-2' : '2xl:grid-cols-2'
            )}
          >
            {/* Usage & Capacity */}
            <Card className="p-5 flex flex-col justify-between space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-foreground">{t.usageCapacity}</h2>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold text-foreground tabular-nums">
                    {Number(usage.tokens).toLocaleString(locale)}
                  </span>
                  <span className="text-xs text-muted-foreground">{t.estimatedTokens}</span>
                </div>
              </div>

              {hasUsage ? (
                <div className="space-y-3">
                  <div
                    className="h-2 w-full rounded-full bg-secondary overflow-hidden flex"
                    role="img"
                    aria-label={
                      totalSplitTokens > 0
                        ? `${t.inputTokensLabel}: ${inputSharePct}%, ${t.outputTokensLabel}: ${outputSharePct}%`
                        : `${t.turnsMetered}: ${chatSharePct}%`
                    }
                  >
                    {totalSplitTokens > 0 ? (
                      <>
                        <div className="h-full bg-blue-600" style={{ width: `${inputSharePct}%` }} />
                        <div className="h-full bg-emerald-500 flex-1" />
                      </>
                    ) : (
                      <>
                        <div className="h-full bg-blue-600" style={{ width: `${chatSharePct}%` }} />
                        <div className="h-full bg-amber-500 flex-1" />
                      </>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-lg bg-muted/60 border border-border">
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="size-2 rounded-full bg-blue-600 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t.inputTokensLabel}</span>
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1">
                        <span className="font-semibold text-foreground tabular-nums">
                          {inputTokens.toLocaleString(locale)}
                        </span>
                        {totalSplitTokens > 0 && (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {inputSharePct}%
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/60 border border-border">
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="size-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t.outputTokensLabel}</span>
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-1">
                        <span className="font-semibold text-foreground tabular-nums">
                          {outputTokens.toLocaleString(locale)}
                          {thinkingTokens > 0 && (
                            <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                              ({thinkingTokens.toLocaleString(locale)}{' '}
                              {t.thinkingTokensSuffix || 'thinking'})
                            </span>
                          )}
                        </span>
                        {totalSplitTokens > 0 && (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {outputSharePct}%
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/60 border border-border">
                      <div className="text-[11px] text-muted-foreground">{t.turnsMetered}</div>
                      <div className="font-semibold text-foreground tabular-nums mt-0.5">
                        {Number(usage.turns).toLocaleString(locale)}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/60 border border-border">
                      <div className="text-[11px] text-muted-foreground">{t.toolCallsLabel}</div>
                      <div className="font-semibold text-foreground tabular-nums mt-0.5">
                        {Number(usage.toolCalls).toLocaleString(locale)}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <Progress value={0} />
                  <p className="text-xs text-muted-foreground leading-relaxed">{t.noUsageYet}</p>
                </div>
              )}
            </Card>

            {/* Customer Satisfaction / Ratings Summary */}
            <Card className="p-5 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-foreground">
                    {t.ratingsSummaryTitle || 'Customer satisfaction'}
                  </h2>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => onNavigate('ratings')}
                    className="text-blue-600 px-0 h-auto"
                  >
                    {t.viewAll}
                  </Button>
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="inline-flex items-center gap-1.5 text-2xl font-semibold text-foreground tabular-nums">
                    <Star className="size-5 fill-amber-400 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>{ratingCount > 0 ? ratingAverage.toFixed(1) : '—'}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">/ 5</span>
                  <span className="text-xs text-muted-foreground tabular-nums ml-auto">
                    {ratingCount.toLocaleString(locale)}{' '}
                    {ratingCount === 1
                      ? t.ratingsCountSingleLabel || 'rating'
                      : t.ratingsCountLabel || 'ratings'}
                  </span>
                </div>
              </div>

              {overviewLoading && !overview ? (
                <div className="space-y-2" aria-busy="true">
                  <Skeleton className="h-2 w-full rounded-full" />
                  <Skeleton className="h-2 w-4/5 rounded-full" />
                  <Skeleton className="h-2 w-3/5 rounded-full" />
                </div>
              ) : ratingCount > 0 ? (
                <div className="space-y-1.5">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = Number(ratings.distribution?.[star] ?? 0);
                    const pct = ratingCount > 0 ? Math.round((count / ratingCount) * 100) : 0;
                    return (
                      <div key={star} className="flex items-center gap-2 text-xs">
                        <span className="w-7 inline-flex items-center gap-0.5 text-muted-foreground tabular-nums shrink-0">
                          <span>{star}</span>
                          <Star className="size-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                        </span>
                        <div className="flex-1 h-2 rounded-full bg-secondary overflow-hidden">
                          <div
                            className="h-full bg-amber-400 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-10 text-right text-[11px] text-muted-foreground tabular-nums shrink-0">
                          {count}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <Progress value={0} />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t.noRatingsYet || 'No conversation ratings recorded yet.'}
                  </p>
                </div>
              )}
            </Card>
          </div>

          {/* Recent Tickets & Escalations */}
          <Card className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">{t.recentActivity}</h2>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => onNavigate('tickets')}
                className="text-blue-600 px-0"
              >
                {t.viewAll}
              </Button>
            </div>
            {overviewLoading && !overview ? (
              <div className="divide-y divide-border" aria-busy="true">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-3.5 w-44" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                    <Skeleton className="h-5 w-16 rounded-full" />
                  </div>
                ))}
              </div>
            ) : recentTickets.length === 0 ? (
              <div className="px-5 py-8 text-center space-y-2">
                <div className="size-9 rounded-xl bg-muted text-muted-foreground mx-auto flex items-center justify-center">
                  <LifeBuoy className="size-4" aria-hidden="true" />
                </div>
                <p className="text-xs font-medium text-foreground">{t.noTicketsYet}</p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">{t.noTicketsHint}</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {recentTickets.map((tk: any) => (
                  <li
                    key={tk.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-muted/40 transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground truncate">
                        {tk.subject}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {tk.visitorEmail}
                      </div>
                    </div>
                    <Badge variant={tk.status === 'open' ? 'destructive' : 'success'}>
                      {tk.status === 'open' ? t.ticketOpen : t.ticketResolved}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
            </div>
          </div>
        </div>
      </div>

      {/* Right Context Panel */}
      <aside className="w-full xl:w-[316px] border-t xl:border-t-0 xl:border-l border-border bg-card flex flex-col xl:overflow-y-auto sidebar-scroll p-4 space-y-5 shrink-0">
        {/* Pastel Mesh Agent Card */}
        <Card className="rounded-2xl overflow-hidden shrink-0">
          <div className="h-16 mesh-banner" />
          <div className="px-4 pb-4 -mt-7">
            <Avatar className="size-14 border-4 border-card shadow-xs">
              <AvatarFallback
                className="text-white text-lg font-bold"
                style={{ backgroundColor: agent.primaryColor || '#18181B' }}
              >
                {String(agent.name || 'A').slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="mt-2 flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-foreground truncate">{agent.name}</h2>
              <BadgeCheck className="size-4 text-blue-600 shrink-0" aria-hidden="true" />
            </div>
            {activeChatModel && (
              <div className="mt-1 text-xs font-mono text-muted-foreground truncate">
                {activeChatModel}
              </div>
            )}
          </div>
        </Card>

        {/* Recent Conversations */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-foreground">{t.recentConversations}</h3>
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => onNavigate('inbox')}
              className="text-blue-600 h-auto p-0 text-[11px]"
            >
              {t.viewAll}
            </Button>
          </div>
          {sideLoading ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1].map((idx) => (
                <div key={idx} className="flex items-center gap-2.5 p-2">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentConversations.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t.noConversationsYet}</p>
          ) : (
            <ul className="space-y-1.5">
              {recentConversations.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate('inbox')}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-muted/60 text-left transition cursor-pointer"
                  >
                    <span
                      className="size-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <MessageSquare className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-foreground truncate">
                        {c.visitorEmail || c.pageUrl || '/'}
                      </div>
                      <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                        <span>
                          {c.messageCount} {t.messagesShort}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent Clients & Leads */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-foreground">{t.recentClients}</h3>
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => onNavigate('leads')}
              className="text-blue-600 h-auto p-0 text-[11px]"
            >
              {t.viewAll}
            </Button>
          </div>
          {sideLoading ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1].map((idx) => (
                <div key={idx} className="flex items-center gap-2.5 p-2">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentLeads.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t.noClientsYet}</p>
          ) : (
            <ul className="space-y-1.5">
              {recentLeads.map((ld) => (
                <li key={ld.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate('leads')}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-muted/60 text-left transition cursor-pointer"
                  >
                    <Avatar className="size-8 rounded-lg">
                      <AvatarFallback className="rounded-lg bg-violet-50 text-violet-600">
                        {String(ld.name || ld.email || '?').slice(0, 1).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-foreground truncate">
                        {ld.name || ld.email}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {ld.interest || ld.email}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Upcoming Bookings */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-foreground">{t.upcoming}</h3>
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => onNavigate('schedule')}
              className="text-blue-600 h-auto p-0 text-[11px]"
            >
              {t.viewAll}
            </Button>
          </div>
          {overviewLoading && !overview ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1].map((idx) => (
                <div key={idx} className="flex items-center gap-2.5 p-2">
                  <Skeleton className="size-8 rounded-lg shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                </div>
              ))}
            </div>
          ) : upcomingBookings.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t.noBookingsYet}</p>
          ) : (
            <ul className="space-y-1.5">
              {upcomingBookings.map((b: any) => (
                <li
                  key={b.id}
                  className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-muted/60 transition"
                >
                  <span
                    className="size-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    <Calendar className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-foreground truncate">
                      {b.visitorName}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {new Date(b.startsAt).toLocaleString(locale)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

      </aside>
    </div>
  );
}
