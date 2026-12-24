import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  LIQUID_LENS_PHYSICS,
  applyRubberBand,
  clearLiquidLensHandoffs,
  nearestOptionIndex,
  stepLiquidLensSpring,
  type LiquidLensSpringState,
  type UseLiquidLensOptions,
} from '@/lib/use-liquid-lens';

const WEB_ROOT = join(__dirname, '..', '..');

function makeState(over: Partial<LiquidLensSpringState> = {}): LiquidLensSpringState {
  return {
    x: 0,
    y: 0,
    w: 80,
    h: 32,
    vx: 0,
    vy: 0,
    vw: 0,
    vh: 0,
    sx: 1,
    sy: 1,
    ...over,
  };
}

class FakeHTMLElement {
  offsetLeft = 0;
  offsetTop = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  clientLeft = 0;
  clientTop = 0;
  offsetParent: FakeHTMLElement | null = null;
  isConnected = true;
  dataset: Record<string, string> = {};
  style: {
    width: string;
    height: string;
    transform: string;
    visibility: string;
    backgroundImage: string;
    setProperty: (name: string, value: string) => void;
    removeProperty: (name: string) => void;
  };
  private children: FakeHTMLElement[] = [];

  constructor(layout?: { x: number; y: number; w: number; h: number }, key?: string) {
    if (layout) {
      this.offsetLeft = layout.x;
      this.offsetTop = layout.y;
      this.offsetWidth = layout.w;
      this.offsetHeight = layout.h;
    }
    if (key) {
      this.dataset.glassKey = key;
    }
    const props = new Map<string, string>();
    const styleObj = {
      width: '',
      height: '',
      transform: '',
      visibility: '',
      backgroundImage: '',
      setProperty(name: string, value: string) {
        props.set(name, value);
      },
      removeProperty(name: string) {
        props.delete(name);
      },
    };
    this.style = styleObj;
  }

  setChildren(els: FakeHTMLElement[]): void {
    this.children = els;
    for (const el of els) {
      el.offsetParent = this;
    }
  }

  querySelectorAll(): FakeHTMLElement[] {
    return this.children;
  }

  querySelector(selector: string): FakeHTMLElement | null {
    if (selector === '[data-glass-rim]') {
      return this.children[0] ?? null;
    }
    return null;
  }

  closest(): FakeHTMLElement | null {
    return null;
  }

  hasAttribute(): boolean {
    return false;
  }

  getAttribute(): string | null {
    return null;
  }

  getBoundingClientRect() {
    return { width: this.offsetWidth, height: this.offsetHeight };
  }
}

interface HookHarness {
  render<T>(fn: () => T): T;
  flushLayoutEffects(): void;
  flushEffects(): void;
  unmount(): void;
}

function createHookHarness(): HookHarness {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const callbacks: Array<{ fn: unknown; deps: readonly unknown[] }> = [];
  const layoutEffects: Array<{
    effect: () => void | (() => void);
    deps: readonly unknown[];
    cleanup?: () => void;
    dirty: boolean;
  }> = [];
  const effects: Array<{
    effect: () => void | (() => void);
    deps: readonly unknown[];
    cleanup?: () => void;
    dirty: boolean;
  }> = [];

  let stateIdx = 0;
  let refIdx = 0;
  let cbIdx = 0;
  let layoutIdx = 0;
  let effectIdx = 0;

  const depsChanged = (prev: readonly unknown[] | undefined, next: readonly unknown[]): boolean => {
    if (!prev || prev.length !== next.length) return true;
    for (let i = 0; i < next.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  };

  const react = {
    useState<T>(init: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? (init as () => T)() : init;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        states[idx] =
          typeof next === 'function' ? (next as (prev: T) => T)(states[idx] as T) : next;
      };
      return [states[idx] as T, setState];
    },
    useRef<T>(init: T): { current: T } {
      const idx = refIdx++;
      if (!refs[idx]) {
        refs[idx] = { current: init };
      }
      return refs[idx] as { current: T };
    },
    useCallback<T>(fn: T, deps: readonly unknown[]): T {
      const idx = cbIdx++;
      if (!callbacks[idx] || depsChanged(callbacks[idx].deps, deps)) {
        callbacks[idx] = { fn, deps };
      }
      return callbacks[idx].fn as T;
    },
    useLayoutEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const idx = layoutIdx++;
      const slot = layoutEffects[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        layoutEffects[idx] = { effect, deps, cleanup: slot?.cleanup, dirty: true };
      }
    },
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const idx = effectIdx++;
      const slot = effects[idx];
      if (!slot || depsChanged(slot.deps, deps)) {
        effects[idx] = { effect, deps, cleanup: slot?.cleanup, dirty: true };
      }
    },
  };

  const flush = (list: typeof effects) => {
    for (const slot of list) {
      if (!slot || !slot.dirty) continue;
      slot.dirty = false;
      slot.cleanup?.();
      const cleanup = slot.effect();
      slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
    }
  };

  return {
    render<T>(fn: () => T): T {
      stateIdx = 0;
      refIdx = 0;
      cbIdx = 0;
      layoutIdx = 0;
      effectIdx = 0;
      (globalThis as Record<string, unknown>).__activeReactMock = react;
      return fn();
    },
    flushLayoutEffects() {
      flush(layoutEffects);
    },
    flushEffects() {
      flush(effects);
    },
    unmount() {
      for (const slot of layoutEffects) slot?.cleanup?.();
      for (const slot of effects) slot?.cleanup?.();
    },
  };
}

