'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  getCrystalGlassAssets,
  resolveDocumentGlassTheme,
  subscribeGlassThemeChange,
} from '@/lib/liquid-glass-optics';

export const LIQUID_LENS_PHYSICS = {
  stiffness: 270,
  damping: 18.0,
  stretchGain: 0.00054,
  maxStretch: 0.26,
  holdScaleX: 1.07,
  holdScaleY: 1.15,
  windupDuration: 0.042,
  windupPullMaxPx: 2.5,
  slingshotLaunchMin: 160,
  slingshotLaunchGain: 1.6,
  slingshotLaunchMax: 360,
  slingshotSquash: 0.09,
  wallRestitution: 0.28,
  wallCushionPx: 0,
  wallImpactSquashGain: 0.00028,
  maxWallSquash: 0.11,
} as const;

export interface LiquidLensRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LiquidLensSpringState {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  sx: number;
  sy: number;
  windup?: number;
  windupDir?: number;
  launchDist?: number;
}

export function applyRubberBand(value: number, min: number, max: number, factor = 0.25): number {
  if (max < min) return min;
  if (value < min) return min + (value - min) * factor;
  if (value > max) return max + (value - max) * factor;
  return value;
}

export function nearestOptionIndex(
  centerX: number,
  centers: readonly number[],
  disabled?: readonly boolean[],
): number {
  let bestIndex = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < centers.length; i += 1) {
    if (disabled?.[i]) continue;
    const dist = Math.abs(centerX - centers[i]);
    if (dist < bestDist) {
      bestDist = dist;
      bestIndex = i;
    }
  }
  return bestIndex;
}

