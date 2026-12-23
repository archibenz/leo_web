'use client';

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { useLoadingController } from '@/components/loading/PageLoadingProvider';
import type { LoadingPhase } from '@/components/loading/page-loading-controller';
import { useLiquidLens } from '@/lib/use-liquid-lens';
import { cn } from '@/lib/utils';

const IDLE_LOADING_SNAPSHOT: { id: number; phase: LoadingPhase } = { id: 0, phase: 'idle' };
const noopSubscribe = () => () => {};
const getIdleSnapshot = () => IDLE_LOADING_SNAPSHOT;
const OPTIMISTIC_FALLBACK_MS = 1200;

export interface LiquidGlassNavProps {
  ariaLabel: string;
  activeKey: string;
  keys: ReadonlyArray<string>;
  navId?: string;
  enabled?: boolean;
  inert?: boolean;
  className?: string;
  thumbClassName?: string;
  children: ReactNode;
}

export function LiquidGlassNav({
  ariaLabel,
  activeKey,
  keys,
  navId,
  enabled = true,
  inert,
  className,
  thumbClassName,
  children,
}: LiquidGlassNavProps) {
  const controller = useLoadingController();
  const loadingSnapshot = useSyncExternalStore(
    controller ? controller.subscribe : noopSubscribe,
    controller ? controller.getSnapshot : getIdleSnapshot,
    getIdleSnapshot,
  );
  const isRoutePending = loadingSnapshot.phase === 'loading';
  const [optimisticKey, setOptimisticKey] = useState<string | null>(null);
  const prevActiveKeyRef = useRef(activeKey);
  const sawPendingRef = useRef(false);

  useEffect(() => {
    const activeChanged = prevActiveKeyRef.current !== activeKey;
    prevActiveKeyRef.current = activeKey;

    if (optimisticKey === null) {
      sawPendingRef.current = false;
      return;
    }

    if (activeChanged) {
      sawPendingRef.current = false;
      setOptimisticKey(null);
      return;
    }

    if (isRoutePending) {
      sawPendingRef.current = true;
      return;
    }

    if (sawPendingRef.current) {
      sawPendingRef.current = false;
      setOptimisticKey(null);
      return;
    }

    const timer = window.setTimeout(() => {
      setOptimisticKey(null);
    }, OPTIMISTIC_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [activeKey, optimisticKey, isRoutePending]);

  const effectiveKey = optimisticKey ?? activeKey;

  const { trackRef, thumbRef, isDragging, isLensReady, trackHandlers } = useLiquidLens({
    navId: navId ?? ariaLabel,
    value: effectiveKey,
    values: keys,
    enabled,
    itemSelector: '[data-glass-key]',
    onDropNavigate: (key, el) => {
      setOptimisticKey(key);
      el.click();
    },
  });

  const handleClickCapture = (e: ReactMouseEvent<HTMLElement>) => {
    trackHandlers.onClickCapture(e);
    if (e.defaultPrevented) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    const itemEl = target?.closest<HTMLElement>('[data-glass-key]');
    if (!itemEl || !e.currentTarget.contains(itemEl)) return;
    if (
      itemEl.hasAttribute('disabled') ||
      itemEl.getAttribute('aria-disabled') === 'true' ||
      (itemEl as HTMLButtonElement).disabled === true
    ) {
      return;
    }
    const clickedKey = itemEl.dataset.glassKey;
    if (clickedKey && clickedKey !== effectiveKey) {
      setOptimisticKey(clickedKey);
    }
  };

  return (
    <nav
      ref={trackRef}
      aria-label={ariaLabel}
      inert={inert}
      onPointerDown={trackHandlers.onPointerDown}
      onClickCapture={handleClickCapture}
      className={cn('analytics-glass-track', isDragging && 'cursor-grabbing', className)}
    >
      {children}
      <span
        ref={thumbRef}
        aria-hidden="true"
        data-lens-ready={isLensReady ? 'true' : undefined}
        className={cn(
          'analytics-glass-thumb pointer-events-none absolute left-0 top-0 z-20 overflow-hidden rounded-full',
          !isLensReady && 'invisible',
          thumbClassName,
        )}
      >
        <span data-glass-rim="true" className="analytics-glass-rim" />
      </span>
    </nav>
  );
}
