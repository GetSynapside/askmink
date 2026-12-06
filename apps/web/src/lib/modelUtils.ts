import type { ModelDetails, ModelPricing, ReasoningEffort } from '@askmink/shared';

function formatUsdAmount(value: number): string {
  if (value === 0) return '$0';
  if (value < 0.01) return `$${Number(value.toFixed(4))}`;
  if (value < 1) return `$${Number(value.toFixed(3))}`;
  return `$${Number(value.toFixed(2))}`;
}

export function formatModelPrice(pricing?: ModelPricing | null): string | null {
  if (!pricing) return null;
  const hasInput = typeof pricing.inputPerMillion === 'number';
  const hasOutput = typeof pricing.outputPerMillion === 'number';
  if (!hasInput && !hasOutput) return null;

  if (pricing.inputPerMillion === 0 && (pricing.outputPerMillion === 0 || !hasOutput)) {
    return 'Free';
  }
  if (hasInput && hasOutput) {
    return `${formatUsdAmount(pricing.inputPerMillion!)} / ${formatUsdAmount(pricing.outputPerMillion!)} /1M`;
  }
  if (hasInput) {
    return `${formatUsdAmount(pricing.inputPerMillion!)} in /1M`;
  }
  return `${formatUsdAmount(pricing.outputPerMillion!)} out /1M`;
}

export function formatTokenCount(tokens?: number | null): string | null {
  if (typeof tokens !== 'number' || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : Number(m.toFixed(1))}M`;
  }
  if (tokens >= 1_000) {
    const k = Math.round(tokens / 1_000);
    return `${k}K`;
  }
  return String(tokens);
}

export function getReasoningEffortOptions(details?: ModelDetails | null): ReasoningEffort[] {
  if (!details?.reasoning?.supported) return [];
  if (Array.isArray(details.reasoning.levels) && details.reasoning.levels.length > 0) {
    return details.reasoning.levels;
  }
  return ['low', 'medium', 'high'];
}
