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

interface CapturedImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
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
  getLastCreatedImageData: () => CapturedImageData | null;
  getLastPutImageData: () => CapturedImageData | null;
} {
  const byId = new Map<string, FakeNode>();
  const mqlListeners = new Set<() => void>();
  let prefersDark = false;
  let hasAdminShell = Boolean(opts?.hasAdminShell);
  let lastObservedInit: MutationObserverInit | null = null;
  let lastCreatedImageData: CapturedImageData | null = null;
  let lastPutImageData: CapturedImageData | null = null;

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
        createImageData: (w: number, h: number) => {
          const imageData: CapturedImageData = {
            width: w,
            height: h,
            data: new Uint8ClampedArray(w * h * 4),
          };
          lastCreatedImageData = imageData;
          return imageData;
        },
        putImageData: (imageData: CapturedImageData) => {
          lastPutImageData = imageData;
        },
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
    getLastCreatedImageData: () => lastCreatedImageData,
    getLastPutImageData: () => lastPutImageData,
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

function stripCssComments(rawCss: string): string {
  return rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractCssBlock(
  css: string,
  startMarker: string,
  fromIndex = 0,
): { header: string; block: string; endIndex: number } {
  const start = css.indexOf(startMarker, fromIndex);
  expect(start, `CSS marker not found: ${startMarker}`).toBeGreaterThanOrEqual(0);
  const openBrace = css.indexOf('{', start);
  expect(openBrace, `Opening brace not found after: ${startMarker}`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = openBrace; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return {
          header: css.slice(start, openBrace),
          block: css.slice(openBrace + 1, i),
          endIndex: i + 1,
        };
      }
    }
  }
  throw new Error(`Unclosed CSS block for marker: ${startMarker}`);
}

function findCssBlockContaining(
  css: string,
  outerMarker: string,
  innerSelector: string,
): { header: string; block: string } {
  let fromIndex = 0;
  while (fromIndex < css.length) {
    const start = css.indexOf(outerMarker, fromIndex);
    if (start < 0) break;
    const outer = extractCssBlock(css, outerMarker, start);
    const match = extractCssRules(outer.block).find((rule) => rule.header === innerSelector);
    if (match) {
      return { header: match.header, block: match.body };
    }
    fromIndex = outer.endIndex;
  }
  throw new Error(`CSS block ${outerMarker} containing rule ${innerSelector} not found`);
}

function extractCssRules(block: string): Array<{ header: string; body: string }> {
  const rules: Array<{ header: string; body: string }> = [];
  let cursor = 0;
  while (cursor < block.length) {
    const openBrace = block.indexOf('{', cursor);
    if (openBrace < 0) break;
    let depth = 0;
    let closeBrace = -1;
    for (let i = openBrace; i < block.length; i += 1) {
      if (block[i] === '{') depth += 1;
      else if (block[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          closeBrace = i;
          break;
        }
      }
    }
    if (closeBrace < 0) {
      throw new Error(`Unclosed nested CSS rule starting at offset ${openBrace}`);
    }
    rules.push({
      header: block.slice(cursor, openBrace).trim(),
      body: block.slice(openBrace + 1, closeBrace),
    });
    cursor = closeBrace + 1;
  }
  return rules;
}

