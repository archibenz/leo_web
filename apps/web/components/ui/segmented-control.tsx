'use client';

import { type ReactNode, type RefObject, useMemo } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useLiquidLens } from '@/lib/use-liquid-lens';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (next: T) => void;
  ariaLabel: string;
  navId?: string;
  size?: 'sm' | 'xs';
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  navId,
  size = 'sm',
  className,
}: SegmentedControlProps<T>) {
  const values = useMemo(() => options.map((opt) => opt.value), [options]);
  const disabledValues = useMemo(
    () => options.filter((opt) => opt.disabled).map((opt) => opt.value),
    [options],
  );
  const { trackRef, thumbRef, registerItem, isDragging, isLensReady, trackHandlers } =
    useLiquidLens<T>({
      navId,
      value,
      values,
      disabledValues,
      onSelect: (next) => onChange(next),
    });

  return (
    <ToggleGroup
      ref={trackRef as RefObject<HTMLDivElement>}
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      onPointerDown={trackHandlers.onPointerDown}
      onClickCapture={trackHandlers.onClickCapture}
      aria-label={ariaLabel}
      className={cn(
        'analytics-glass-track relative inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full p-1',
        isDragging && 'cursor-grabbing',
        className,
      )}
    >
      <span
        ref={thumbRef}
        aria-hidden="true"
        data-lens-ready={isLensReady ? 'true' : undefined}
        className={cn(
          'analytics-glass-thumb pointer-events-none absolute left-0 top-0 z-20 overflow-hidden rounded-full',
          !isLensReady && 'invisible',
        )}
      >
        <span data-glass-rim="true" className="analytics-glass-rim" />
      </span>
      {options.map((opt) => {
        const isSelected = opt.value === value;
        return (
          <ToggleGroupItem
            key={opt.value}
            ref={registerItem(opt.value)}
            value={opt.value}
            data-glass-key={opt.value}
            disabled={opt.disabled}
            aria-label={opt.ariaLabel}
            className={cn(
              'analytics-control relative h-auto min-w-0 whitespace-nowrap rounded-full bg-transparent font-medium leading-none text-muted-foreground shadow-none transition-colors hover:bg-transparent hover:text-foreground data-[state=on]:bg-transparent data-[state=on]:text-foreground focus-visible:ring-2 motion-reduce:transition-none',
              !isLensReady && isSelected && 'analytics-glass-thumb',
              size === 'xs'
                ? 'min-h-10 sm:min-h-6 px-3 py-0.5 text-[11px]'
                : 'min-h-11 sm:min-h-0 sm:h-[30px] px-3 text-xs',
            )}
          >
            <span className="relative z-10 inline-flex items-center gap-1.5">{opt.label}</span>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
