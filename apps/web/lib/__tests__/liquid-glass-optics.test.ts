import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CRYSTAL_GLASS_SPEC,
  canUseSvgBackdropRefraction,
  computeRatio6Displacement,
  computeSoftRimAlpha,
  getCrystalGlassAssets,
  resolveDocumentGlassTheme,
  subscribeGlassThemeChange,
} from '@/lib/liquid-glass-optics';

const WEB_ROOT = join(__dirname, '..', '..');

interface FakeNode {
  tagName: string;
  attributes: Map<string, string>;
  childNodes: FakeNode[];
  parentNode: FakeNode | null;
  style: { cssText: string };
  dataset: Record<string, string>;
  ownerDocument: FakeDocument;
  isConnected: boolean;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  appendChild(child: FakeNode): FakeNode;
  removeChild(child: FakeNode): FakeNode;
  querySelector(selector: string): FakeNode | null;
}

interface FakeDocument {
  documentElement: FakeNode;
  body: FakeNode;
  createElement(tag: string): FakeNode & {
    width: number;
    height: number;
    getContext(mode: string): unknown;
    toDataURL(mime: string): string;
  };
  createElementNS(_ns: string, tag: string): FakeNode;
  getElementById(id: string): FakeNode | null;
  querySelector(selector: string): FakeNode | null;
}

function createFakeDom(opts?: {
  initialTheme?: 'light' | 'dark' | 'auto';
  initialThemeTime?: 'light' | 'dark';
  hasAdminShell?: boolean;
}): {
  document: FakeDocument;
  window: {
    devicePixelRatio: number;
    matchMedia: (query: string) => {
      matches: boolean;
      addEventListener: (event: string, cb: () => void) => void;
      removeEventListener: (event: string, cb: () => void) => void;
    };
  };
  MutationObserver: new (cb: () => void) => {
    observe: (target: unknown, init?: MutationObserverInit) => void;
    disconnect: () => void;
  };
  setPrefersDark: (dark: boolean) => void;
  setAdminShell: (present: boolean) => void;
  triggerThemeAttr: (theme: 'light' | 'dark' | 'auto' | undefined) => void;
  triggerThemeTimeAttr: (themeTime: 'light' | 'dark' | undefined) => void;
  getObservedInit: () => MutationObserverInit | null;
  getDefs: () => FakeNode | null;
} {
  const byId = new Map<string, FakeNode>();
  const mqlListeners = new Set<() => void>();
  let prefersDark = false;
  let hasAdminShell = Boolean(opts?.hasAdminShell);
  let lastObservedInit: MutationObserverInit | null = null;

  const makeNode = (tagName: string, ownerDocument: FakeDocument): FakeNode => {
    const node: FakeNode = {
      tagName,
      attributes: new Map<string, string>(),
      childNodes: [],
      parentNode: null,
      style: { cssText: '' },
      dataset: {},
      ownerDocument,
      isConnected: true,
      setAttribute(name, value) {
        this.attributes.set(name, value);
        if (name === 'id') byId.set(value, this);
      },
      getAttribute(name) {
        return this.attributes.get(name) ?? null;
      },
      appendChild(child) {
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx >= 0) this.childNodes.splice(idx, 1);
        const id = child.attributes.get('id');
        if (id && byId.get(id) === child) byId.delete(id);
        child.parentNode = null;
        return child;
      },
      querySelector(selector) {
        if (selector === 'defs') {
          return this.childNodes.find((c) => c.tagName === 'defs') ?? null;
        }
        return null;
      },
    };
    return node;
  };

  const doc = {} as FakeDocument;
  doc.documentElement = makeNode('html', doc);
  if (opts?.initialTheme) doc.documentElement.dataset.theme = opts.initialTheme;
  if (opts?.initialThemeTime) doc.documentElement.dataset.themeTime = opts.initialThemeTime;
  doc.body = makeNode('body', doc);
  const adminShellNode = makeNode('div', doc);
  adminShellNode.setAttribute('data-admin-shell', '');

  doc.createElement = (tag: string) => {
    const node = makeNode(tag, doc) as FakeNode & {
      width: number;
      height: number;
      getContext: (mode: string) => unknown;
      toDataURL: (mime: string) => string;
    };
    node.width = 0;
    node.height = 0;
    node.getContext = (mode: string) => {
      if (mode !== '2d') return null;
      return {
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        putImageData: () => {},
      };
    };
    node.toDataURL = (mime: string) => `data:${mime};base64,QUFB`;
    return node;
  };
  doc.createElementNS = (_ns: string, tag: string) => makeNode(tag, doc);
  doc.getElementById = (id: string) => byId.get(id) ?? null;
  doc.querySelector = (selector: string) => {
    if (selector === 'svg[data-crystal-glass-defs="true"]') {
      return (
        doc.body.childNodes.find(
          (c) => c.tagName === 'svg' && c.getAttribute('data-crystal-glass-defs') === 'true',
        ) ?? null
      );
    }
    if (selector === '[data-admin-shell]') {
      return hasAdminShell ? adminShellNode : null;
    }
    return null;
  };

  const observerCallbacks = new Set<() => void>();
  class FakeMutationObserver {
    private readonly cb: () => void;
    constructor(cb: () => void) {
      this.cb = cb;
    }
    observe(_target: unknown, init?: MutationObserverInit) {
      lastObservedInit = init ?? null;
      observerCallbacks.add(this.cb);
    }
    disconnect() {
      observerCallbacks.delete(this.cb);
    }
  }

  return {
    document: doc,
    window: {
      devicePixelRatio: 2,
      matchMedia: () => ({
        get matches() {
          return prefersDark;
        },
        addEventListener: (_event: string, cb: () => void) => {
          mqlListeners.add(cb);
        },
        removeEventListener: (_event: string, cb: () => void) => {
          mqlListeners.delete(cb);
        },
      }),
    },
    MutationObserver: FakeMutationObserver,
    setPrefersDark: (dark: boolean) => {
      prefersDark = dark;
      for (const cb of mqlListeners) cb();
    },
    setAdminShell: (present: boolean) => {
      hasAdminShell = present;
    },
    triggerThemeAttr: (theme: 'light' | 'dark' | 'auto' | undefined) => {
      if (theme) doc.documentElement.dataset.theme = theme;
      else delete doc.documentElement.dataset.theme;
      for (const cb of observerCallbacks) cb();
    },
    triggerThemeTimeAttr: (themeTime: 'light' | 'dark' | undefined) => {
      if (themeTime) doc.documentElement.dataset.themeTime = themeTime;
      else delete doc.documentElement.dataset.themeTime;
      for (const cb of observerCallbacks) cb();
    },
    getObservedInit: () => lastObservedInit,
    getDefs: () => {
      const svg = doc.querySelector('svg[data-crystal-glass-defs="true"]');
      return svg ? svg.querySelector('defs') : null;
    },
  };
}

