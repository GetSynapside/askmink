import type { SupportedLanguage } from '@askmink/shared';

export const QUOTA_LOCALES: Record<SupportedLanguage, string> = {
  en: 'en-US',
  pt: 'pt-BR',
  es: 'es-ES',
};

export interface QuotaTone {
  pct: number;
  status: 'ok' | 'warn' | 'full' | 'unlimited';
  indicatorClass: string;
  trackClass: string;
}

export function getQuotaTone(used: number, limit: number | null): QuotaTone {
  if (limit === null || limit <= 0) {
    return {
      pct: 0,
      status: 'unlimited',
      indicatorClass: 'bg-emerald-600',
      trackClass: 'bg-emerald-100',
    };
  }
  const pct = Math.min(100, Math.round((used / limit) * 100));
  if (used >= limit) {
    return {
      pct: 100,
      status: 'full',
      indicatorClass: 'bg-red-600',
      trackClass: 'bg-red-100',
    };
  }
  if (pct >= 80) {
    return {
      pct,
      status: 'warn',
      indicatorClass: 'bg-amber-500',
      trackClass: 'bg-amber-100',
    };
  }
  return {
    pct,
    status: 'ok',
    indicatorClass: 'bg-blue-600',
    trackClass: 'bg-blue-100',
  };
}

export function formatQuotaResetInfo(
  resetsAtIso: string,
  locale: string,
  t: Record<string, string>
): { dateLabel: string; dateTimeLabel: string; relativeLabel: string } {
  const resetsAt = new Date(resetsAtIso);
  if (Number.isNaN(resetsAt.getTime())) {
    return { dateLabel: '—', dateTimeLabel: '—', relativeLabel: '' };
  }

  const dateLabel = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(resetsAt);

  const dateTimeLabel = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(resetsAt);

  const diffMs = Math.max(0, resetsAt.getTime() - Date.now());
  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  let relativeLabel = '';
  if (daysLeft <= 0) {
    relativeLabel = t.quotaResetToday || 'today';
  } else if (daysLeft === 1) {
    relativeLabel = t.quotaResetTomorrow || 'tomorrow';
  } else {
    relativeLabel = (t.quotaResetInDays || 'in {days} days').replace('{days}', String(daysLeft));
  }

  return { dateLabel, dateTimeLabel, relativeLabel };
}

export const PLUS_PRICING_URL = 'https://askmink.synapside.com/precos';