export function stepLiquidLensSpring(
  state: LiquidLensSpringState,
  target: LiquidLensRect,
  dt: number,
  opts?: {
    holding?: boolean;
    dragging?: boolean;
    bounds?: { minX: number; maxRight: number };
    physics?: typeof LIQUID_LENS_PHYSICS;
  },
): { state: LiquidLensSpringState; settled: boolean } {
  const physics = opts?.physics ?? LIQUID_LENS_PHYSICS;
  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  if (clampedDt === 0) {
    return { state: { ...state }, settled: false };
  }

  let { x, y, w, h, vx, vy, vw, vh, sx, sy } = state;
  const prevWindup = state.windup ?? 0;
  const windupDir = state.windupDir ?? 0;
  const launchDist = state.launchDist ?? 0;
  let nextWindup = prevWindup;
  let nextWindupDir = windupDir;
  let nextLaunchDist = launchDist;
  const inWindup = !opts?.dragging && prevWindup > 0;
  let hitWall = false;

  if (inWindup) {
    nextWindup = Math.max(0, prevWindup - clampedDt);
    const actualDt = prevWindup - nextWindup;
    const windupPullCap = Math.min(physics.windupPullMaxPx, Math.max(1.5, w * 0.06));
    const pullTotal = Math.min(windupPullCap, Math.max(1.5, launchDist * 0.04));
    const pullStep =
      physics.windupDuration > 0 ? (actualDt / physics.windupDuration) * pullTotal : pullTotal;
    x -= windupDir * pullStep;
    if (opts?.bounds) {
      const leftLimit = opts.bounds.minX;
      const rightLimit = Math.max(opts.bounds.minX, opts.bounds.maxRight - w);
      x = Math.max(leftLimit, Math.min(rightLimit, x));
    }
    if (nextWindup === 0) {
      const launchSpeed = Math.min(
        physics.slingshotLaunchMax,
        physics.slingshotLaunchMin + launchDist * physics.slingshotLaunchGain,
      );
      vx = windupDir * launchSpeed;
      nextWindupDir = 0;
      nextLaunchDist = 0;
    }
  } else if (!opts?.dragging) {
    const ax = (target.x - x) * physics.stiffness - vx * physics.damping;
    const ay = (target.y - y) * physics.stiffness - vy * physics.damping;
    vx += ax * clampedDt;
    vy += ay * clampedDt;
    x += vx * clampedDt;
    y += vy * clampedDt;
  }

  const aw = (target.w - w) * physics.stiffness - vw * physics.damping;
  const ah = (target.h - h) * physics.stiffness - vh * physics.damping;
  vw += aw * clampedDt;
  vh += ah * clampedDt;
  w = Math.max(0, w + vw * clampedDt);
  h = Math.max(0, h + vh * clampedDt);

  if (opts?.bounds && !opts?.dragging && nextWindup > 0) {
    const leftLimit = opts.bounds.minX;
    const rightLimit = Math.max(opts.bounds.minX, opts.bounds.maxRight - w);
    x = Math.max(leftLimit, Math.min(rightLimit, x));
  }

  if (opts?.bounds && !opts?.dragging && nextWindup <= 0) {
    const leftLimit = opts.bounds.minX - physics.wallCushionPx;
    const rightLimit = Math.max(opts.bounds.minX, opts.bounds.maxRight - w) + physics.wallCushionPx;
    if (x < leftLimit) {
      const impactSpeed = vx < 0 ? Math.abs(vx) : 0;
      x = leftLimit;
      if (vx < 0) {
        vx = impactSpeed * physics.wallRestitution;
        if (impactSpeed > 70) {
          const squash = Math.min(
            physics.maxWallSquash,
            Math.max(0.05, impactSpeed * physics.wallImpactSquashGain),
          );
          sx = 1 - squash;
          sy = 1 + squash * 0.7;
          hitWall = true;
        }
      }
    } else if (x > rightLimit) {
      const impactSpeed = vx > 0 ? Math.abs(vx) : 0;
      x = rightLimit;
      if (vx > 0) {
        vx = -impactSpeed * physics.wallRestitution;
        if (impactSpeed > 70) {
          const squash = Math.min(
            physics.maxWallSquash,
            Math.max(0.05, impactSpeed * physics.wallImpactSquashGain),
          );
          sx = 1 - squash;
          sy = 1 + squash * 0.7;
          hitWall = true;
        }
      }
    }
  }

  if (!hitWall) {
    const scaleLerp = 1 - Math.exp(-clampedDt * 22);
    if (inWindup && nextWindup > 0) {
      const targetSx = 1 - physics.slingshotSquash;
      const targetSy = 1 + physics.slingshotSquash * 0.8;
      sx += (targetSx - sx) * scaleLerp;
      sy += (targetSy - sy) * scaleLerp;
    } else {
      const velocityStretch = Math.min(physics.maxStretch, Math.abs(vx) * physics.stretchGain);
      const holdBaseX = opts?.holding ? physics.holdScaleX : 1;
      const holdBaseY = opts?.holding ? physics.holdScaleY : 1;
      const targetSx = holdBaseX + velocityStretch;
      const targetSy = holdBaseY - velocityStretch * 0.55;
      sx += (targetSx - sx) * scaleLerp;
      sy += (targetSy - sy) * scaleLerp;
    }
  }

  if (opts?.bounds && !opts?.dragging && !opts?.holding) {
    const edgeMargin = Math.max(0, Math.min(x - opts.bounds.minX, opts.bounds.maxRight - (x + w)));
    const maxSafeSx = w > 0 ? 1 + (edgeMargin * 2) / w : 1;
    if (sx > maxSafeSx) {
      sx = maxSafeSx;
    }
  }

  const posEps = 0.08;
  const velEps = 0.6;
  const scaleEps = 0.002;

  const settled =
    !opts?.dragging &&
    !opts?.holding &&
    nextWindup <= 0 &&
    Math.abs(target.x - x) < posEps &&
    Math.abs(target.y - y) < posEps &&
    Math.abs(target.w - w) < posEps &&
    Math.abs(target.h - h) < posEps &&
    Math.abs(vx) < velEps &&
    Math.abs(vy) < velEps &&
    Math.abs(vw) < velEps &&
    Math.abs(vh) < velEps &&
    Math.abs(sx - 1) < scaleEps &&
    Math.abs(sy - 1) < scaleEps;

  if (settled) {
    return {
      state: {
        x: target.x,
        y: target.y,
        w: target.w,
        h: target.h,
        vx: 0,
        vy: 0,
        vw: 0,
        vh: 0,
        sx: 1,
        sy: 1,
        windup: 0,
        windupDir: 0,
        launchDist: 0,
      },
      settled: true,
    };
  }

  return {
    state: {
      x,
      y,
      w,
      h,
      vx,
      vy,
      vw,
      vh,
      sx,
      sy,
      windup: nextWindup,
      windupDir: nextWindupDir,
      launchDist: nextLaunchDist,
    },
    settled: false,
  };
}

export interface UseLiquidLensOptions<T extends string> {
  value: T;
  values: readonly T[];
  disabledValues?: readonly T[];
  onSelect?: (value: T, el: HTMLElement | null) => void;
  onDropNavigate?: (value: T, el: HTMLElement) => void;
  itemSelector?: string;
  inset?: number;
  enabled?: boolean;
  navId?: string;
}