function withGlobals(
  overrides: {
    document?: unknown;
    window?: unknown;
    navigator?: unknown;
    MutationObserver?: unknown;
  },
  fn: () => void,
): void {
  for (const [key, value] of Object.entries(overrides)) {
    vi.stubGlobal(key, value);
  }
  try {
    fn();
  } finally {
    vi.unstubAllGlobals();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('liquid-glass-optics', () => {
  it('CRYSTAL_GLASS_SPEC matches Phase 67.2 optical eye Liquid Glass spec (58%, power 3.6, dome 0.055, vGain 1.45, 15% soft rim, 0px blur)', () => {
    expect(CRYSTAL_GLASS_SPEC).toEqual({
      strength: 0.58,
      refractionPower: 3.6,
      domeStrength: 0.055,
      verticalRefractionGain: 1.45,
      edgeAlphaDark: 0.15,
      edgeAlphaLight: 0.18,
      featherPx: 4.2,
      pillPeakPx: 1.7,
      largePeakPx: 2.4,
      pillSigmaScale: 0.68,
      bounceRatio: 0.22,
      blurPx: 0,
    });
  });

  it('computeRatio6Displacement produces zero displacement at center, noticeable mid-pill eye curvature, and steeper rim pull', () => {
    const w = 120;
    const h = 36;
    const r = h / 2;

    const center = computeRatio6Displacement(0, 0, w, h, r);
    expect(center.vx).toBe(0);
    expect(center.vy).toBe(0);
    expect(center.d).toBe(r);

    const mid = computeRatio6Displacement(0, 9, w, h, r);
    const rim = computeRatio6Displacement(0, 16.5, w, h, r);
    const capRim = computeRatio6Displacement(w / 2 - 1.5, 0, w, h, r);
    expect(Math.abs(mid.vy)).toBeGreaterThan(0.5);
    expect(rim.vy).toBeLessThan(0);
    expect(Math.abs(rim.vy)).toBeGreaterThan(Math.abs(mid.vy) * 3);
    expect((Math.abs(rim.vy) / h) / (Math.abs(capRim.vx) / w)).toBeCloseTo(
      CRYSTAL_GLASS_SPEC.verticalRefractionGain,
      6,
    );

    const outside = computeRatio6Displacement(0, 22, w, h, r);
    expect(outside.vx).toBe(0);
    expect(outside.vy).toBe(0);
    expect(outside.d).toBeLessThan(0);
  });

  it('computeSoftRimAlpha peaks near dPeak, favors top-left light over bounce, and stays bounded', () => {
    const opts = {
      edgeMaxAlpha: CRYSTAL_GLASS_SPEC.edgeAlphaLight,
      dPeak: CRYSTAL_GLASS_SPEC.pillPeakPx,
      sigma: CRYSTAL_GLASS_SPEC.featherPx * CRYSTAL_GLASS_SPEC.pillSigmaScale,
    };

    const tlAtPeak = computeSoftRimAlpha(opts.dPeak, -Math.SQRT1_2, -Math.SQRT1_2, 0.5, opts);
    const brAtPeak = computeSoftRimAlpha(opts.dPeak, Math.SQRT1_2, Math.SQRT1_2, 0.5, opts);
    const deepInside = computeSoftRimAlpha(12, -Math.SQRT1_2, -Math.SQRT1_2, 0.5, opts);
    const farOutside = computeSoftRimAlpha(-2, -Math.SQRT1_2, -Math.SQRT1_2, 0.5, opts);

    expect(Math.abs(tlAtPeak - opts.edgeMaxAlpha)).toBeLessThan(0.001);
    expect(Math.abs(brAtPeak - opts.edgeMaxAlpha * CRYSTAL_GLASS_SPEC.bounceRatio)).toBeLessThan(
      0.001,
    );
    expect(tlAtPeak).toBeGreaterThan(brAtPeak * 4);
    expect(deepInside).toBeLessThan(0.01);
    expect(farOutside).toBe(0);
  });

  it('SSR safety: helpers gracefully handle missing window, document, and navigator', () => {
    withGlobals(
      { document: undefined, window: undefined, navigator: undefined },
      () => {
        expect(canUseSvgBackdropRefraction()).toBe(false);
        expect(resolveDocumentGlassTheme()).toBe('light');
        expect(getCrystalGlassAssets(100, 36)).toBeNull();
        const unsub = subscribeGlassThemeChange(() => {});
        expect(typeof unsub).toBe('function');
        unsub();
      },
    );
  });

  it('canUseSvgBackdropRefraction enables SVG only on Chromium desktop', () => {
    const cases: Array<[string, boolean]> = [
      ['Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36', true],
      ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Edg/130.0.0.0 Safari/537.36', true],
      ['Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', false],
      ['Mozilla/5.0 (Macintosh; rv:132.0) Gecko/20100101 Firefox/132.0', false],
      ['Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/130.0.0.0 Mobile Safari/604.1', false],
      ['Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 FxiOS/132.0 Mobile Safari/605.1.15', false],
      ['Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 EdgiOS/130.0.0.0 Mobile Safari/605.1.15', false],
    ];

    for (const [userAgent, expected] of cases) {
      withGlobals({ navigator: { userAgent } }, () => {
        expect(canUseSvgBackdropRefraction(), userAgent).toBe(expected);
      });
    }
  });

  it('getCrystalGlassAssets builds exactly 2 SVG primitives on Chromium, quantizes 4x2, and caps cache at 64', () => {
    const fake = createFakeDom({ initialTheme: 'light' });
    withGlobals(
      {
        document: fake.document,
        window: fake.window,
        navigator: {
          userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
        },
        MutationObserver: fake.MutationObserver,
      },
      () => {
        const first = getCrystalGlassAssets(100, 36);
        expect(first).not.toBeNull();
        expect(first?.filterUrl ?? '').toMatch(/^url\(#lg-c6-100x36-\d+\)$/);
        expect(first?.rimUrl).toMatch(/^url\(data:image\/png;base64,/);

        // 4px x 2px quantization hits cache for nearby dimensions.
        const quantizedHit = getCrystalGlassAssets(101, 35.4);
        expect(quantizedHit).toBe(first);

        const svg = fake.document.querySelector('svg[data-crystal-glass-defs="true"]');
        expect(svg).not.toBeNull();
        expect(svg?.style.cssText.includes('display:none')).toBe(false);
        expect(svg?.style.cssText.includes('display: none')).toBe(false);
        expect(svg?.style.cssText.includes('position:fixed')).toBe(true);

        const defs = fake.getDefs();
        expect(defs).not.toBeNull();
        expect(defs?.childNodes.length).toBe(1);
        const filterNode = defs?.childNodes[0];
        expect(filterNode?.childNodes.length).toBe(2);
        expect(filterNode?.childNodes[0]?.tagName).toBe('feImage');
        expect(filterNode?.childNodes[1]?.tagName).toBe('feDisplacementMap');

        for (let i = 0; i < 80; i += 1) {
          getCrystalGlassAssets(40 + i * 4, 36);
        }
        expect(defs?.childNodes.length).toBe(64);
      },
    );
  });

  it('getCrystalGlassAssets skips SVG filter on Safari while still returning soft rimUrl', () => {
    const fake = createFakeDom({ initialTheme: 'dark' });
    withGlobals(
      {
        document: fake.document,
        window: fake.window,
        navigator: {
          userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
        },
        MutationObserver: fake.MutationObserver,
      },
      () => {
        const assets = getCrystalGlassAssets(100, 36);
        expect(assets).not.toBeNull();
        expect(assets?.filterUrl).toBeNull();
        expect(assets?.rimUrl).toMatch(/^url\(data:image\/png;base64,/);
        expect(fake.getDefs()).toBeNull();
      },
    );
  });

  it('resolveDocumentGlassTheme follows leo_web theme contract (dark, auto + data-theme-time, [data-admin-shell] OS dark, storefront default light)', () => {
    const fake = createFakeDom();
    withGlobals(
      {
        document: fake.document,
        window: fake.window,
        MutationObserver: fake.MutationObserver,
      },
      () => {
        // Storefront (no data-theme, no [data-admin-shell]): always light even when OS is dark.
        expect(resolveDocumentGlassTheme()).toBe('light');
        fake.setPrefersDark(true);
        expect(resolveDocumentGlassTheme()).toBe('light');

        // Admin shell (no data-theme, [data-admin-shell] present): follows OS dark mode.
        fake.setAdminShell(true);
        expect(resolveDocumentGlassTheme()).toBe('dark');
        fake.setPrefersDark(false);
        expect(resolveDocumentGlassTheme()).toBe('light');

        // Explicit data-theme="light" overrides both OS dark and [data-admin-shell] and data-theme-time.
        fake.setPrefersDark(true);
        fake.triggerThemeAttr('light');
        fake.triggerThemeTimeAttr('dark');
        expect(resolveDocumentGlassTheme()).toBe('light');

        // Explicit data-theme="dark" stays dark even with OS light and no admin shell.
        fake.setAdminShell(false);
        fake.setPrefersDark(false);
        fake.triggerThemeTimeAttr(undefined);
        fake.triggerThemeAttr('dark');
        expect(resolveDocumentGlassTheme()).toBe('dark');

        // data-theme="auto": dark on OS dark OR data-theme-time="dark", otherwise light.
        fake.triggerThemeAttr('auto');
        expect(resolveDocumentGlassTheme()).toBe('light');

        fake.triggerThemeTimeAttr('dark');
        expect(resolveDocumentGlassTheme()).toBe('dark');

        fake.triggerThemeTimeAttr('light');
        expect(resolveDocumentGlassTheme()).toBe('light');

        fake.setPrefersDark(true);
        expect(resolveDocumentGlassTheme()).toBe('dark');
      },
    );
  });

  it('subscribeGlassThemeChange observes data-theme, data-theme-time, and prefers-color-scheme updates', () => {
    const fake = createFakeDom({ initialTheme: 'auto' });
    withGlobals(
      {
        document: fake.document,
        window: fake.window,
        MutationObserver: fake.MutationObserver,
      },
      () => {
        let hits = 0;
        const unsub = subscribeGlassThemeChange(() => {
          hits += 1;
        });

        expect(fake.getObservedInit()).toEqual({
          attributes: true,
          attributeFilter: ['data-theme', 'data-theme-time'],
        });
        expect(resolveDocumentGlassTheme()).toBe('light');

        fake.setPrefersDark(true);
        expect(resolveDocumentGlassTheme()).toBe('dark');
        expect(hits).toBe(1);

        fake.setPrefersDark(false);
        expect(resolveDocumentGlassTheme()).toBe('light');
        expect(hits).toBe(2);

        fake.triggerThemeTimeAttr('dark');
        expect(resolveDocumentGlassTheme()).toBe('dark');
        expect(hits).toBe(3);

        fake.triggerThemeAttr('light');
        expect(resolveDocumentGlassTheme()).toBe('light');
        expect(hits).toBe(4);

        unsub();
        fake.triggerThemeAttr('dark');
        fake.triggerThemeTimeAttr('light');
        fake.setPrefersDark(true);
        expect(hits).toBe(4);
      },
    );
  });

  it('source guards for liquid-glass-optics.ts enforce Phase 67.1 contract and leo_web theme hooks', () => {
    const src = readFileSync(join(WEB_ROOT, 'lib/liquid-glass-optics.ts'), 'utf8');
    expect(src.startsWith("'use client';")).toBe(true);
    expect(src.includes('display: none')).toBe(false);
    expect(src.includes('display:none')).toBe(false);
    expect(src.includes("attributeFilter: ['data-theme', 'data-theme-time']")).toBe(true);
    expect(src.includes('[data-admin-shell]')).toBe(true);
    expect(src.includes('MAX_CACHE_ENTRIES = 64')).toBe(true);
    expect(src.includes('feImage')).toBe(true);
    expect(src.includes('feDisplacementMap')).toBe(true);
  });

  it('globals.css enforces Crystal Liquid Glass tokens with zero blur and zero hard white strips', () => {
    const css = readFileSync(join(WEB_ROOT, 'app/globals.css'), 'utf8');
    expect(css.includes('--glass-thumb-rim:')).toBe(false);
    expect(css.includes('--glass-thumb-glint:')).toBe(false);
    expect(css.includes('--glass-sheen-bg:')).toBe(false);
    expect(css.includes('.analytics-glass-thumb::before')).toBe(false);
    expect(css.includes('.analytics-glass-thumb::after')).toBe(false);
    expect(css.includes('.analytics-glass-track::before')).toBe(false);
    expect(css.includes('.analytics-theme-thumb::before')).toBe(false);
    expect(css.includes('.analytics-theme-thumb::after')).toBe(false);
    expect(css.includes('.analytics-theme-capsule::before')).toBe(false);
    expect(css.includes('.analytics-glass-sheen')).toBe(false);
    expect(css.includes('inset 0 2px 3px')).toBe(false);
    expect(css.includes('inset 0 2px 4px')).toBe(false);
    expect(css.includes('blur(18px)')).toBe(false);
    expect(css.includes('blur(20px)')).toBe(false);
    expect(css.includes('blur(22px)')).toBe(false);
    expect(css.includes('blur(26px)')).toBe(false);
    expect(css.includes('var(--lg-filter, none)')).toBe(false);
    expect(css.includes('backdrop-filter: var(--lg-filter, contrast(1)) var(--glass-thumb-filter);')).toBe(
      true,
    );
    expect(css.includes('.analytics-glass-rim')).toBe(true);
  });
});
