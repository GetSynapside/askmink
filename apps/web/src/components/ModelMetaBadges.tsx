import type { ModelDetails } from '@askmink/shared';
import { Badge } from '@/components/ui/badge';
import {
  formatModelPrice,
  formatTokenCount,
  getReasoningEffortOptions,
} from '@/lib/modelUtils';
import { cn } from '@/lib/utils';

export function ModelMetaBadges({
  details,
  compact = false,
  className,
}: {
  details?: ModelDetails | null;
  compact?: boolean;
  className?: string;
}) {
  if (!details) return null;

  const priceText = formatModelPrice(details.pricing);
  const showFreeTierBadge = Boolean(details.freeTier) && priceText !== 'Free';
  const ctxText = formatTokenCount(details.contextWindow);
  const outText = formatTokenCount(details.maxOutputTokens);
  const reasoningLevels = getReasoningEffortOptions(details);
  const supportsReasoning = Boolean(details.reasoning?.supported);

  const nonTextInputs = (details.inputModalities || []).filter((m) => m !== 'text');
  const capabilities = (details.capabilities || []).filter((c) => c !== 'reasoning');

  if (
    !priceText &&
    !showFreeTierBadge &&
    !ctxText &&
    !outText &&
    !supportsReasoning &&
    nonTextInputs.length === 0 &&
    capabilities.length === 0
  ) {
    return null;
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {showFreeTierBadge && (
        <Badge
          variant="outline"
          className="text-[10px] font-medium px-1.5 py-0 h-4 bg-emerald-50 text-emerald-700 border-emerald-200"
        >
          Free Credit
        </Badge>
      )}
      {priceText && (
        <Badge
          variant="outline"
          className="text-[10px] font-mono px-1.5 py-0 h-4 bg-background/60 text-foreground"
        >
          {priceText}
        </Badge>
      )}
      {ctxText && (
        <Badge
          variant="secondary"
          className="text-[10px] font-mono px-1.5 py-0 h-4 text-muted-foreground"
        >
          {ctxText} ctx
        </Badge>
      )}
      {!compact && outText && (
        <Badge
          variant="secondary"
          className="text-[10px] font-mono px-1.5 py-0 h-4 text-muted-foreground"
        >
          {outText} out
        </Badge>
      )}
      {supportsReasoning && (
        <Badge
          variant="secondary"
          className="text-[10px] px-1.5 py-0 h-4 text-muted-foreground"
        >
          {reasoningLevels.length > 0 && !compact
            ? `reasoning: ${reasoningLevels.join(', ')}`
            : 'reasoning'}
        </Badge>
      )}
      {!compact &&
        nonTextInputs.slice(0, 2).map((mod) => (
          <Badge
            key={mod}
            variant="secondary"
            className="text-[10px] px-1.5 py-0 h-4 text-muted-foreground"
          >
            {mod}
          </Badge>
        ))}
      {!compact &&
        capabilities.slice(0, 3).map((cap) => (
          <Badge
            key={cap}
            variant="secondary"
            className="text-[10px] px-1.5 py-0 h-4 text-muted-foreground"
          >
            {cap}
          </Badge>
        ))}
    </div>
  );
}