interface LiquidLensHandoffEntry {
  state: LiquidLensSpringState;
  fromKey: string;
  toKey: string;
  ts: number;
}

const LIQUID_LENS_HANDOFF_MAX_ENTRIES = 16;
const LIQUID_LENS_HANDOFF_TTL_MS = 2000;
const liquidLensHandoffs = new Map<string, LiquidLensHandoffEntry>();

export function clearLiquidLensHandoffs(): void {
  liquidLensHandoffs.clear();
}

function saveLiquidLensHandoff(
  navId: string,
  state: LiquidLensSpringState,
  fromKey: string,
  toKey: string,
): void {
  if (liquidLensHandoffs.has(navId)) {
    liquidLensHandoffs.delete(navId);
  }
  while (liquidLensHandoffs.size >= LIQUID_LENS_HANDOFF_MAX_ENTRIES) {
    const oldestKey = liquidLensHandoffs.keys().next().value;
    if (oldestKey === undefined) break;
    liquidLensHandoffs.delete(oldestKey);
  }
  liquidLensHandoffs.set(navId, {
    state: { ...state },
    fromKey,
    toKey,
    ts: Date.now(),
  });
}

function consumeLiquidLensHandoff(
  navId: string,
  toKey: string,
): LiquidLensHandoffEntry | null {
  const entry = liquidLensHandoffs.get(navId);
  if (!entry) return null;
  if (Date.now() - entry.ts >= LIQUID_LENS_HANDOFF_TTL_MS) {
    liquidLensHandoffs.delete(navId);
    return null;
  }
  if (entry.fromKey === toKey) {
    liquidLensHandoffs.delete(navId);
    return null;
  }
  liquidLensHandoffs.delete(navId);
  return entry;
}

