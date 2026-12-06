import { useEffect, useState } from 'react';
import type { WorkspaceQuotaSummary } from '@askmink/shared';
import { AlertTriangle, ArrowUpRight, Sparkles, X } from 'lucide-react';
import { PLUS_PRICING_URL } from '@/lib/quota';
import { cn } from '@/lib/utils';

interface QuotaTopBannerProps {
  quota: WorkspaceQuotaSummary | null;
  appMode: 'self-hosted' | 'cloud';
  isPlus: boolean;
  workspaceId?: string | null;
  t: Record<string, string>;
  onOpenQuota: () => void;
}

const QUOTA_ALERT_THRESHOLD = 0.9;

function getDismissStorageKey(workspaceId?: string | null): string {
  return `askmink_quota_alert_dismissed_${workspaceId || 'default'}`;
}

function readSessionDismissed(storageKey: string): boolean {
  try {
    return sessionStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

/**
 * Global top alert bar shown once per browser session when a Free Cloud workspace
 * reaches 90% or more of its monthly message quota.
 */
export function QuotaTopBanner({
  quota,
  appMode,
  isPlus,
  workspaceId,
  t,
  onOpenQuota,
}: QuotaTopBannerProps) {
  const storageKey = getDismissStorageKey(workspaceId);
  const [dismissed, setDismissed] = useState<boolean>(() => readSessionDismissed(storageKey));

  useEffect(() => {
    setDismissed(readSessionDismissed(storageKey));
  }, [storageKey]);

  const isFreeCloud = (quota?.mode ?? appMode) === 'cloud' && !(quota?.isPlus ?? isPlus);
  const limit = quota?.conversations.limit ?? null;
  const used = quota?.conversations.used ?? 0;

  if (dismissed || !isFreeCloud || !limit || limit <= 0) {
    return null;
  }

  const ratio = used / limit;
  if (ratio < QUOTA_ALERT_THRESHOLD) {
    return null;
  }

  const pct = Math.min(100, Math.round(ratio * 100));
  const isReached = used >= limit;

  const messageTemplate = isReached
    ? t.quotaBannerReached ||
      'Monthly message quota reached ({used}/{limit}). New widget conversations are paused until reset.'
    : t.quotaBannerNearLimit ||
      "You've used {pct}% of your monthly message quota ({used}/{limit}).";

  const message = messageTemplate
    .replace('{pct}', String(pct))
    .replace('{used}', String(used))
    .replace('{limit}', String(limit));

  const handleDismiss = () => {
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage errors (e.g., private browsing)
    }
    setDismissed(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'w-full shrink-0 border-b px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-30',
        isReached
          ? 'bg-red-600 text-white border-red-700'
          : 'bg-amber-50 text-amber-950 border-amber-300'
      )}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <AlertTriangle
          className={cn('size-4 shrink-0', isReached ? 'text-white' : 'text-amber-700')}
          aria-hidden="true"
        />
        <span className="font-medium leading-snug">{message}</span>
      </div>

      <div className="flex items-center gap-2 shrink-0 ml-auto">
        <button
          type="button"
          onClick={onOpenQuota}
          className={cn(
            'h-7 px-2.5 rounded-md font-medium transition cursor-pointer whitespace-nowrap',
            isReached
              ? 'bg-white/15 text-white hover:bg-white/25'
              : 'bg-white text-amber-950 border border-amber-300 hover:bg-amber-100'
          )}
        >
          {t.quotaViewDetails || 'View quota'}
        </button>

        <a
          href={PLUS_PRICING_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'h-7 px-2.5 rounded-md font-semibold inline-flex items-center gap-1 transition whitespace-nowrap',
            isReached
              ? 'bg-white text-red-700 hover:bg-red-50'
              : 'bg-amber-950 text-white hover:bg-amber-900'
          )}
        >
          <Sparkles className="size-3 shrink-0" aria-hidden="true" />
          <span>{t.quotaUpgradePlusBtn || 'Upgrade to Plus'}</span>
          <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
        </a>

        <button
          type="button"
          onClick={handleDismiss}
          aria-label={t.quotaBannerDismiss || 'Dismiss quota alert'}
          className={cn(
            'size-7 rounded-md inline-flex items-center justify-center transition cursor-pointer',
            isReached
              ? 'text-white/90 hover:text-white hover:bg-white/20'
              : 'text-amber-800 hover:text-amber-950 hover:bg-amber-200/70'
          )}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
