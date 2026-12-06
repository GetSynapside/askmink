import * as React from 'react';
import { cn } from '@/lib/utils';

type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_STYLES: Record<SpinnerSize, React.CSSProperties> = {
  xs: { ['--size' as string]: '13px', ['--thickness' as string]: '1.75px' },
  sm: { ['--size' as string]: '16px', ['--thickness' as string]: '2px' },
  md: { ['--size' as string]: '22px', ['--thickness' as string]: '2.25px' },
  lg: { ['--size' as string]: '32px', ['--thickness' as string]: '2.75px' },
};

export function Spinner({
  size = 'sm',
  label,
  className,
  decorative = false,
}: {
  size?: SpinnerSize;
  label?: string;
  className?: string;
  decorative?: boolean;
}) {
  return (
    <progress
      aria-label={decorative ? undefined : label || 'Loading'}
      aria-hidden={decorative ? true : undefined}
      className={cn('loading-spinner', className)}
      style={SIZE_STYLES[size]}
    />
  );
}