const DEFAULT_STATE: LiquidLensSpringState = {
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  vx: 0,
  vy: 0,
  vw: 0,
  vh: 0,
  sx: 1,
  sy: 1,
  windup: 0,
  windupDir: 0,
  launchDist: 0,
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function measureRelativeToOffsetParent(
  el: HTMLElement,
  stopAt: Element | null,
  inset: number,
): LiquidLensRect {
  let x = 0;
  let y = 0;
  let curr: HTMLElement | null = el;
  while (curr && curr !== stopAt) {
    x += curr.offsetLeft;
    y += curr.offsetTop;
    const parent: Element | null = curr.offsetParent;
    if (!(parent instanceof HTMLElement)) break;
    if (parent !== stopAt) {
      x += parent.clientLeft;
      y += parent.clientTop;
    }
    curr = parent;
  }
  return {
    x: x + inset,
    y: y + inset,
    w: Math.max(0, el.offsetWidth - inset * 2),
    h: Math.max(0, el.offsetHeight - inset * 2),
  };
}

function applyThumbStyle(thumbEl: HTMLElement, state: LiquidLensSpringState): void {
  thumbEl.style.width = `${state.w.toFixed(2)}px`;
  thumbEl.style.height = `${state.h.toFixed(2)}px`;
  thumbEl.style.transform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0) scale(${state.sx.toFixed(4)}, ${state.sy.toFixed(4)})`;
}

function isElementDisabled(el: HTMLElement | null, disabledSet: Set<string>, key: string): boolean {
  if (disabledSet.has(key)) return true;
  if (!el) return false;
  return (
    el.hasAttribute('disabled') ||
    el.getAttribute('aria-disabled') === 'true' ||
    (el as HTMLButtonElement).disabled === true
  );
}

export function useLiquidLens<T extends string>(options: UseLiquidLensOptions<T>) {
  const {
    value,
    values,
    disabledValues,
    onSelect,
    onDropNavigate,
    itemSelector = '[data-glass-key]',
    inset = 0,
    enabled = true,
    navId,
  } = options;

  const trackRef = useRef<HTMLElement | null>(null);
  const thumbRef = useRef<HTMLElement | null>(null);
  const itemMapRef = useRef<Map<string, HTMLElement>>(new Map());
  const registerCallbacksRef = useRef<Map<string, (el: HTMLElement | null) => void>>(new Map());
  const [isDragging, setIsDragging] = useState(false);
  const [isLensReady, setIsLensReady] = useState(false);

  const optsRef = useRef({
    value,
    values,
    disabledValues,
    onSelect,
    onDropNavigate,
    itemSelector,
    inset,
    enabled,
    navId,
  });
  optsRef.current = {
    value,
    values,
    disabledValues,
    onSelect,
    onDropNavigate,
    itemSelector,
    inset,
    enabled,
    navId,
  };

  const stateRef = useRef<LiquidLensSpringState>({ ...DEFAULT_STATE });
  const targetRef = useRef<LiquidLensRect>({ x: 0, y: 0, w: 0, h: 0 });
  const boundsRef = useRef<{ minX: number; maxRight: number } | null>(null);
  const mountedRef = useRef(false);
  const initializedRef = useRef(false);
  const prevValueRef = useRef<T>(value);
  const prevNavKeyRef = useRef<string | null>(null);
  const holdingRef = useRef(false);
  const draggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const candidateIndexRef = useRef(-1);

  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const appliedOpticsKeyRef = useRef<string>('');
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  const cancelLoop = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = null;
    lastFrameRef.current = 0;
    if (thumbRef.current) {
      delete thumbRef.current.dataset.moving;
    }
  }, []);

  const applyGlassOptics = useCallback((thumbEl: HTMLElement, w: number, h: number, force = false) => {
    if (w <= 0 || h <= 0) return;
    const theme = resolveDocumentGlassTheme();
    const sizeKey = `${Math.round(w / 4) * 4}x${Math.round(h / 2) * 2}:${theme}`;
    if (!force && appliedOpticsKeyRef.current === sizeKey) return;

    const assets = getCrystalGlassAssets(w, h, theme);
    if (!assets) return;

    appliedOpticsKeyRef.current = sizeKey;
    if (assets.filterUrl) {
      thumbEl.style.setProperty('--lg-filter', assets.filterUrl);
    } else {
      thumbEl.style.removeProperty('--lg-filter');
    }
    const rimEl = thumbEl.querySelector<HTMLElement>('[data-glass-rim]');
    if (rimEl) {
      rimEl.style.backgroundImage = assets.rimUrl;
    }
  }, []);

  const resolveItems = useCallback((): Array<{ key: T; el: HTMLElement | null }> => {
    const { values: curValues, itemSelector: selector } = optsRef.current;
    const trackEl = trackRef.current;
    if (!trackEl) return curValues.map((key) => ({ key, el: null }));

    const map = itemMapRef.current;
    let hasRegistered = false;
    for (const el of map.values()) {
      if (el.isConnected) {
        hasRegistered = true;
        break;
      }
    }
    if (hasRegistered) {
      return curValues.map((key) => {
        const el = map.get(key) ?? null;
        return { key, el: el && el.isConnected ? el : null };
      });
    }

    const queried = Array.from(trackEl.querySelectorAll<HTMLElement>(selector));
    const byKey = new Map<string, HTMLElement>();
    queried.forEach((el, idx) => {
      const dataKey = el.dataset.glassKey;
      if (dataKey) {
        byKey.set(dataKey, el);
      } else if (curValues[idx] !== undefined) {
        byKey.set(curValues[idx], el);
      }
    });
    return curValues.map((key) => ({ key, el: byKey.get(key) ?? null }));
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current !== null || typeof requestAnimationFrame !== 'function') return;
    lastFrameRef.current = 0;
    if (thumbRef.current) {
      thumbRef.current.dataset.moving = 'true';
    }
    const tick = (now: number) => {
      const thumbEl = thumbRef.current;
      if (!thumbEl || !optsRef.current.enabled) {
        if (thumbEl) {
          delete thumbEl.dataset.moving;
        }
        rafRef.current = null;
        lastFrameRef.current = 0;
        return;
      }
      const prev = lastFrameRef.current || now;
      const dt = Math.max(0.001, Math.min((now - prev) / 1000, 0.05));
      lastFrameRef.current = now;

      const { state: nextState, settled } = stepLiquidLensSpring(
        stateRef.current,
        targetRef.current,
        dt,
        {
          holding: holdingRef.current,
          dragging: draggingRef.current,
          bounds: boundsRef.current ?? undefined,
        },
      );
      stateRef.current = nextState;
      applyThumbStyle(thumbEl, nextState);

      if (settled) {
        if (optsRef.current.navId) {
          liquidLensHandoffs.delete(optsRef.current.navId);
        }
        delete thumbEl.dataset.moving;
        applyGlassOptics(thumbEl, nextState.w, nextState.h);
        rafRef.current = null;
        lastFrameRef.current = 0;
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [applyGlassOptics]);

  const snapToRect = useCallback((rect: LiquidLensRect) => {
    if (optsRef.current.navId) {
      liquidLensHandoffs.delete(optsRef.current.navId);
    }
    const thumbEl = thumbRef.current;
    targetRef.current = rect;
    stateRef.current = {
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      vx: 0,
      vy: 0,
      vw: 0,
      vh: 0,
      sx: 1,
      sy: 1,
      windup: 0,
      windupDir: 0,
      launchDist: 0,
    };
    if (thumbEl) {
      delete thumbEl.dataset.moving;
      const visible = rect.w > 0 && rect.h > 0;
      thumbEl.style.visibility = visible ? '' : 'hidden';
      applyThumbStyle(thumbEl, stateRef.current);
      if (visible) {
        applyGlassOptics(thumbEl, rect.w, rect.h);
      }
    }
  }, [applyGlassOptics]);

  const measureActiveLayout = useCallback((): {
    rect: LiquidLensRect;
    bounds: { minX: number; maxRight: number } | null;
  } | null => {
    const trackEl = trackRef.current;
    const thumbEl = thumbRef.current;
    if (!trackEl || !thumbEl || !optsRef.current.enabled) return null;

    const items = resolveItems();
    const activeItem = items.find((item) => item.key === optsRef.current.value)?.el ?? null;
    if (!activeItem) return null;

    const stopAt = thumbEl.offsetParent ?? trackEl;
    const rect = measureRelativeToOffsetParent(activeItem, stopAt, optsRef.current.inset);
    if (rect.w <= 0 || rect.h <= 0) return null;

    const rowRects: LiquidLensRect[] = [];
    for (const item of items) {
      if (!item.el) continue;
      const r = measureRelativeToOffsetParent(item.el, stopAt, optsRef.current.inset);
      if (r.w > 0 && r.h > 0 && Math.abs(r.y - rect.y) < 8) {
        rowRects.push(r);
      }
    }
    const bounds =
      rowRects.length >= 2
        ? {
            minX: Math.min(...rowRects.map((r) => r.x)),
            maxRight: Math.max(...rowRects.map((r) => r.x + r.w)),
          }
        : null;
    return { rect, bounds };
  }, [resolveItems]);

  const syncToActive = useCallback(
    (animate: boolean, fromKey?: T) => {
      const trackEl = trackRef.current;
      const thumbEl = thumbRef.current;
      if (!trackEl || !thumbEl || !optsRef.current.enabled) return;

      const layout = measureActiveLayout();
      if (!layout) {
        thumbEl.style.visibility = 'hidden';
        return;
      }
      const { rect, bounds } = layout;
      thumbEl.style.visibility = '';
      targetRef.current = rect;
      boundsRef.current = bounds;

      if (!mountedRef.current && optsRef.current.navId) {
        const handoff = consumeLiquidLensHandoff(optsRef.current.navId, optsRef.current.value);
        if (handoff && !prefersReducedMotion()) {
          prevNavKeyRef.current = handoff.fromKey;
          const seededW =
            Number.isFinite(handoff.state.w) && handoff.state.w > 0 ? handoff.state.w : rect.w;
          const seededH =
            Number.isFinite(handoff.state.h) && handoff.state.h > 0 ? handoff.state.h : rect.h;
          let seededX = Number.isFinite(handoff.state.x) ? handoff.state.x : rect.x;
          const seededY = Number.isFinite(handoff.state.y) ? handoff.state.y : rect.y;
          if (boundsRef.current) {
            const leftLimit = boundsRef.current.minX;
            const rightLimit = Math.max(boundsRef.current.minX, boundsRef.current.maxRight - seededW);
            seededX = Math.max(leftLimit, Math.min(rightLimit, seededX));
          }
          const seeded: LiquidLensSpringState = {
            x: seededX,
            y: seededY,
            w: seededW,
            h: seededH,
            vx: Number.isFinite(handoff.state.vx) ? handoff.state.vx : 0,
            vy: Number.isFinite(handoff.state.vy) ? handoff.state.vy : 0,
            vw: Number.isFinite(handoff.state.vw) ? handoff.state.vw : 0,
            vh: Number.isFinite(handoff.state.vh) ? handoff.state.vh : 0,
            sx: Number.isFinite(handoff.state.sx) && handoff.state.sx > 0 ? handoff.state.sx : 1,
            sy: Number.isFinite(handoff.state.sy) && handoff.state.sy > 0 ? handoff.state.sy : 1,
            windup:
              typeof handoff.state.windup === 'number' && Number.isFinite(handoff.state.windup)
                ? Math.max(0, handoff.state.windup)
                : 0,
            windupDir:
              typeof handoff.state.windupDir === 'number' && Number.isFinite(handoff.state.windupDir)
                ? handoff.state.windupDir
                : 0,
            launchDist:
              typeof handoff.state.launchDist === 'number' && Number.isFinite(handoff.state.launchDist)
                ? Math.max(0, handoff.state.launchDist)
                : 0,
          };
          const dist = Math.abs(rect.x - seeded.x);
          if (dist >= 12 && handoff.toKey !== optsRef.current.value) {
            seeded.windup = LIQUID_LENS_PHYSICS.windupDuration;
            seeded.windupDir = Math.sign(rect.x - seeded.x);
            seeded.launchDist = dist;
          }
          stateRef.current = seeded;
          targetRef.current = rect;
          applyThumbStyle(thumbEl, stateRef.current);
          applyGlassOptics(thumbEl, rect.w, rect.h);
          initializedRef.current = true;
          startLoop();
          return;
        }
      }

      if (!animate || !initializedRef.current || prefersReducedMotion()) {
        cancelLoop();
        snapToRect(rect);
        initializedRef.current = true;
        return;
      }

      const dist = Math.abs(rect.x - stateRef.current.x);
      if (!draggingRef.current && dist >= 12) {
        stateRef.current = {
          ...stateRef.current,
          windup: LIQUID_LENS_PHYSICS.windupDuration,
          windupDir: Math.sign(rect.x - stateRef.current.x),
          launchDist: dist,
        };
      }

      if (optsRef.current.navId && fromKey !== undefined && fromKey !== optsRef.current.value) {
        saveLiquidLensHandoff(optsRef.current.navId, stateRef.current, fromKey, optsRef.current.value);
      }

      applyThumbStyle(thumbEl, stateRef.current);
      initializedRef.current = true;
      startLoop();
    },
    [applyGlassOptics, cancelLoop, measureActiveLayout, snapToRect, startLoop],
  );

  const valuesKey = values.join('\0');

  useLayoutEffect(() => {
    const trackEl = trackRef.current;
    const thumbEl = thumbRef.current;
    if (!trackEl || !thumbEl) {
      if (!enabled) {
        setIsLensReady(false);
      }
      return;
    }

    if (!enabled) {
      if (optsRef.current.navId) {
        liquidLensHandoffs.delete(optsRef.current.navId);
      }
      delete trackEl.dataset.glassHydrated;
      delete thumbEl.dataset.lensManaged;
      delete thumbEl.dataset.lifted;
      delete thumbEl.dataset.moving;
      appliedOpticsKeyRef.current = '';
      boundsRef.current = null;
      cancelLoop();
      initializedRef.current = false;
      mountedRef.current = false;
      prevValueRef.current = value;
      prevNavKeyRef.current = null;
      setIsLensReady(false);
      return;
    }

    trackEl.dataset.glassHydrated = 'true';
    thumbEl.dataset.lensManaged = 'true';
    setIsLensReady(true);

    const prevValue = prevValueRef.current;
    const valueChanged = prevValue !== value;
    prevValueRef.current = value;
    if (valueChanged) {
      prevNavKeyRef.current = prevValue;
    }
    if (draggingRef.current) {
      mountedRef.current = true;
      return;
    }
    const shouldAnimate = mountedRef.current && valueChanged;
    syncToActive(shouldAnimate, valueChanged ? prevValue : undefined);
    mountedRef.current = true;
  }, [enabled, value, valuesKey, inset, itemSelector, navId, cancelLoop, syncToActive]);

  useLayoutEffect(() => {
    const thumbEl = thumbRef.current;
    if (!isLensReady || !enabled || !thumbEl || !initializedRef.current) return;
    applyThumbStyle(thumbEl, stateRef.current);
    if (stateRef.current.w > 0 && stateRef.current.h > 0) {
      applyGlassOptics(thumbEl, stateRef.current.w, stateRef.current.h);
    }
  }, [isLensReady, enabled, applyGlassOptics]);

  useEffect(() => {
    if (!enabled) return;
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const handleResize = () => {
      if (draggingRef.current) return;
      const layout = measureActiveLayout();
      if (!layout) return;
      targetRef.current = layout.rect;
      boundsRef.current = layout.bounds;
      if (rafRef.current !== null) return;
      const cur = stateRef.current;
      if (
        Math.abs(cur.x - layout.rect.x) > 0.25 ||
        Math.abs(cur.y - layout.rect.y) > 0.25 ||
        Math.abs(cur.w - layout.rect.w) > 0.25 ||
        Math.abs(cur.h - layout.rect.h) > 0.25
      ) {
        snapToRect(layout.rect);
        initializedRef.current = true;
      }
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(handleResize);
      ro.observe(trackEl);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', handleResize);
    }

    let cancelled = false;
    const fontsReady = typeof document !== 'undefined' ? document.fonts?.ready : undefined;
    if (fontsReady && typeof fontsReady.then === 'function') {
      void fontsReady.then(() => {
        if (!cancelled) {
          handleResize();
        }
      });
    }

    const unsubscribeTheme = subscribeGlassThemeChange(() => {
      const thumbEl = thumbRef.current;
      const target = targetRef.current;
      if (thumbEl && target.w > 0 && target.h > 0) {
        applyGlassOptics(thumbEl, target.w, target.h, true);
      }
    });

    return () => {
      cancelled = true;
      unsubscribeTheme();
      ro?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleResize);
      }
    };
  }, [enabled, applyGlassOptics, measureActiveLayout, snapToRect]);

  useEffect(() => {
    const thumbEl = thumbRef.current;
    return () => {
      const { navId: activeNavId, value: currentValue } = optsRef.current;
      if (activeNavId && rafRef.current !== null) {
        const fromKey = prevNavKeyRef.current ?? currentValue;
        saveLiquidLensHandoff(activeNavId, stateRef.current, fromKey, currentValue);
      }
      cleanupDragRef.current?.();
      cancelLoop();
      if (thumbEl) {
        delete thumbEl.dataset.lifted;
        delete thumbEl.dataset.moving;
      }
      if (suppressTimerRef.current !== null) {
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
    };
  }, [cancelLoop]);

  const registerItem = useCallback((key: T) => {
    let cb = registerCallbacksRef.current.get(key);
    if (!cb) {
      cb = (el: HTMLElement | null) => {
        if (el) {
          itemMapRef.current.set(key, el);
        } else {
          itemMapRef.current.delete(key);
        }
      };
      registerCallbacksRef.current.set(key, cb);
    }
    return cb;
  }, []);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const trackEl = trackRef.current;
      const thumbEl = thumbRef.current;
      if (!trackEl || !thumbEl || !optsRef.current.enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const targetNode = e.target instanceof Element ? e.target : null;
      if (targetNode?.closest('button:disabled, [aria-disabled="true"]')) return;

      cleanupDragRef.current?.();

      const stopAt = thumbEl.offsetParent ?? trackEl;
      const items = resolveItems();
      const disabledSet = new Set<string>(optsRef.current.disabledValues ?? []);
      const rects: LiquidLensRect[] = [];
      const disabledFlags: boolean[] = [];
      const centers: number[] = [];

      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let visibleCount = 0;

      for (const item of items) {
        const rect = item.el
          ? measureRelativeToOffsetParent(item.el, stopAt, optsRef.current.inset)
          : { x: 0, y: 0, w: 0, h: 0 };
        const isDisabled = isElementDisabled(item.el, disabledSet, item.key) || rect.w <= 0 || rect.h <= 0;
        rects.push(rect);
        disabledFlags.push(isDisabled);
        centers.push(rect.x + rect.w / 2);
        if (rect.w > 0 && rect.h > 0) {
          visibleCount += 1;
          minY = Math.min(minY, rect.y);
          maxY = Math.max(maxY, rect.y);
        }
      }

      if (visibleCount === 0) return;

      const singleRow = visibleCount > 1 && maxY - minY < 8;
      const startIndex = items.findIndex((item) => item.key === optsRef.current.value);
      const validRects = rects.filter((r) => r.w > 0 && r.h > 0);
      const minX = Math.min(...validRects.map((r) => r.x));
      const maxRight = Math.max(...validRects.map((r) => r.x + r.w));
      boundsRef.current = singleRow ? { minX, maxRight } : null;

      const pointerId = e.pointerId;
      const startClientX = e.clientX;
      const startThumbX = stateRef.current.x;
      let lastMoveTime = performance.now();
      let lastX = stateRef.current.x;
      let didDrag = false;
      candidateIndexRef.current = startIndex;

      if (!prefersReducedMotion()) {
        holdingRef.current = true;
        thumbEl.dataset.lifted = 'true';
        startLoop();
      }

      const finishListeners = () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('pointermove', handleMove);
          window.removeEventListener('pointerup', handleUp);
          window.removeEventListener('pointercancel', handleCancel);
        }
        try {
          if (trackEl.hasPointerCapture?.(pointerId)) {
            trackEl.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore synthetic pointer events without active capture.
        }
        cleanupDragRef.current = null;
      };

      const handleMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;

        if (!singleRow) return;
        const rectWidth = trackEl.getBoundingClientRect().width;
        const scaleFactor =
          rectWidth > 0 && trackEl.offsetWidth > 0 ? rectWidth / trackEl.offsetWidth : 1;
        const dx = (moveEvent.clientX - startClientX) / scaleFactor;
        if (!didDrag && Math.abs(dx) <= 5) return;

        if (!didDrag) {
          didDrag = true;
          draggingRef.current = true;
          setIsDragging(true);
          try {
            trackEl.setPointerCapture?.(pointerId);
          } catch {
            // Ignore synthetic events where capture is unavailable.
          }
        }

        const currentW = stateRef.current.w;
        const rawX = startThumbX + dx;
        const maxX = Math.max(minX, maxRight - currentW);
        const clampedX = applyRubberBand(rawX, minX, maxX, 0.08);

        const now = performance.now();
        const dt = Math.max(0.008, (now - lastMoveTime) / 1000);
        const vx = (clampedX - lastX) / dt;
        lastMoveTime = now;
        lastX = clampedX;

        stateRef.current = {
          ...stateRef.current,
          x: clampedX,
          vx,
          windup: 0,
          windupDir: 0,
          launchDist: 0,
        };

        const nearestIdx = nearestOptionIndex(clampedX + currentW / 2, centers, disabledFlags);
        if (nearestIdx !== -1 && nearestIdx !== candidateIndexRef.current) {
          candidateIndexRef.current = nearestIdx;
          const nextItem = items[nearestIdx];
          targetRef.current = rects[nearestIdx];
          if (optsRef.current.onSelect && nextItem) {
            optsRef.current.onSelect(nextItem.key, nextItem.el);
          }
        }

        if (prefersReducedMotion()) {
          applyThumbStyle(thumbEl, stateRef.current);
        } else {
          startLoop();
        }
      };

      const releaseCommon = () => {
        finishListeners();
        holdingRef.current = false;
        draggingRef.current = false;
        delete thumbEl.dataset.lifted;
        if (didDrag) {
          setIsDragging(false);
        }
      };

      const handleUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        const wasDragging = didDrag;
        const dropIdx = candidateIndexRef.current;
        releaseCommon();

        if (wasDragging) {
          stateRef.current = {
            ...stateRef.current,
            windup: 0,
            windupDir: 0,
            launchDist: 0,
          };
          const droppedItem = dropIdx >= 0 ? items[dropIdx] : undefined;
          const droppedRect = dropIdx >= 0 ? rects[dropIdx] : undefined;
          if (droppedRect && droppedRect.w > 0 && droppedRect.h > 0) {
            targetRef.current = droppedRect;
          }
          if (droppedItem?.el && dropIdx !== startIndex) {
            optsRef.current.onDropNavigate?.(droppedItem.key, droppedItem.el);
          }

          suppressClickRef.current = true;
          if (suppressTimerRef.current !== null) {
            clearTimeout(suppressTimerRef.current);
          }
          suppressTimerRef.current = setTimeout(() => {
            suppressTimerRef.current = null;
            suppressClickRef.current = false;
          }, 0);
        }

        if (prefersReducedMotion()) {
          snapToRect(targetRef.current);
        } else {
          startLoop();
        }
      };

      const handleCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        releaseCommon();
        if (startIndex >= 0 && rects[startIndex]?.w > 0) {
          targetRef.current = rects[startIndex];
        }
        if (prefersReducedMotion()) {
          snapToRect(targetRef.current);
        } else {
          startLoop();
        }
      };

      cleanupDragRef.current = () => {
        finishListeners();
        holdingRef.current = false;
        draggingRef.current = false;
        delete thumbEl.dataset.lifted;
        setIsDragging(false);
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp);
        window.addEventListener('pointercancel', handleCancel);
      }
    },
    [resolveItems, snapToRect, startLoop],
  );

  const onClickCapture = useCallback((e: ReactMouseEvent<HTMLElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      if (suppressTimerRef.current !== null) {
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  return {
    trackRef,
    thumbRef,
    registerItem,
    isDragging,
    isLensReady,
    trackHandlers: {
      onPointerDown,
      onClickCapture,
    },
  };
}