describe('liquid-glass-optics', () => {
  it('CRYSTAL_GLASS_SPEC matches Phase 67.3 optical eye Liquid Glass spec (50%, power 4.0, dome 0.024, vGain 1.35, 15% soft rim, 0px blur)', () => {
    expect(CRYSTAL_GLASS_SPEC).toEqual({
      strength: 0.5,
      refractionPower: 4.0,
      domeStrength: 0.024,
      verticalRefractionGain: 1.35,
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
    expect(Math.abs(rim.vy)).toBeGreaterThan(Math.abs(mid.vy) * 5);
    expect(Math.abs(rim.vy)).toBeCloseTo(Math.abs(capRim.vx), 6);

    const outside = computeRatio6Displacement(0, 22, w, h, r);
    expect(outside.vx).toBe(0);
    expect(outside.vy).toBe(0);
    expect(outside.d).toBeLessThan(0);
  });

  it('computeRatio6Displacement uses pill surface normal scaled by thickness on wide pills', () => {
    const wide = computeRatio6Displacement(-20, 5, 280, 32, 16);
    expect(wide.vx).toBe(0);
    expect(Math.abs(wide.vy)).toBeLessThan(0.3);

    const wideEnd = computeRatio6Displacement(280 / 2 - 1.5, 0, 280, 32, 16);
    expect(wideEnd.vx).toBeLessThan(0);
    expect(Math.abs(wideEnd.vx)).toBeGreaterThan(2.5);
    expect(Math.abs(wideEnd.vx)).toBeLessThan(5);

    const compactEnd = computeRatio6Displacement(112 / 2 - 1.5, 0, 112, 30, 15);
    expect(compactEnd.vx).toBeLessThan(0);
    expect(Math.abs(compactEnd.vx)).toBeGreaterThan(2.5);
    expect(Math.abs(compactEnd.vx)).toBeLessThan(5);

    const centerline = computeRatio6Displacement(-20, 0, 280, 32, 16);
    expect(centerline.vx).toBe(0);
    expect(centerline.vy).toBe(0);
    expect(Object.is(centerline.vx, -0)).toBe(false);
    expect(Object.is(centerline.vy, -0)).toBe(false);
    expect(Number.isNaN(centerline.vx)).toBe(false);
    expect(Number.isNaN(centerline.vy)).toBe(false);

    const corner = computeRatio6Displacement(280 / 2 - 4, 12, 280, 32, 16);
    expect(corner.vx).toBeLessThan(0);
    expect(corner.vy).toBeLessThan(0);

    const tallCenter = computeRatio6Displacement(0, 0, 30, 100, 15);
    expect(tallCenter.vx).toBe(0);
    expect(tallCenter.vy).toBe(0);
    const tallBottom = computeRatio6Displacement(0, 100 / 2 - 1.5, 30, 100, 15);
    const tallSide = computeRatio6Displacement(30 / 2 - 1.5, 0, 30, 100, 15);
    expect(Number.isFinite(tallBottom.vy)).toBe(true);
    expect(tallBottom.vy).toBeLessThan(0);
    expect(Number.isFinite(tallSide.vx)).toBe(true);
    expect(tallSide.vx).toBeLessThan(0);
    expect(Number.isNaN(tallBottom.vx)).toBe(false);
    expect(Number.isNaN(tallSide.vy)).toBe(false);

    const d05 = computeRatio6Displacement(0, 17.5, 120, 36, 18);
    const dm05 = computeRatio6Displacement(0, 18.5, 120, 36, 18);
    const dm20 = computeRatio6Displacement(0, 20.0, 120, 36, 18);
    const dm30 = computeRatio6Displacement(0, 21.0, 120, 36, 18);
    expect(d05.d).toBe(0.5);
    expect(dm05.d).toBe(-0.5);
    expect(dm20.d).toBe(-2.0);
    expect(d05.vy).toBeLessThan(dm05.vy);
    expect(dm05.vy).toBeLessThan(0);
    expect(dm20.vx).toBe(0);
    expect(dm20.vy).toBe(0);
    expect(dm30.vx).toBe(0);
    expect(dm30.vy).toBe(0);

    // Edge cases: sharp rect (r = 0), over-clamped radius (r > minHalf), min quantized pill, strength = 0.
    const sharpEdge = computeRatio6Displacement(10, 16.5, 120, 36, 0);
    const overRounded = computeRatio6Displacement(0, 16.5, 120, 36, 999);
    const normalEdge = computeRatio6Displacement(0, 16.5, 120, 36, 18);
    expect(sharpEdge.vx).toBe(0);
    expect(sharpEdge.vy).toBeCloseTo(normalEdge.vy, 6);
    expect(overRounded.vy).toBeCloseTo(normalEdge.vy, 6);

    const tinyCenter = computeRatio6Displacement(0, 0, 28, 24, 12);
    const tinyRim = computeRatio6Displacement(0, 10.5, 28, 24, 12);
    expect(tinyCenter.vx).toBe(0);
    expect(tinyCenter.vy).toBe(0);
    expect(Number.isFinite(tinyRim.vy)).toBe(true);
    expect(tinyRim.vy).toBeLessThan(0);

    const zeroStrength = computeRatio6Displacement(0, 16.5, 120, 36, 18, 0);
    expect(zeroStrength.vx).toBe(0);
    expect(zeroStrength.vy).toBe(0);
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

        const pill = getCrystalGlassAssets(112, 30);
        expect(pill?.filterUrl).toBeTruthy();
        const disp = fake.getLastPutImageData();
        expect(disp).not.toBeNull();
        expect(fake.getLastCreatedImageData()).toBe(disp);
        if (!disp) {
          throw new Error('expected displacement ImageData buffer to be captured');
        }
        expect(disp.width).toBe(112);
        expect(disp.height).toBe(30);

        const centerOffset = (15 * disp.width + 56) * 4;
        expect(disp.data[centerOffset]).toBe(128);
        expect(disp.data[centerOffset + 1]).toBe(128);

        const leftRimOffset = (15 * disp.width + 1) * 4;
        const rightRimOffset = (15 * disp.width + (disp.width - 2)) * 4;
        const topRimOffset = (1 * disp.width + 56) * 4;
        const bottomRimOffset = ((disp.height - 2) * disp.width + 56) * 4;
        expect(disp.data[leftRimOffset]).toBeGreaterThan(128);
        expect(disp.data[rightRimOffset]).toBeLessThan(128);
        expect(disp.data[topRimOffset + 1]).toBeGreaterThan(128);
        expect(disp.data[bottomRimOffset + 1]).toBeLessThan(128);

        for (let p = 0; p < disp.data.length; p += 4) {
          expect(disp.data[p + 2]).toBe(128);
          expect(disp.data[p + 3]).toBe(255);
        }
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
    const rawCss = readFileSync(join(WEB_ROOT, 'app/globals.css'), 'utf8');
    const css = stripCssComments(rawCss);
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
    expect(css.includes('saturate(1.36)')).toBe(false);
    expect(css.includes('saturate(1.42)')).toBe(false);
    expect(css.includes('blur(18px)')).toBe(false);
    expect(css.includes('blur(20px)')).toBe(false);
    expect(css.includes('blur(22px)')).toBe(false);
    expect(css.includes('blur(26px)')).toBe(false);
    expect(css.includes('var(--lg-filter, none)')).toBe(false);
    expect(css.includes('backdrop-filter: var(--lg-filter, contrast(1)) var(--glass-thumb-filter);')).toBe(
      true,
    );
    expect(css.includes('.analytics-glass-rim')).toBe(true);

    const lightRoot = extractCssBlock(css, ':root {');
    const darkMediaAdminBlock = findCssBlockContaining(
      css,
      '@media (prefers-color-scheme: dark)',
      'html:has([data-admin-shell])',
    );
    const darkMediaAutoBlock = findCssBlockContaining(
      css,
      '@media (prefers-color-scheme: dark)',
      'html[data-theme="auto"]',
    );
    const darkAttrBlock = extractCssBlock(css, 'html[data-theme="dark"],');
    expect(darkAttrBlock.header).toContain('html[data-theme="auto"][data-theme-time="dark"]');
    const lightAttrBlock = extractCssBlock(css, 'html[data-theme="light"],');
    expect(lightAttrBlock.header).toContain('html[data-theme="light"]:has([data-admin-shell])');

    for (const [name, block] of [
      [':root', lightRoot.block],
      ['@media (prefers-color-scheme: dark) html:has([data-admin-shell])', darkMediaAdminBlock.block],
      ['@media (prefers-color-scheme: dark) html[data-theme="auto"]', darkMediaAutoBlock.block],
      ['html[data-theme="dark"], html[data-theme="auto"][data-theme-time="dark"]', darkAttrBlock.block],
      ['html[data-theme="light"], html[data-theme="light"]:has([data-admin-shell])', lightAttrBlock.block],
    ] as const) {
      expect(block.includes('--sidebar-active-bg:'), `${name} missing --sidebar-active-bg`).toBe(
        true,
      );
      expect(
        block.includes('--sidebar-active-shadow:'),
        `${name} missing --sidebar-active-shadow`,
      ).toBe(true);
      expect(
        block.includes('--glass-thumb-filter: saturate(1.32) contrast(1.05) brightness(1.05);'),
        `${name} missing --glass-thumb-filter`,
      ).toBe(true);
      expect(
        block.includes(
          '--glass-thumb-filter-lifted: saturate(1.38) contrast(1.06) brightness(1.06);',
        ),
        `${name} missing --glass-thumb-filter-lifted`,
      ).toBe(true);
    }

    const activeSelectorIdx = css.indexOf(".analytics-sidebar-nav-item[data-active='true'],");
    expect(activeSelectorIdx).toBeGreaterThanOrEqual(0);
    const activeRule = extractCssBlock(
      css,
      ".analytics-sidebar-nav-item[data-active='true'],",
      activeSelectorIdx,
    );
    expect(activeRule.header).toContain(".analytics-sidebar-nav-item[data-active='true']:hover");
    expect(activeRule.block).toContain('background: var(--sidebar-active-bg);');
    expect(activeRule.block).toContain('--tw-shadow: var(--sidebar-active-shadow);');
    expect(activeRule.block).toContain('--tw-ring-offset-shadow');
    expect(activeRule.block).toContain('--tw-ring-shadow');
    expect(activeRule.block).toContain('--tw-shadow');

    let reducedMotionMatched = false;
    let searchFrom = activeSelectorIdx;
    while (searchFrom < css.length) {
      const mediaIdx = css.indexOf('@media (prefers-reduced-motion: reduce)', searchFrom);
      if (mediaIdx < 0) break;
      const reducedMedia = extractCssBlock(
        css,
        '@media (prefers-reduced-motion: reduce)',
        mediaIdx,
      );
      const rules = extractCssRules(reducedMedia.block);
      if (
        rules.some(
          (rule) =>
            rule.header.includes(".analytics-sidebar-nav-item[data-active='true']") &&
            rule.body.includes('transform: none;'),
        )
      ) {
        reducedMotionMatched = true;
        break;
      }
      searchFrom = reducedMedia.endIndex;
    }
    expect(
      reducedMotionMatched,
      "prefers-reduced-motion must reset transform: none on .analytics-sidebar-nav-item[data-active='true']",
    ).toBe(true);

    const appShared = readFileSync(
      join(WEB_ROOT, 'components/admin/shell/app-shared.tsx'),
      'utf8',
    );
    expect(appShared).toContain('analytics-sidebar-nav-item');
    expect(appShared).not.toContain('data-[active=true]:bg-sidebar-accent');

    const navGroup = readFileSync(
      join(WEB_ROOT, 'components/admin/shell/nav-group.tsx'),
      'utf8',
    );
    expect(navGroup).toContain('analytics-sidebar-nav-item');
    expect(navGroup).toContain('translate-x-0');
    expect(navGroup).toContain('-mx-1 px-1');
    expect(navGroup).toContain('py-0.5');
  });

  it('Phase 69: Variant B depth buttons and L1→L2 sidebar expand pocket CSS & nav-group contract', () => {
    const rawCss = readFileSync(join(WEB_ROOT, 'app/globals.css'), 'utf8');
    const css = stripCssComments(rawCss);

    // 1. All 5 leo_web theme blocks declare all 19 Phase 69 tokens with zero forbidden inset shadows
    const lightRoot = extractCssBlock(css, ':root {');
    const darkMediaAdminBlock = findCssBlockContaining(
      css,
      '@media (prefers-color-scheme: dark)',
      'html:has([data-admin-shell])',
    );
    const darkMediaAutoBlock = findCssBlockContaining(
      css,
      '@media (prefers-color-scheme: dark)',
      'html[data-theme="auto"]',
    );
    const darkAttrBlock = extractCssBlock(css, 'html[data-theme="dark"],');
    expect(darkAttrBlock.header).toContain('html[data-theme="auto"][data-theme-time="dark"]');
    const lightAttrBlock = extractCssBlock(css, 'html[data-theme="light"],');
    expect(lightAttrBlock.header).toContain('html[data-theme="light"]:has([data-admin-shell])');

    const requiredTokens = [
      '--sidebar-l2-bg:',
      '--sidebar-l2-shadow:',
      '--sidebar-l2-open-bg:',
      '--sidebar-l2-open-shadow:',
      '--depth-btn-bg:',
      '--depth-btn-hover-bg:',
      '--depth-btn-shadow:',
      '--depth-btn-active-shadow:',
      '--depth-primary-bg:',
      '--depth-primary-hover-bg:',
      '--depth-primary-pressed-bg:',
      '--depth-primary-shadow:',
      '--depth-primary-pressed-shadow:',
      '--depth-danger-bg:',
      '--depth-danger-hover-bg:',
      '--depth-danger-pressed-bg:',
      '--depth-danger-fg:',
      '--depth-danger-shadow:',
      '--depth-danger-pressed-shadow:',
    ] as const;

    expect(css.includes('inset 0 2px 3px')).toBe(false);
    expect(css.includes('inset 0 2px 4px')).toBe(false);

    for (const [name, block] of [
      [':root', lightRoot.block],
      ['@media (prefers-color-scheme: dark) html:has([data-admin-shell])', darkMediaAdminBlock.block],
      ['@media (prefers-color-scheme: dark) html[data-theme="auto"]', darkMediaAutoBlock.block],
      ['html[data-theme="dark"], html[data-theme="auto"][data-theme-time="dark"]', darkAttrBlock.block],
      ['html[data-theme="light"], html[data-theme="light"]:has([data-admin-shell])', lightAttrBlock.block],
    ] as const) {
      for (const token of requiredTokens) {
        expect(block.includes(token), `${name} missing ${token}`).toBe(true);
      }
      const activeShadowLine = block.match(/--depth-btn-active-shadow:[^;]+;/)?.[0] ?? '';
      expect(
        activeShadowLine.includes('inset 0 2px 3px'),
        `${name} --depth-btn-active-shadow must not use inset 0 2px 3px`,
      ).toBe(false);
      expect(
        activeShadowLine.includes('inset 0 2px 4px'),
        `${name} --depth-btn-active-shadow must not use inset 0 2px 4px`,
      ).toBe(false);
    }

    // 2. Depth buttons and active L2 sidebar expand rules compose Tailwind ring shadows
    const composedSelectors = [
      ".analytics-depth-btn-surface:not([data-depth-tint='true']) {",
      ".analytics-depth-btn-surface[data-depth-active='true']:not([data-depth-tint='true']),",
      '.analytics-depth-btn-primary {',
      '.analytics-depth-btn-destructive {',
      ".analytics-sidebar-expand[data-parent-active='true'] {",
      ".analytics-sidebar-expand[data-parent-active='true']:is(:active, [aria-expanded='true']) {",
    ] as const;

    for (const marker of composedSelectors) {
      const rule = extractCssBlock(css, marker).block;
      expect(rule, `${marker} must compose --tw-ring-offset-shadow`).toContain(
        '--tw-ring-offset-shadow',
      );
      expect(rule, `${marker} must compose --tw-ring-shadow`).toContain('--tw-ring-shadow');
      expect(rule, `${marker} must compose --tw-shadow`).toContain('--tw-shadow');
      expect(rule, `${marker} must declare box-shadow`).toContain('box-shadow:');
    }

    // Slice depthSection from .analytics-depth-btn through the end of its standalone
    // @media (prefers-reduced-motion: reduce) block (leo_web has no .analytics-scroll-fade).
    const depthSectionIdx = css.indexOf('.analytics-depth-btn {');
    expect(depthSectionIdx, 'missing .analytics-depth-btn section in globals.css').toBeGreaterThanOrEqual(
      0,
    );
    const controlHoverIdx = css.indexOf('.analytics-control:hover');
    expect(
      depthSectionIdx,
      '.analytics-depth-btn section must appear after .analytics-control:hover',
    ).toBeGreaterThan(controlHoverIdx);

    let depthReducedMotion: { header: string; block: string; endIndex: number } | null = null;
    let depthMediaCursor = depthSectionIdx;
    while (depthMediaCursor < css.length) {
      const mediaIdx = css.indexOf('@media (prefers-reduced-motion: reduce)', depthMediaCursor);
      if (mediaIdx < 0) break;
      const extracted = extractCssBlock(
        css,
        '@media (prefers-reduced-motion: reduce)',
        mediaIdx,
      );
      if (extracted.block.includes('.analytics-depth-btn > *')) {
        depthReducedMotion = extracted;
        break;
      }
      depthMediaCursor = extracted.endIndex;
    }
    expect(
      depthReducedMotion,
      'globals.css must include a standalone @media (prefers-reduced-motion: reduce) block for .analytics-depth-btn > *',
    ).not.toBeNull();

    const depthSection = css.slice(depthSectionIdx, depthReducedMotion!.endIndex);
    const depthShadowBlocks = [...depthSection.matchAll(/([^{}]+)\{([^{}]*box-shadow:[^{}]*)\}/g)];
    expect(
      depthShadowBlocks.length,
      `expected >= 9 depth button shadow blocks, got ${depthShadowBlocks.length}`,
    ).toBeGreaterThanOrEqual(9);
    for (const [, selector, body] of depthShadowBlocks) {
      const label = selector.trim();
      expect(body, `${label} must preserve --tw-ring-offset-shadow`).toContain(
        '--tw-ring-offset-shadow',
      );
      expect(body, `${label} must preserve --tw-ring-shadow`).toContain('--tw-ring-shadow');
      expect(body, `${label} must compose --tw-shadow`).toContain('--tw-shadow');
    }

    // 2b. Zero double border on non-tinted depth buttons, tint opt-out on surface rules,
    //     and active highlight via --depth-btn-active-shadow.
    const transparentBorderRule = extractCssBlock(
      css,
      ".analytics-depth-btn:not([data-depth-tint='true']),",
    );
    expect(transparentBorderRule.header).toContain(".analytics-depth-btn:not([data-depth-tint='true'])");
    expect(transparentBorderRule.header).toContain(
      ".analytics-depth-btn:not([data-depth-tint='true']):hover",
    );
    expect(transparentBorderRule.header).toContain(
      ".group:hover .analytics-depth-btn-grouped:not([data-depth-tint='true'])",
    );
    expect(transparentBorderRule.header.includes(':not(.analytics-entry)')).toBe(false);
    expect(transparentBorderRule.block).toContain('border-color: transparent;');

    const surfaceBlocks = depthShadowBlocks.filter(([, sel]) =>
      sel.includes('.analytics-depth-btn-surface'),
    );
    expect(
      surfaceBlocks.length,
      `expected >= 4 .analytics-depth-btn-surface shadow blocks, got ${surfaceBlocks.length}`,
    ).toBeGreaterThanOrEqual(4);
    for (const [, selector] of surfaceBlocks) {
      expect(
        selector,
        `.analytics-depth-btn-surface rule must opt out semantic tints: ${selector.trim()}`,
      ).toContain(":not([data-depth-tint='true'])");
    }

    const activeDepthRule = extractCssBlock(
      css,
      ".analytics-depth-btn-surface[data-depth-active='true']:not([data-depth-tint='true']),",
    ).block;
    expect(activeDepthRule).toContain('var(--sidebar-active-bg)');
    expect(activeDepthRule).toContain('var(--depth-btn-active-shadow)');

    // 2c. Sidebar expand button preserves all 5 transitions when animated
    const sidebarExpandAnimatedRule = extractCssBlock(
      css,
      "[data-sidebar-animated='true'] .sidebar-label-fade.analytics-sidebar-expand {",
    ).block;
    for (const prop of ['opacity', 'transform', 'background-color', 'color', 'box-shadow']) {
      expect(
        sidebarExpandAnimatedRule,
        `animated .sidebar-label-fade.analytics-sidebar-expand must preserve ${prop} transition`,
      ).toContain(prop);
    }

    // 3. No upward hover -1px jump on .analytics-depth-btn, preserve rotate-180 on > *,
    //    and standalone reduced-motion block resets --tw-translate-y: 0px without transform: none.
    const noJumpRule = extractCssBlock(css, '.analytics-depth-btn:hover,');
    expect(noJumpRule.header).toContain('.analytics-control.analytics-depth-btn:hover');
    expect(noJumpRule.header).toContain('.analytics-control.analytics-depth-btn:active');
    expect(noJumpRule.block).toContain('transform: none;');
    expect(
      /translateY\s*\(\s*-/.test(depthSection),
      '.analytics-depth-btn rules must not apply negative translateY upward jump',
    ).toBe(false);

    const depthPressChildrenRule = extractCssBlock(
      css,
      `.analytics-depth-btn:is(:active, [data-state='open'], [aria-expanded='true']):not(:disabled):not([aria-disabled="true"]) > *`,
    ).block;
    expect(depthPressChildrenRule).toContain('--tw-translate-y: 0.5px;');
    expect(depthPressChildrenRule).toContain('rotate(var(--tw-rotate, 0))');

    const depthReducedMotionBlock = depthReducedMotion!.block;
    expect(depthReducedMotionBlock).toContain('--tw-translate-y: 0px;');
    expect(depthReducedMotionBlock).toContain('transition: none;');
    expect(
      depthReducedMotionBlock.includes('transform: none;'),
      'standalone depth prefers-reduced-motion block must not wipe transform: none (preserves rotate-180)',
    ).toBe(false);

    const reducedMotionBlocks: string[] = [];
    let cursor = 0;
    while (cursor < css.length) {
      const idx = css.indexOf('@media (prefers-reduced-motion: reduce)', cursor);
      if (idx < 0) break;
      const extracted = extractCssBlock(css, '@media (prefers-reduced-motion: reduce)', idx);
      reducedMotionBlocks.push(extracted.block);
      cursor = extracted.endIndex;
    }
    const combinedReducedMotion = reducedMotionBlocks.join('\n');
    expect(combinedReducedMotion).toContain('.analytics-sidebar-expand > svg');
    expect(combinedReducedMotion).toContain('--tw-translate-y: 0px;');
    expect(combinedReducedMotion).toContain('transition: none;');

    // 4. components/admin/shell/nav-group.tsx sets analytics-sidebar-expand + data-parent-active;
    //    globals.css applies --sidebar-l2-* ONLY under [data-parent-active='true'] and uses
    //    --sh-sidebar-accent on inactive hover.
    const navGroup = readFileSync(
      join(WEB_ROOT, 'components/admin/shell/nav-group.tsx'),
      'utf8',
    );
    const expandButtonMatch = navGroup.match(/<button\b[^>]*data-sidebar-expand[^>]*>/);
    expect(
      expandButtonMatch,
      'components/admin/shell/nav-group.tsx must render <button> with data-sidebar-expand',
    ).not.toBeNull();
    const expandButtonTag = expandButtonMatch![0];
    expect(expandButtonTag).toContain('analytics-sidebar-expand');
    expect(expandButtonTag).toContain('data-parent-active=');

    const expandInactiveRule = extractCssBlock(
      css,
      ".analytics-sidebar-expand[data-parent-active='false'] {",
    ).block;
    expect(expandInactiveRule).toContain('background: transparent;');
    expect(expandInactiveRule.includes('--sidebar-l2-bg')).toBe(false);
    expect(expandInactiveRule.includes('--sidebar-l2-shadow')).toBe(false);

    const expandInactiveHover = extractCssBlock(
      css,
      ".analytics-sidebar-expand[data-parent-active='false']:hover",
    ).block;
    expect(expandInactiveHover).toContain('--sh-sidebar-accent');
    expect(expandInactiveHover.includes('var(--sidebar-accent)')).toBe(false);
    expect(expandInactiveHover.includes('--sidebar-l2-bg')).toBe(false);
    expect(expandInactiveHover.includes('--sidebar-l2-shadow')).toBe(false);

    const expandActiveRule = extractCssBlock(
      css,
      ".analytics-sidebar-expand[data-parent-active='true'] {",
    ).block;
    expect(expandActiveRule).toContain('var(--sidebar-l2-bg)');
    expect(expandActiveRule).toContain('var(--sidebar-l2-shadow)');

    const expandActiveOpenRule = extractCssBlock(
      css,
      ".analytics-sidebar-expand[data-parent-active='true']:is(:active, [aria-expanded='true']) {",
    ).block;
    expect(expandActiveOpenRule).toContain('var(--sidebar-l2-open-bg)');
    expect(expandActiveOpenRule).toContain('var(--sidebar-l2-open-shadow)');

    for (const match of css.matchAll(/([^{}]+)\{([^{}]*var\(--sidebar-l2-[^{}]*)\}/g)) {
      const selector = match[1].trim();
      expect(
        selector,
        `var(--sidebar-l2-*) must only be used under .analytics-sidebar-expand[data-parent-active='true'], found: ${selector}`,
      ).toContain(".analytics-sidebar-expand[data-parent-active='true']");
      expect(
        selector.includes("[data-parent-active='false']"),
        `var(--sidebar-l2-*) must never be used under [data-parent-active='false']: ${selector}`,
      ).toBe(false);
    }
  });
});
