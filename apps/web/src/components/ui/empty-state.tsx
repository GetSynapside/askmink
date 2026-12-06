import * as React from 'react';
import { cn } from '@/lib/utils';

export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  compact = false,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'text-center space-y-2.5',
        compact ? 'px-5 py-7' : 'px-6 py-11',
        className
      )}
    >
      <div
        className="size-10 rounded-xl bg-muted border border-border/70 text-muted-foreground mx-auto flex items-center justify-center shadow-2xs"
        aria-hidden="true"
      >
        <Icon className="size-4" />
      </div>
      <div className="space-y-1">
        <p className="text-xs font-semibold text-foreground">{title}</p>
        {hint && (
          <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">{hint}</p>
        )}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