function createLensRuntime(opts: { reducedMotion?: boolean } = {}) {
  let reducedMotion = Boolean(opts.reducedMotion);
  let nowMs = 1_000_000;
  let nextRafId = 1;
  const rafQueue = new Map<number, (ts: number) => void>();
  let cancelledRafCount = 0;
  let resizeObserverCb: (() => void) | null = null;
  let resolveFontsReady: (() => void) | null = null;
  const fontsReady = new Promise<void>((resolve) => {
    resolveFontsReady = resolve;
  });
  const windowListeners = new Map<string, Set<(ev?: unknown) => void>>();

  const reactProxy = {
    useState: (init: unknown) =>
      ((globalThis as Record<string, unknown>).__activeReactMock as { useState: (v: unknown) => unknown }).useState(init),
    useRef: (init: unknown) =>
      ((globalThis as Record<string, unknown>).__activeReactMock as { useRef: (v: unknown) => unknown }).useRef(init),
    useCallback: (fn: unknown, deps: readonly unknown[]) =>
      ((globalThis as Record<string, unknown>).__activeReactMock as { useCallback: (f: unknown, d: readonly unknown[]) => unknown }).useCallback(fn, deps),
    useLayoutEffect: (fn: unknown, deps: readonly unknown[]) =>
      ((globalThis as Record<string, unknown>).__activeReactMock as { useLayoutEffect: (f: unknown, d: readonly unknown[]) => unknown }).useLayoutEffect(fn, deps),
    useEffect: (fn: unknown, deps: readonly unknown[]) =>
      ((globalThis as Record<string, unknown>).__activeReactMock as { useEffect: (f: unknown, d: readonly unknown[]) => unknown }).useEffect(fn, deps),
  };

  class FakeResizeObserver {
    constructor(cb: () => void) {
      resizeObserverCb = cb;
    }
    observe() {}
    disconnect() {
      resizeObserverCb = null;
    }
  }

  const fakeDate = Object.assign(
    function DateMock() {
      return new Date(nowMs);
    },
    Date,
    { now: () => nowMs },
  );

  const fakeWindow = {
    matchMedia: () => ({ matches: reducedMotion }),
    addEventListener(type: string, cb: (ev?: unknown) => void) {
      let set = windowListeners.get(type);
      if (!set) {
        set = new Set();
        windowListeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener(type: string, cb: (ev?: unknown) => void) {
      windowListeners.get(type)?.delete(cb);
    },
  };

  const source = readFileSync(join(WEB_ROOT, 'lib/use-liquid-lens.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const mod = {
    exports: {} as {
      useLiquidLens: <T extends string>(options: UseLiquidLensOptions<T>) => {
        trackRef: { current: FakeHTMLElement | null };
        thumbRef: { current: FakeHTMLElement | null };
        registerItem: (key: T) => (el: FakeHTMLElement | null) => void;
        isDragging: boolean;
        isLensReady: boolean;
        trackHandlers: {
          onPointerDown: (e: {
            pointerType: string;
            button: number;
            pointerId: number;
            clientX: number;
            target: unknown;
          }) => void;
          onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => void;
        };
      };
      clearLiquidLensHandoffs: () => void;
    },
  };

  runInNewContext(compiled, {
    exports: mod.exports,
    module: mod,
    require: (name: string) => {
      if (name === 'react') return reactProxy;
      if (name === '@/lib/liquid-glass-optics') {
        return {
          getCrystalGlassAssets: () => ({ filterUrl: 'url(#mock)', rimUrl: 'url(data:image/png;base64,AA)' }),
          resolveDocumentGlassTheme: () => 'light',
          subscribeGlassThemeChange: () => () => {},
        };
      }
      throw new Error(`Unexpected import: ${name}`);
    },
    window: fakeWindow,
    document: { fonts: { ready: fontsReady } },
    Element: FakeHTMLElement,
    HTMLElement: FakeHTMLElement,
    ResizeObserver: FakeResizeObserver,
    Date: fakeDate,
    setTimeout,
    clearTimeout,
    performance: { now: () => nowMs },
    requestAnimationFrame: (cb: (ts: number) => void) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      if (rafQueue.delete(id)) {
        cancelledRafCount += 1;
      }
    },
  });

  function mountNav(initial: {
    value: string;
    navId?: string;
    enabled?: boolean;
    onBeforeReadyCommit?: (thumbEl: FakeHTMLElement) => void;
  }) {
    const harness = createHookHarness();
    const trackEl = new FakeHTMLElement({ x: 0, y: 0, w: 320, h: 40 });
    const thumbEl = new FakeHTMLElement({ x: 0, y: 0, w: 80, h: 32 });
    const rimEl = new FakeHTMLElement();
    thumbEl.setChildren([rimEl]);
    const itemEls = {
      a: new FakeHTMLElement({ x: 4, y: 4, w: 80, h: 32 }, 'a'),
      b: new FakeHTMLElement({ x: 100, y: 4, w: 96, h: 32 }, 'b'),
      c: new FakeHTMLElement({ x: 212, y: 4, w: 100, h: 32 }, 'c'),
    };
    trackEl.setChildren([itemEls.a, itemEls.b, itemEls.c]);

    const run = (value: string, navId?: string, enabled = true) => {
      const res = harness.render(() =>
        mod.exports.useLiquidLens({
          value,
          values: ['a', 'b', 'c'],
          navId,
          enabled,
        }),
      );
      res.trackRef.current = trackEl;
      res.thumbRef.current = thumbEl;
      res.registerItem('a')(itemEls.a);
      res.registerItem('b')(itemEls.b);
      res.registerItem('c')(itemEls.c);
      return res;
    };

    const initialRes = run(initial.value, initial.navId, initial.enabled);
    const readyBeforeLayout = initialRes.isLensReady;
    harness.flushLayoutEffects();
    const afterLayout = run(initial.value, initial.navId, initial.enabled);
    initial.onBeforeReadyCommit?.(thumbEl);
    harness.flushLayoutEffects();
    harness.flushEffects();

    return {
      trackEl,
      thumbEl,
      itemEls,
      readyBeforeLayout,
      get isLensReady() {
        return afterLayout.isLensReady;
      },
      get trackHandlers() {
        return afterLayout.trackHandlers;
      },
      rerender(value: string, navId = initial.navId, enabled = true) {
        run(value, navId, enabled);
        harness.flushLayoutEffects();
        harness.flushEffects();
        return run(value, navId, enabled);
      },
      unmount() {
        harness.unmount();
      },
    };
  }

  return {
    mountNav,
    clearHandoffs: () => mod.exports.clearLiquidLensHandoffs(),
    activeRafCount: () => rafQueue.size,
    getCancelledRafCount: () => cancelledRafCount,
    advanceTime: (ms: number) => {
      nowMs += ms;
    },
    setReducedMotion: (next: boolean) => {
      reducedMotion = next;
    },
    stepFrame: (dtMs = 16) => {
      nowMs += dtMs;
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) {
        cb(nowMs);
      }
    },
    triggerResizeObserver: () => {
      resizeObserverCb?.();
    },
    triggerWindowResize: () => {
      for (const cb of windowListeners.get('resize') ?? []) cb();
    },
    dispatchWindowEvent: (type: string, ev: unknown) => {
      for (const cb of Array.from(windowListeners.get(type) ?? [])) cb(ev);
    },
    resolveFonts: async () => {
      resolveFontsReady?.();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

function readTranslateX(transform: string): number {
  const m = /translate3d\((-?[\d.]+)px/.exec(transform);
  expect(m, `expected translate3d transform, got "${transform}"`).not.toBeNull();
  return Number(m![1]);
}

function readScaleX(transform: string): number {
  const m = /scale\((-?[\d.]+),/.exec(transform);
  expect(m, `expected scale transform, got "${transform}"`).not.toBeNull();
  return Number(m![1]);
}

describe('use-liquid-lens', () => {
  it('LIQUID_LENS_PHYSICS matches slingshot and soft wall-bounce specification', () => {
    expect(LIQUID_LENS_PHYSICS).toEqual({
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
    });
  });

  it('applyRubberBand clamps softly outside bounds and leaves interior unchanged', () => {
    expect(applyRubberBand(50, 0, 100)).toBe(50);
    expect(applyRubberBand(0, 0, 100)).toBe(0);
    expect(applyRubberBand(100, 0, 100)).toBe(100);
    expect(applyRubberBand(-40, 0, 100)).toBe(-10);
    expect(applyRubberBand(140, 0, 100)).toBe(110);
    expect(applyRubberBand(120, 0, 100, 0.5)).toBe(110);
    expect(applyRubberBand(50, 20, 10)).toBe(20);
  });

  it('nearestOptionIndex picks closest enabled center and skips disabled entries', () => {
    const centers = [40, 120, 200, 280];
    expect(nearestOptionIndex(35, centers)).toBe(0);
    expect(nearestOptionIndex(115, centers)).toBe(1);
    expect(nearestOptionIndex(265, centers)).toBe(3);

    expect(nearestOptionIndex(122, centers, [false, true, false, false])).toBe(2);
    expect(nearestOptionIndex(118, centers, [false, true, false, false])).toBe(0);
    expect(nearestOptionIndex(100, centers, [true, true, true, true])).toBe(-1);
    expect(nearestOptionIndex(100, [])).toBe(-1);
  });

  it('stepLiquidLensSpring accelerates with positive velocity and applies squash-and-stretch', () => {
    const target = { x: 180, y: 0, w: 100, h: 32 };
    let state = makeState();
    let last = { state, settled: false };
    for (let i = 0; i < 6; i += 1) {
      last = stepLiquidLensSpring(state, target, 1 / 60);
      state = last.state;
    }
    expect(last.settled).toBe(false);
    expect(state.vx).toBeGreaterThan(0);
    expect(state.sx).toBeGreaterThan(1);
    expect(state.sy).toBeLessThan(1);
    expect(state.sx).toBeLessThanOrEqual(1 + LIQUID_LENS_PHYSICS.maxStretch + 1e-6);
  });

  it('stepLiquidLensSpring applies hold loupe scale and does not settle while holding', () => {
    const target = { x: 0, y: 0, w: 80, h: 32 };
    let state = makeState();
    let settled = true;
    for (let i = 0; i < 30; i += 1) {
      const res = stepLiquidLensSpring(state, target, 1 / 60, { holding: true });
      state = res.state;
      settled = res.settled;
    }
    expect(settled).toBe(false);
    expect(Math.abs(state.sx - LIQUID_LENS_PHYSICS.holdScaleX)).toBeLessThan(0.01);
    expect(Math.abs(state.sy - LIQUID_LENS_PHYSICS.holdScaleY)).toBeLessThan(0.01);
  });

  it('stepLiquidLensSpring keeps drag x controlled by pointer while still resizing width', () => {
    const target = { x: 120, y: 0, w: 110, h: 32 };
    const initial = makeState({ x: 55, vx: 120 });
    const res = stepLiquidLensSpring(initial, target, 1 / 60, { dragging: true, holding: true });
    expect(res.settled).toBe(false);
    expect(res.state.x).toBe(55);
    expect(res.state.w).toBeGreaterThan(80);
  });

  it('stepLiquidLensSpring converges cleanly to target and marks settled: true', () => {
    const target = { x: 120, y: 4, w: 108, h: 36 };
    let state = makeState();
    let settled = false;
    for (let i = 0; i < 180; i += 1) {
      const res = stepLiquidLensSpring(state, target, 1 / 60);
      state = res.state;
      if (res.settled) {
        settled = true;
        break;
      }
    }
    expect(settled).toBe(true);
    expect(state.x).toBe(target.x);
    expect(state.y).toBe(target.y);
    expect(state.w).toBe(target.w);
    expect(state.h).toBe(target.h);
    expect(state.vx).toBe(0);
    expect(state.sx).toBe(1);
    expect(state.sy).toBe(1);
    expect(state.windup).toBe(0);
  });

  it('stepLiquidLensSpring performs slingshot windup pullback, squash, and launch impulse', () => {
    const target = { x: 160, y: 0, w: 80, h: 32 };
    const launchDist = 100;
    const start = makeState({
      x: 60,
      windup: LIQUID_LENS_PHYSICS.windupDuration,
      windupDir: 1,
      launchDist,
    });

    const frame1 = stepLiquidLensSpring(start, target, 0.016);
    expect(frame1.settled).toBe(false);
    expect(frame1.state.windup ?? 0).toBeGreaterThan(0);
    expect(frame1.state.x).toBeLessThan(start.x);
    expect(frame1.state.vx).toBe(0);
    expect(frame1.state.sx).toBeLessThan(1);
    expect(frame1.state.sy).toBeGreaterThan(1);

    const frame2 = stepLiquidLensSpring(frame1.state, target, 0.016);
    expect(frame2.state.windup ?? 0).toBeGreaterThan(0);
    expect(frame2.state.x).toBeLessThan(frame1.state.x);

    const launchFrame = stepLiquidLensSpring(frame2.state, target, 0.024);
    const expectedPullCap = Math.min(LIQUID_LENS_PHYSICS.windupPullMaxPx, Math.max(1.5, start.w * 0.06));
    const expectedPull = Math.min(expectedPullCap, Math.max(1.5, launchDist * 0.04));
    const expectedSpeed = Math.min(
      LIQUID_LENS_PHYSICS.slingshotLaunchMax,
      LIQUID_LENS_PHYSICS.slingshotLaunchMin + launchDist * LIQUID_LENS_PHYSICS.slingshotLaunchGain,
    );
    expect(launchFrame.settled).toBe(false);
    expect(launchFrame.state.windup).toBe(0);
    expect(Math.abs(launchFrame.state.x - (start.x - expectedPull))).toBeLessThan(1e-6);
    expect(Math.abs(launchFrame.state.vx - expectedSpeed)).toBeLessThan(1e-6);

    // Reverse direction caps launch speed at slingshotLaunchMax.
    const reverse = makeState({
      x: 260,
      windup: 0.01,
      windupDir: -1,
      launchDist: 300,
    });
    const reverseLaunch = stepLiquidLensSpring(reverse, { x: 0, y: 0, w: 80, h: 32 }, 0.02);
    expect(reverseLaunch.state.windup).toBe(0);
    expect(reverseLaunch.state.vx).toBe(-LIQUID_LENS_PHYSICS.slingshotLaunchMax);
  });

  it('stepLiquidLensSpring strictly clamps windup pullback inside track bounds on edge tabs', () => {
    const bounds = { minX: 4, maxRight: 204 };
    const leftEdge = makeState({
      x: 4,
      w: 80,
      windup: LIQUID_LENS_PHYSICS.windupDuration,
      windupDir: 1,
      launchDist: 120,
    });
    const midLeft = stepLiquidLensSpring(leftEdge, { x: 124, y: 0, w: 80, h: 32 }, 0.03, { bounds });
    expect(midLeft.state.x, 'left edge windup must not protrude below minX').toBe(bounds.minX);
    expect(midLeft.state.sx, `expected in-place horizontal squash during windup, got sx=${midLeft.state.sx}`).toBeLessThan(1);
    expect(midLeft.state.sy, `expected in-place vertical stretch during windup, got sy=${midLeft.state.sy}`).toBeGreaterThan(1);
    const pulledLeft = stepLiquidLensSpring(midLeft.state, { x: 124, y: 0, w: 80, h: 32 }, 0.02, { bounds });
    expect(pulledLeft.state.x).toBe(bounds.minX);
    expect(pulledLeft.state.vx, 'launch should move right without spurious left-wall bounce').toBeGreaterThan(0);

    const rightEdge = makeState({
      x: 124,
      w: 80,
      windup: LIQUID_LENS_PHYSICS.windupDuration,
      windupDir: -1,
      launchDist: 120,
    });
    const midRight = stepLiquidLensSpring(rightEdge, { x: 4, y: 0, w: 80, h: 32 }, 0.03, { bounds });
    expect(midRight.state.x, 'right edge windup must not protrude past maxRight').toBe(bounds.maxRight - 80);
    expect(midRight.state.sx).toBeLessThan(1);
    expect(midRight.state.sy).toBeGreaterThan(1);
    const pulledRight = stepLiquidLensSpring(midRight.state, { x: 4, y: 0, w: 80, h: 32 }, 0.02, { bounds });
    expect(pulledRight.state.x).toBe(bounds.maxRight - 80);
    expect(pulledRight.state.vx, 'launch should move left without spurious right-wall bounce').toBeLessThan(0);

    // Interior windup still pulls back, and narrow pill caps pullback to max(1.5, w * 0.06).
    const narrowCap = Math.max(1.5, 24 * 0.06);
    const narrowInterior = makeState({
      x: 60,
      w: 24,
      windup: LIQUID_LENS_PHYSICS.windupDuration,
      windupDir: 1,
      launchDist: 120,
    });
    const narrowMid = stepLiquidLensSpring(narrowInterior, { x: 160, y: 0, w: 24, h: 32 }, 0.03, { bounds });
    const narrowDone = stepLiquidLensSpring(narrowMid.state, { x: 160, y: 0, w: 24, h: 32 }, 0.02, { bounds });
    expect(Math.abs(narrowDone.state.x - (60 - narrowCap))).toBeLessThan(1e-6);
  });

  it('stepLiquidLensSpring bounces softly off left and right walls with restitution and squash', () => {
    const bounds = { minX: 0, maxRight: 200 };
    const leftLimit = bounds.minX - LIQUID_LENS_PHYSICS.wallCushionPx;
    const rightLimit = bounds.maxRight - 80 + LIQUID_LENS_PHYSICS.wallCushionPx;

    // Left wall high-speed impact
    const leftRes = stepLiquidLensSpring(
      makeState({ x: -2, w: 80, vx: -400, sx: 1.2, sy: 0.9 }),
      { x: 0, y: 0, w: 80, h: 32 },
      1 / 60,
      { bounds },
    );
    const leftImpact = Math.abs(
      -400 + ((0 - -2) * LIQUID_LENS_PHYSICS.stiffness - -400 * LIQUID_LENS_PHYSICS.damping) * (1 / 60),
    );
    const leftExpectedSquash = Math.min(
      LIQUID_LENS_PHYSICS.maxWallSquash,
      Math.max(0.05, leftImpact * LIQUID_LENS_PHYSICS.wallImpactSquashGain),
    );
    expect(leftRes.settled).toBe(false);
    expect(leftRes.state.x).toBe(leftLimit);
    expect(Math.abs(leftRes.state.vx - leftImpact * LIQUID_LENS_PHYSICS.wallRestitution)).toBeLessThan(1e-6);
    expect(Math.abs(leftRes.state.sx - (1 - leftExpectedSquash))).toBeLessThan(1e-6);
    expect(Math.abs(leftRes.state.sy - (1 + leftExpectedSquash * 0.7))).toBeLessThan(1e-6);

    // Right wall high-speed impact
    const rightRes = stepLiquidLensSpring(
      makeState({ x: 122, w: 80, vx: 400, sx: 1.2, sy: 0.9 }),
      { x: 120, y: 0, w: 80, h: 32 },
      1 / 60,
      { bounds },
    );
    const rightImpact = Math.abs(
      400 + ((120 - 122) * LIQUID_LENS_PHYSICS.stiffness - 400 * LIQUID_LENS_PHYSICS.damping) * (1 / 60),
    );
    const rightExpectedSquash = Math.min(
      LIQUID_LENS_PHYSICS.maxWallSquash,
      Math.max(0.05, rightImpact * LIQUID_LENS_PHYSICS.wallImpactSquashGain),
    );
    expect(rightRes.settled).toBe(false);
    expect(rightRes.state.x).toBe(rightLimit);
    expect(Math.abs(rightRes.state.vx + rightImpact * LIQUID_LENS_PHYSICS.wallRestitution)).toBeLessThan(1e-6);
    expect(Math.abs(rightRes.state.sx - (1 - rightExpectedSquash))).toBeLessThan(1e-6);
    expect(Math.abs(rightRes.state.sy - (1 + rightExpectedSquash * 0.7))).toBeLessThan(1e-6);

    // Low-speed out-of-bounds position is still clamped strictly inside limits without rebound.
    const lowSpeedLeft = stepLiquidLensSpring(
      makeState({ x: -0.5, w: 80, vx: 5, sx: 1, sy: 1 }),
      { x: 0, y: 0, w: 80, h: 32 },
      1 / 60,
      { bounds },
    );
    expect(lowSpeedLeft.state.x).toBe(leftLimit);
    expect(lowSpeedLeft.state.vx).toBeGreaterThanOrEqual(0);

    const lowSpeedRight = stepLiquidLensSpring(
      makeState({ x: rightLimit + 0.5, w: 80, vx: -5, sx: 1, sy: 1 }),
      { x: rightLimit, y: 0, w: 80, h: 32 },
      1 / 60,
      { bounds },
    );
    expect(lowSpeedRight.state.x).toBe(rightLimit);
    expect(lowSpeedRight.state.vx).toBeLessThanOrEqual(0);

    // Trajectory stays strictly within [minX, maxRight - w] on every frame including windup.
    let state = makeState({
      x: 0,
      w: 80,
      windup: LIQUID_LENS_PHYSICS.windupDuration,
      windupDir: 1,
      launchDist: 120,
    });
    let settled = false;
    for (let i = 0; i < 240; i += 1) {
      const res = stepLiquidLensSpring(state, { x: 120, y: 0, w: 80, h: 32 }, 1 / 60, { bounds });
      state = res.state;
      expect(
        state.x,
        `frame ${i}: x=${state.x} escaped [${leftLimit}, ${rightLimit}]`,
      ).toBeGreaterThanOrEqual(leftLimit - 1e-6);
      expect(
        state.x,
        `frame ${i}: x=${state.x} escaped [${leftLimit}, ${rightLimit}]`,
      ).toBeLessThanOrEqual(rightLimit + 1e-6);
      if (res.settled) {
        settled = true;
        break;
      }
    }
    expect(settled).toBe(true);
  });

  it('stepLiquidLensSpring maintains zero visual protrusion across all 4 track geometries', () => {
    const scenarios = [
      { name: '2-segment', startX: 4, targetX: 86, w: 80, bounds: { minX: 4, maxRight: 166 }, hitsEdgeWall: true },
      { name: '3-segment adjacent', startX: 4, targetX: 94, w: 88, bounds: { minX: 4, maxRight: 294 }, hitsEdgeWall: false },
      { name: '3-segment far', startX: 4, targetX: 200, w: 94, bounds: { minX: 4, maxRight: 294 }, hitsEdgeWall: true },
      { name: 'ThemeToggle narrow 3-segment', startX: 0, targetX: 82, w: 41, bounds: { minX: 0, maxRight: 124 }, hitsEdgeWall: true },
    ] as const;

    for (const s of scenarios) {
      const target = { x: s.targetX, y: 0, w: s.w, h: 32 };
      let state = makeState({
        x: s.startX,
        w: s.w,
        windup: LIQUID_LENS_PHYSICS.windupDuration,
        windupDir: Math.sign(s.targetX - s.startX),
        launchDist: Math.abs(s.targetX - s.startX),
      });
      let minSx = state.sx;
      let settled = false;

      for (let i = 0; i < 300; i += 1) {
        const res = stepLiquidLensSpring(state, target, 1 / 60, { bounds: s.bounds });
        state = res.state;
        minSx = Math.min(minSx, state.sx);

        const visualLeft = state.x + state.w / 2 - (state.w * state.sx) / 2;
        const visualRight = state.x + state.w / 2 + (state.w * state.sx) / 2;
        expect(
          state.x,
          `${s.name} frame ${i}: box [${state.x}, ${state.x + state.w}] escaped [${s.bounds.minX}, ${s.bounds.maxRight}]`,
        ).toBeGreaterThanOrEqual(s.bounds.minX - 1e-6);
        expect(
          state.x + state.w,
          `${s.name} frame ${i}: box [${state.x}, ${state.x + state.w}] escaped [${s.bounds.minX}, ${s.bounds.maxRight}]`,
        ).toBeLessThanOrEqual(s.bounds.maxRight + 1e-6);
        expect(
          visualLeft,
          `${s.name} frame ${i}: visualLeft=${visualLeft} protruded past minX=${s.bounds.minX}`,
        ).toBeGreaterThanOrEqual(s.bounds.minX - 1e-6);
        expect(
          visualRight,
          `${s.name} frame ${i}: visualRight=${visualRight} protruded past maxRight=${s.bounds.maxRight}`,
        ).toBeLessThanOrEqual(s.bounds.maxRight + 1e-6);
        if (res.settled) {
          settled = true;
          break;
        }
      }

      // Edge-wall impacts hit minSx < 0.95; interior adjacent hops squash via windup only (~0.953 at 60fps).
      const maxAllowedMinSx = s.hitsEdgeWall ? 0.95 : 0.96;
      expect(
        minSx,
        `${s.name}: expected inward squash minSx < ${maxAllowedMinSx}, got ${minSx}`,
      ).toBeLessThan(maxAllowedMinSx);
      expect(settled, `${s.name}: expected trajectory to settle`).toBe(true);
    }
  });

  it('stepLiquidLensSpring maintains zero visual protrusion when right-edge windup grows wider', () => {
    const bounds = { minX: 4, maxRight: 204 };
    const target = { x: 4, y: 0, w: 80, h: 32 };
    let state = makeState({
      x: 154,
      w: 50,
      vw: 0,
      sx: 1,
      sy: 1,
      windup: LIQUID_LENS_PHYSICS.windupDuration,
      windupDir: -1,
      launchDist: 150,
    });
    let settled = false;

    for (let i = 0; i < 300; i += 1) {
      const res = stepLiquidLensSpring(state, target, 1 / 60, { bounds });
      state = res.state;

      const visualLeft = state.x + state.w / 2 - (state.w * state.sx) / 2;
      const visualRight = state.x + state.w / 2 + (state.w * state.sx) / 2;
      expect(
        state.x,
        `frame ${i}: box [${state.x}, ${state.x + state.w}] escaped [4, 204]`,
      ).toBeGreaterThanOrEqual(4 - 1e-6);
      expect(
        state.x + state.w,
        `frame ${i}: box [${state.x}, ${state.x + state.w}] escaped [4, 204]`,
      ).toBeLessThanOrEqual(204 + 1e-6);
      expect(
        visualLeft,
        `frame ${i}: visualLeft=${visualLeft} protruded past 4`,
      ).toBeGreaterThanOrEqual(4 - 1e-6);
      expect(
        visualRight,
        `frame ${i}: visualRight=${visualRight} protruded past 204`,
      ).toBeLessThanOrEqual(204 + 1e-6);
      if (res.settled) {
        settled = true;
        break;
      }
    }

    expect(settled, 'expected unequal-width right-edge windup trajectory to settle').toBe(true);
  });

  it('stepLiquidLensSpring enforces maxSafeSx unless holding and guards zero width', () => {
    const bounds = { minX: 4, maxRight: 204 };
    const noHold = stepLiquidLensSpring(
      makeState({ x: 4, w: 80, vx: 0, sx: 1.25, sy: 0.9 }),
      { x: 4, y: 0, w: 80, h: 32 },
      1 / 60,
      { bounds, holding: false },
    );
    expect(noHold.state.sx).toBe(1);

    const holding = stepLiquidLensSpring(
      makeState({ x: 4, w: 80, vx: 0, sx: 1.25, sy: 0.9 }),
      { x: 4, y: 0, w: 80, h: 32 },
      1 / 60,
      { bounds, holding: true },
    );
    expect(holding.state.sx).toBeGreaterThan(1.07);

    const zeroWidth = stepLiquidLensSpring(
      makeState({ x: 4, w: 0, vx: 300, sx: 1.2, sy: 0.9 }),
      { x: 100, y: 0, w: 0, h: 32 },
      1 / 60,
      { bounds },
    );
    expect(Number.isFinite(zeroWidth.state.sx)).toBe(true);
    expect(zeroWidth.state.sx).toBe(1);
  });

  it('useLiquidLens applies 0.08 drag rubber-band and clamps out-of-bounds handoff seededX without pullCap', () => {
    const rt = createLensRuntime();
    rt.clearHandoffs();

    // Left-edge drag overshoot uses factor 0.08 (100px past minX=4 -> -4, not -21).
    const leftDrag = rt.mountNav({ value: 'a', navId: 'drag-left-clamp' });
    leftDrag.trackHandlers.onPointerDown({
      pointerType: 'mouse',
      button: 0,
      pointerId: 10,
      clientX: 40,
      target: leftDrag.itemEls.a,
    });
    rt.dispatchWindowEvent('pointermove', { pointerId: 10, clientX: -60 });
    rt.stepFrame(16);
    expect(readTranslateX(leftDrag.thumbEl.style.transform)).toBe(-4);

    // Drag 25px past minX=4 -> x=2 (within old pullCap of 2.5..4.5).
    // Unmounting mid-flight and remounting must clamp seededX strictly to minX=4 without pullCap.
    rt.dispatchWindowEvent('pointermove', { pointerId: 10, clientX: 15 });
    expect(rt.activeRafCount()).toBe(1);
    leftDrag.unmount();

    const leftRemount = rt.mountNav({ value: 'b', navId: 'drag-left-clamp' });
    expect(rt.activeRafCount()).toBe(1);
    expect(readTranslateX(leftRemount.thumbEl.style.transform)).toBe(4);
    leftRemount.unmount();

    // Right-edge drag overshoot uses factor 0.08 (100px past maxX=212 -> 220, not 237).
    const rightDrag = rt.mountNav({ value: 'c', navId: 'drag-right-clamp' });
    rightDrag.trackHandlers.onPointerDown({
      pointerType: 'mouse',
      button: 0,
      pointerId: 11,
      clientX: 250,
      target: rightDrag.itemEls.c,
    });
    rt.dispatchWindowEvent('pointermove', { pointerId: 11, clientX: 350 });
    rt.stepFrame(16);
    expect(readTranslateX(rightDrag.thumbEl.style.transform)).toBe(220);

    // Drag 25px past maxX=212 -> x=214; handoff must clamp seededX strictly to maxX=212 without pullCap.
    rt.dispatchWindowEvent('pointermove', { pointerId: 11, clientX: 275 });
    expect(rt.activeRafCount()).toBe(1);
    rightDrag.unmount();

    const rightRemount = rt.mountNav({ value: 'b', navId: 'drag-right-clamp' });
    expect(rt.activeRafCount()).toBe(1);
    expect(readTranslateX(rightRemount.thumbEl.style.transform)).toBe(212);
    rightRemount.unmount();

    rt.clearHandoffs();
  });

  it('useLiquidLens tracks isLensReady, data-moving, data-lifted, and does not cancel rAF on resize/fonts', async () => {
    const rt = createLensRuntime();
    const nav = rt.mountNav({ value: 'a' });

    expect(nav.readyBeforeLayout).toBe(false);
    expect(nav.isLensReady).toBe(true);
    expect(nav.thumbEl.dataset.moving).toBeUndefined();
    expect(nav.thumbEl.dataset.lifted).toBeUndefined();
    expect(readTranslateX(nav.thumbEl.style.transform)).toBe(4);

    // Holding sets data-lifted="true" and releasing clears it.
    nav.trackHandlers.onPointerDown({
      pointerType: 'mouse',
      button: 0,
      pointerId: 1,
      clientX: 20,
      target: nav.itemEls.a,
    });
    expect(nav.thumbEl.dataset.lifted).toBe('true');
    rt.dispatchWindowEvent('pointerup', { pointerId: 1 });
    expect(nav.thumbEl.dataset.lifted).toBeUndefined();
    for (let i = 0; i < 120 && rt.activeRafCount() > 0; i += 1) {
      rt.stepFrame(16);
    }
    expect(rt.activeRafCount()).toBe(0);

    // Switch tab 'a' -> 'b' (dist = 96 >= 12): windup starts, frame-0 applied synchronously, data-moving set.
    nav.rerender('b');
    expect(rt.activeRafCount()).toBe(1);
    expect(nav.thumbEl.dataset.moving).toBe('true');
    expect(readTranslateX(nav.thumbEl.style.transform)).toBe(4);

    rt.stepFrame(16);
    const midX = readTranslateX(nav.thumbEl.style.transform);
    const midSx = readScaleX(nav.thumbEl.style.transform);
    expect(midX, `left-edge windup must stay clamped at minX=4, got x=${midX}`).toBe(4);
    expect(midSx, `first rAF tick should squash horizontally during windup, got sx=${midSx}`).toBeLessThan(1);
    rt.stepFrame(16);
    const pulledX = readTranslateX(nav.thumbEl.style.transform);
    const pulledSx = readScaleX(nav.thumbEl.style.transform);
    expect(pulledX, `left-edge windup must stay clamped at minX=4, got x=${pulledX}`).toBe(4);
    expect(pulledSx, `expected deeper in-place squash during windup, got sx=${pulledSx}`).toBeLessThan(midSx);

    // ResizeObserver, window.resize, and fonts.ready during active animation MUST NOT cancel rAF.
    nav.itemEls.b.offsetLeft = 120;
    rt.triggerResizeObserver();
    rt.triggerWindowResize();
    await rt.resolveFonts();

    expect(rt.activeRafCount()).toBe(1);
    expect(rt.getCancelledRafCount()).toBe(0);
    expect(nav.thumbEl.dataset.moving).toBe('true');

    // Settle toward updated layout target (120px).
    for (let i = 0; i < 200 && rt.activeRafCount() > 0; i += 1) {
      rt.stepFrame(16);
    }
    expect(rt.activeRafCount()).toBe(0);
    expect(nav.thumbEl.dataset.moving).toBeUndefined();
    expect(Math.abs(readTranslateX(nav.thumbEl.style.transform) - 120)).toBeLessThan(0.05);

    // When idle, resize delta > 0.25 snaps to new position.
    nav.itemEls.b.offsetLeft = 132;
    rt.triggerResizeObserver();
    expect(readTranslateX(nav.thumbEl.style.transform)).toBe(132);
    expect(rt.activeRafCount()).toBe(0);

    // Disabling resets isLensReady to false and deletes data-moving.
    const disabledRes = nav.rerender('b', undefined, false);
    expect(disabledRes.isLensReady).toBe(false);
    expect(nav.thumbEl.dataset.moving).toBeUndefined();
    nav.unmount();
  });

  it('useLiquidLens cross-mount navId handoff transfers mid-flight state, respects TTL, and clears', () => {
    const rt = createLensRuntime();
    rt.clearHandoffs();

    // Mount nav1 on 'a', navigate to 'c', then unmount mid-flight.
    const nav1 = rt.mountNav({ value: 'a', navId: 'main-nav' });
    nav1.rerender('c');
    expect(rt.activeRafCount()).toBe(1);
    rt.stepFrame(16);
    rt.stepFrame(16);
    rt.stepFrame(50);
    rt.stepFrame(32);
    const flightX = readTranslateX(nav1.thumbEl.style.transform);
    expect(flightX).toBeGreaterThan(4);
    expect(flightX).toBeLessThan(212);
    nav1.unmount();
    expect(nav1.thumbEl.dataset.moving).toBeUndefined();

    // Fresh remount on 'c' consumes handoff immediately and continues smoothly without snapping.
    rt.advanceTime(150);
    const nav2 = rt.mountNav({ value: 'c', navId: 'main-nav' });
    expect(rt.activeRafCount()).toBe(1);
    expect(nav2.thumbEl.dataset.moving).toBe('true');
    const seededX = readTranslateX(nav2.thumbEl.style.transform);
    expect(Math.abs(seededX - flightX)).toBeLessThan(0.05);
    nav2.unmount();

    // Stale handoff (> 2000ms) expires and snaps directly to target.
    const nav3 = rt.mountNav({ value: 'a', navId: 'stale-nav' });
    nav3.rerender('c');
    nav3.unmount();
    rt.advanceTime(2000);
    const nav4 = rt.mountNav({ value: 'c', navId: 'stale-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(nav4.thumbEl.dataset.moving).toBeUndefined();
    expect(readTranslateX(nav4.thumbEl.style.transform)).toBe(212);
    nav4.unmount();

    // clearLiquidLensHandoffs removes queued entries.
    const nav5 = rt.mountNav({ value: 'a', navId: 'cleared-nav' });
    nav5.rerender('b');
    nav5.unmount();
    rt.clearHandoffs();
    const nav6 = rt.mountNav({ value: 'b', navId: 'cleared-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(nav6.thumbEl.style.transform)).toBe(100);
    nav6.unmount();

    // Handoff to a different target key triggers fresh windup without protruding below minX.
    const nav7 = rt.mountNav({ value: 'a', navId: 'redirect-nav' });
    nav7.rerender('b');
    nav7.unmount();
    const nav8 = rt.mountNav({ value: 'c', navId: 'redirect-nav' });
    expect(rt.activeRafCount()).toBe(1);
    rt.stepFrame(16);
    rt.stepFrame(16);
    expect(readTranslateX(nav8.thumbEl.style.transform), 'redirect handoff windup must stay clamped at minX').toBe(4);
    expect(readScaleX(nav8.thumbEl.style.transform), 'redirect handoff should squash during windup').toBeLessThan(1);
    nav8.unmount();

    // Reduced motion consumes handoff and snaps without animating or setting data-moving.
    rt.setReducedMotion(true);
    const rNav1 = rt.mountNav({ value: 'a', navId: 'rm-nav' });
    rNav1.rerender('c');
    expect(rt.activeRafCount()).toBe(0);
    expect(rNav1.thumbEl.dataset.moving).toBeUndefined();
    expect(readTranslateX(rNav1.thumbEl.style.transform)).toBe(212);
    rNav1.unmount();

    // Seed handoff while motion is enabled, then mount under reduced motion in the same module cache.
    rt.setReducedMotion(false);
    const seedNav = rt.mountNav({ value: 'a', navId: 'rm-shared' });
    seedNav.rerender('c');
    seedNav.unmount();
    rt.setReducedMotion(true);
    const rNav2 = rt.mountNav({ value: 'c', navId: 'rm-shared' });
    expect(rt.activeRafCount()).toBe(0);
    expect(rNav2.thumbEl.dataset.moving).toBeUndefined();
    expect(readTranslateX(rNav2.thumbEl.style.transform)).toBe(212);
    rNav2.unmount();
    // Entry was deleted immediately even under reduced motion, so disabling reduced motion does not replay it.
    rt.setReducedMotion(false);
    const rNav3 = rt.mountNav({ value: 'c', navId: 'rm-shared' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(rNav3.thumbEl.style.transform)).toBe(212);
    rNav3.unmount();

    // Cache caps at 16 entries and evicts oldest entry.
    rt.clearHandoffs();
    for (let i = 0; i < 17; i += 1) {
      const n = rt.mountNav({ value: 'a', navId: `cap-${i}` });
      n.rerender('c');
      n.unmount();
    }
    const evictedNav = rt.mountNav({ value: 'c', navId: 'cap-0' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(evictedNav.thumbEl.style.transform)).toBe(212);
    evictedNav.unmount();

    const newestNav = rt.mountNav({ value: 'c', navId: 'cap-16' });
    expect(rt.activeRafCount()).toBe(1);
    newestNav.unmount();

    rt.clearHandoffs();
    clearLiquidLensHandoffs();
  });

  it('useLiquidLens restores transform synchronously when isLensReady flips false -> true', () => {
    const rt = createLensRuntime();
    let clearedTransform = false;

    const navAuto = rt.mountNav({
      value: 'b',
      onBeforeReadyCommit: (thumbEl) => {
        // Simulate React 19 clearing inline style={{ transform }} when host switches to style={undefined}.
        thumbEl.style.transform = '';
        clearedTransform = true;
      },
    });

    expect(clearedTransform).toBe(true);
    expect(navAuto.readyBeforeLayout).toBe(false);
    expect(navAuto.isLensReady).toBe(true);
    expect(navAuto.thumbEl.style.transform).toBe(
      'translate3d(100.00px, 4.00px, 0) scale(1.0000, 1.0000)',
    );
    expect(navAuto.thumbEl.style.width).toBe('96.00px');
    expect(navAuto.thumbEl.style.height).toBe('32.00px');
    expect(rt.activeRafCount()).toBe(0);
    navAuto.unmount();

    const navDark = rt.mountNav({
      value: 'c',
      onBeforeReadyCommit: (thumbEl) => {
        thumbEl.style.transform = '';
      },
    });

    expect(navDark.thumbEl.style.transform).toBe(
      'translate3d(212.00px, 4.00px, 0) scale(1.0000, 1.0000)',
    );
    expect(navDark.thumbEl.style.width).toBe('100.00px');
    expect(navDark.thumbEl.style.height).toBe('32.00px');
    expect(rt.activeRafCount()).toBe(0);
    navDark.unmount();
  });

  it('useLiquidLens clears navId handoff on settle, disable, and same-fromKey consume', () => {
    const rt = createLensRuntime();
    rt.clearHandoffs();

    // Navigate 'a' -> 'c' and let animation settle completely.
    const nav1 = rt.mountNav({ value: 'a', navId: 'settled-nav' });
    nav1.rerender('c');
    expect(rt.activeRafCount()).toBe(1);
    for (let i = 0; i < 240 && rt.activeRafCount() > 0; i += 1) {
      rt.stepFrame(16);
    }
    expect(rt.activeRafCount()).toBe(0);
    expect(nav1.thumbEl.dataset.moving).toBeUndefined();
    expect(Math.abs(readTranslateX(nav1.thumbEl.style.transform) - 212)).toBeLessThan(0.05);
    nav1.unmount();

    // Remounting well within TTL on 'c' or another key must not consume a stale handoff or start rAF.
    rt.advanceTime(100);
    const nav2 = rt.mountNav({ value: 'c', navId: 'settled-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(nav2.thumbEl.dataset.moving).toBeUndefined();
    expect(readTranslateX(nav2.thumbEl.style.transform)).toBe(212);
    nav2.unmount();

    const nav3 = rt.mountNav({ value: 'b', navId: 'settled-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(nav3.thumbEl.style.transform)).toBe(100);
    nav3.unmount();

    // Disabling mid-flight clears the saved navId handoff so a later mount does not replay.
    const nav4 = rt.mountNav({ value: 'a', navId: 'disabled-nav' });
    nav4.rerender('c');
    expect(rt.activeRafCount()).toBe(1);
    nav4.rerender('c', 'disabled-nav', false);
    expect(rt.activeRafCount()).toBe(0);
    nav4.unmount();
    const nav5 = rt.mountNav({ value: 'c', navId: 'disabled-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(nav5.thumbEl.style.transform)).toBe(212);
    nav5.unmount();

    // Consuming a handoff whose fromKey equals toKey deletes the entry instead of leaving it behind.
    const nav6 = rt.mountNav({ value: 'a', navId: 'same-from-nav' });
    nav6.rerender('c');
    nav6.unmount();
    const nav7 = rt.mountNav({ value: 'a', navId: 'same-from-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(nav7.thumbEl.style.transform)).toBe(4);
    nav7.unmount();
    const nav8 = rt.mountNav({ value: 'c', navId: 'same-from-nav' });
    expect(rt.activeRafCount()).toBe(0);
    expect(readTranslateX(nav8.thumbEl.style.transform)).toBe(212);
    nav8.unmount();

    rt.clearHandoffs();
  });

  it('source guards for use-liquid-lens.ts', () => {
    const hookSrc = readFileSync(join(WEB_ROOT, 'lib/use-liquid-lens.ts'), 'utf8');
    const darkPrefix = 'dark' + ':';
    const bareTextAccent = new RegExp('(?<![\\w-])text-' + 'accent(?![\\w-])');
    const detailsTag = '<' + 'details';

    expect(hookSrc.startsWith("'use client';")).toBe(true);
    expect(hookSrc.includes(darkPrefix)).toBe(false);
    expect(bareTextAccent.test(hookSrc)).toBe(false);
    expect(hookSrc.includes(detailsTag)).toBe(false);

    for (const token of [
      'dataset.glassHydrated',
      'dataset.lensManaged',
      'dataset.lifted',
      'dataset.moving',
      'prefers-reduced-motion',
      'applyGlassOptics',
      'getCrystalGlassAssets',
      'subscribeGlassThemeChange',
      'scaleFactor',
      '--lg-filter',
      '[data-glass-rim]',
      'boundsRef.current',
      'windupDuration',
      'navId?: string;',
      'isLensReady',
      'clearLiquidLensHandoffs',
      'measureActiveLayout',
      'if (rafRef.current !== null) return;',
      'if (!animate || !initializedRef.current || prefersReducedMotion())',
      'const thumbEl = thumbRef.current;',
    ]) {
      expect(hookSrc.includes(token), `use-liquid-lens.ts must include ${token}`).toBe(true);
    }
    for (const forbidden of ['onPointerMove', '--mx', '--my', 'updateGlint', 'triggerSheen', 'dataset.sheening']) {
      expect(hookSrc.includes(forbidden), `use-liquid-lens.ts must not include ${forbidden}`).toBe(false);
    }
  });
});
