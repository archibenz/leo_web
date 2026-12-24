import { cn } from '@/lib/utils';

export type ActionLinkTone = 'default' | 'amber' | 'warning';
export type ActionLinkSize = 'xs' | 'sm';

export interface ActionLinkOptions {
  tone?: ActionLinkTone;
  size?: ActionLinkSize;
  withinGroup?: boolean;
  className?: string;
}

export function actionLinkClass(options?: ActionLinkOptions): string {
  const tone = options?.tone ?? 'default';
  const size = options?.size ?? 'sm';
  const withinGroup = options?.withinGroup ?? false;
  const isAttention = tone === 'amber' || tone === 'warning';

  return cn(
    'analytics-control inline-flex w-fit max-w-full shrink-0 items-center justify-center gap-1.5 whitespace-normal rounded-lg border text-center font-medium leading-tight no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    size === 'xs' ? 'min-h-8 px-2.5 py-1 text-xs' : 'min-h-9 px-3 py-1.5 text-xs',
    isAttention
      ? withinGroup
        ? 'border-destructive/45 bg-destructive/10 text-foreground shadow-none group-hover:border-destructive/70 group-hover:bg-destructive/15'
        : 'border-destructive/45 bg-destructive/10 text-foreground shadow-none hover:border-destructive/70 hover:bg-destructive/15'
      : withinGroup
        ? 'analytics-depth-btn analytics-depth-btn-surface analytics-depth-btn-grouped border-foreground/15 text-foreground group-hover:border-foreground/30 group-hover:text-ui-accent-foreground'
        : 'analytics-depth-btn analytics-depth-btn-surface border-foreground/15 text-foreground hover:border-foreground/30 hover:text-ui-accent-foreground',
    options?.className,
  );
}

export function clickableKpiCardClass(className?: string): string {
  return cn(
    'group flex min-w-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:w-full [&>*]:transition-colors hover:[&>*]:border-foreground/30',
    className,
  );
}
