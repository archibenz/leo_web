'use client';

export const CRYSTAL_GLASS_SPEC = {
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
} as const;

export interface CrystalGlassAssets {
  filterUrl: string | null;
  rimUrl: string;
}

export interface CrystalDisplacementSample {
  vx: number;
  vy: number;
  d: number;
}

export interface SoftRimOptions {
  edgeMaxAlpha: number;
  dPeak: number;
  sigma: number;
}

interface RoundedRectGeometry {
  d: number;
  nx: number;
  ny: number;
}

interface CachedGlassEntry {
  assets: CrystalGlassAssets;
  filterId: string | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFS_HOST_ATTR = 'data-crystal-glass-defs';
const MAX_CACHE_ENTRIES = 64;

const assetCache = new Map<string, CachedGlassEntry>();
let cacheOwnerDocument: Document | null = null;
let defsElement: SVGDefsElement | null = null;
let filterSeq = 0;

function clamp(value: number, min: number, max: number): number {
  if (value <= min) return min;
  if (value >= max) return max;
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-9) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / denom, 0, 1);
  return t * t * (3 - 2 * t);
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function evaluateRoundedRect(px: number, py: number, w: number, h: number, r: number): RoundedRectGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const radius = Math.min(Math.max(r, 0), hw, hh);
  const qx = Math.abs(px) - (hw - radius);
  const qy = Math.abs(py) - (hh - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const len = Math.hypot(ox, oy);
  const d = radius - (len + Math.min(Math.max(qx, qy), 0));

  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  let nx = 0;
  let ny = 0;
  if (len > 0.0001) {
    nx = (ox / len) * sx;
    ny = (oy / len) * sy;
  } else if (qx > qy) {
    nx = sx;
  } else {
    ny = sy;
  }

  return { d, nx, ny };
}

export function computeRatio6Displacement(
  px: number,
  py: number,
  w: number,
  h: number,
  r: number,
  strength: number = CRYSTAL_GLASS_SPEC.strength,
): CrystalDisplacementSample {
  const hw = w / 2;
  const hh = h / 2;
  const qx = Math.abs(px) - (hw - r);
  const qy = Math.abs(py) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  const len = Math.hypot(ox, oy);
  const d = r - (len + Math.min(Math.max(qx, qy), 0));

  const sdOut = -d;
  const minHalf = Math.min(hw, hh);
  const ratio = clamp(1 - Math.abs(sdOut) / Math.max(0.0001, minHalf), 0, 1);
  const rLen = Math.max(Math.hypot(px, py), 0.0001);
  const rimK = 0.24 * strength * Math.pow(ratio, CRYSTAL_GLASS_SPEC.refractionPower);
  const domeK = CRYSTAL_GLASS_SPEC.domeStrength * strength * Math.pow(ratio, 1.35);
  const k = (rimK + domeK) * smoothstep(2.0, -1.0, sdOut);

  return {
    vx: normalizeZero((-px / rLen) * k * w),
    vy: normalizeZero((-py / rLen) * k * (h * CRYSTAL_GLASS_SPEC.verticalRefractionGain)),
    d: normalizeZero(d),
  };
}

export function computeSoftRimAlpha(
  d: number,
  nx: number,
  ny: number,
  px1: number,
  opts: SoftRimOptions,
): number {
  const facing = -(nx + ny) * Math.SQRT1_2;
  const dir =
    facing >= 0
      ? Math.pow(facing, 1.55)
      : Math.pow(-facing, 2.0) * CRYSTAL_GLASS_SPEC.bounceRatio;
  const sigma = Math.max(opts.sigma, 0.0001);
  const rimPeak = Math.exp(-(((d - opts.dPeak) / sigma) ** 2));
  const edgeAA = clamp(d / Math.max(px1, 0.0001) + 0.5, 0, 1);
  return clamp(rimPeak * dir * opts.edgeMaxAlpha * edgeAA, 0, opts.edgeMaxAlpha);
}

export function canUseSvgBackdropRefraction(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent ?? '';
  return /Chrom(e|ium)\/|Edg\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function isOsDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

export function resolveDocumentGlassTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light';
  const root = document.documentElement;
  if (!root) return 'light';
  const explicit = root.dataset?.theme;
  if (explicit === 'dark') {
    return 'dark';
  }
  if (explicit === 'auto') {
    if (root.dataset?.themeTime === 'dark') {
      return 'dark';
    }
    return isOsDark() ? 'dark' : 'light';
  }
  if (!explicit) {
    const hasAdminShell =
      typeof document.querySelector === 'function' &&
      Boolean(document.querySelector('[data-admin-shell]'));
    if (hasAdminShell && isOsDark()) {
      return 'dark';
    }
  }
  return 'light';
}

function resetCacheIfDocumentChanged(): void {
  if (typeof document === 'undefined') return;
  if (cacheOwnerDocument !== document) {
    assetCache.clear();
    defsElement = null;
    cacheOwnerDocument = document;
  }
}

function removeFilterNode(filterId: string | null): void {
  if (!filterId || !defsElement) return;
  const existing =
    typeof document !== 'undefined' ? document.getElementById(filterId) : null;
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
    return;
  }
  const children = defsElement.childNodes;
  if (!children) return;
  for (let i = children.length - 1; i >= 0; i -= 1) {
    const child = children[i] as Element | undefined;
    if (child?.getAttribute?.('id') === filterId && child.parentNode) {
      child.parentNode.removeChild(child);
      break;
    }
  }
}

function ensureSharedDefs(): SVGDefsElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (defsElement && defsElement.isConnected !== false && defsElement.ownerDocument === document) {
    return defsElement;
  }

  const existingHost =
    typeof document.querySelector === 'function'
      ? document.querySelector(`svg[${DEFS_HOST_ATTR}="true"]`)
      : null;
  if (existingHost) {
    const existingDefs =
      typeof existingHost.querySelector === 'function'
        ? existingHost.querySelector('defs')
        : null;
    if (existingDefs) {
      defsElement = existingDefs as SVGDefsElement;
      return defsElement;
    }
  }

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute(DEFS_HOST_ATTR, 'true');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;width:0;height:0;overflow:hidden;pointer-events:none';

  const defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  defsElement = defs;
  return defsElement;
}

function buildDisplacementField(qW: number, qH: number): { dataUrl: string; scale: number } | null {
  const canvas = document.createElement('canvas');
  canvas.width = qW;
  canvas.height = qH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const r = qH / 2;
  const count = qW * qH;
  const vxs = new Float32Array(count);
  const vys = new Float32Array(count);
  let maxDisp = 0;

  for (let iy = 0; iy < qH; iy += 1) {
    const py = iy + 0.5 - qH / 2;
    for (let ix = 0; ix < qW; ix += 1) {
      const px = ix + 0.5 - qW / 2;
      const sample = computeRatio6Displacement(px, py, qW, qH, r, CRYSTAL_GLASS_SPEC.strength);
      const idx = iy * qW + ix;
      vxs[idx] = sample.vx;
      vys[idx] = sample.vy;
      const magX = Math.abs(sample.vx);
      const magY = Math.abs(sample.vy);
      if (magX > maxDisp) maxDisp = magX;
      if (magY > maxDisp) maxDisp = magY;
    }
  }

  const safeMaxDisp = Math.max(maxDisp, 0.001);
  const scale = safeMaxDisp * (255 / 127);
  const imageData = ctx.createImageData(qW, qH);
  const data = imageData.data;

  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    data[p] = clamp(Math.round(128 + (vxs[i] / safeMaxDisp) * 127), 0, 255);
    data[p + 1] = clamp(Math.round(128 + (vys[i] / safeMaxDisp) * 127), 0, 255);
    data[p + 2] = 128;
    data[p + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  return { dataUrl, scale };
}

function buildSoftRimDataUrl(
  qW: number,
  qH: number,
  theme: 'light' | 'dark',
  dpr: number,
): string | null {
  const rw = Math.max(1, Math.round(qW * dpr));
  const rh = Math.max(1, Math.round(qH * dpr));
  const canvas = document.createElement('canvas');
  canvas.width = rw;
  canvas.height = rh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const isPill = qH <= 40;
  const opts: SoftRimOptions = {
    edgeMaxAlpha: theme === 'light' ? CRYSTAL_GLASS_SPEC.edgeAlphaLight : CRYSTAL_GLASS_SPEC.edgeAlphaDark,
    dPeak: isPill ? CRYSTAL_GLASS_SPEC.pillPeakPx : CRYSTAL_GLASS_SPEC.largePeakPx,
    sigma: isPill
      ? CRYSTAL_GLASS_SPEC.featherPx * CRYSTAL_GLASS_SPEC.pillSigmaScale
      : CRYSTAL_GLASS_SPEC.featherPx,
  };
  const r = qH / 2;
  const px1 = 1 / dpr;

  const imageData = ctx.createImageData(rw, rh);
  const data = imageData.data;

  for (let iy = 0; iy < rh; iy += 1) {
    const py = (iy + 0.5) / dpr - qH / 2;
    for (let ix = 0; ix < rw; ix += 1) {
      const px = (ix + 0.5) / dpr - qW / 2;
      const geo = evaluateRoundedRect(px, py, qW, qH, r);
      const alpha = computeSoftRimAlpha(geo.d, geo.nx, geo.ny, px1, opts);
      const p = (iy * rw + ix) * 4;
      data[p] = 255;
      data[p + 1] = 255;
      data[p + 2] = 255;
      data[p + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}

function registerSvgFilter(qW: number, qH: number, fieldUrl: string, scale: number): string | null {
  const defs = ensureSharedDefs();
  if (!defs) return null;

  filterSeq += 1;
  const filterId = `lg-c6-${qW}x${qH}-${filterSeq}`;
  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', filterId);
  filter.setAttribute('x', '-0.2');
  filter.setAttribute('y', '-0.2');
  filter.setAttribute('width', '1.4');
  filter.setAttribute('height', '1.4');
  filter.setAttribute('color-interpolation-filters', 'sRGB');

  const feImage = document.createElementNS(SVG_NS, 'feImage');
  feImage.setAttribute('href', fieldUrl);
  feImage.setAttribute('x', '0');
  feImage.setAttribute('y', '0');
  feImage.setAttribute('width', String(qW));
  feImage.setAttribute('height', String(qH));
  feImage.setAttribute('preserveAspectRatio', 'none');
  feImage.setAttribute('result', 'field');

  const feDisp = document.createElementNS(SVG_NS, 'feDisplacementMap');
  feDisp.setAttribute('in', 'SourceGraphic');
  feDisp.setAttribute('in2', 'field');
  feDisp.setAttribute('scale', scale.toFixed(2));
  feDisp.setAttribute('xChannelSelector', 'R');
  feDisp.setAttribute('yChannelSelector', 'G');

  filter.appendChild(feImage);
  filter.appendChild(feDisp);
  defs.appendChild(filter);
  return filterId;
}

export function getCrystalGlassAssets(
  width: number,
  height: number,
  theme?: 'light' | 'dark',
): CrystalGlassAssets | null {
  if (typeof document === 'undefined' || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }

  try {
    resetCacheIfDocumentChanged();

    const qW = Math.max(28, Math.round(width / 4) * 4);
    const qH = Math.max(24, Math.round(height / 2) * 2);
    const resolvedTheme = theme ?? resolveDocumentGlassTheme();
    const useSvg = canUseSvgBackdropRefraction();
    const dpr =
      typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
        ? Math.min(Math.max(window.devicePixelRatio, 1), 2)
        : 1;
    const key = `${qW}x${qH}:${resolvedTheme}:${useSvg ? 1 : 0}:${dpr.toFixed(2)}`;

    const cached = assetCache.get(key);
    if (cached) {
      assetCache.delete(key);
      assetCache.set(key, cached);
      return cached.assets;
    }

    const rimDataUrl = buildSoftRimDataUrl(qW, qH, resolvedTheme, dpr);
    if (!rimDataUrl) return null;

    let filterId: string | null = null;
    let filterUrl: string | null = null;
    if (useSvg) {
      const field = buildDisplacementField(qW, qH);
      if (field) {
        filterId = registerSvgFilter(qW, qH, field.dataUrl, field.scale);
        if (filterId) {
          filterUrl = `url(#${filterId})`;
        }
      }
    }

    while (assetCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = assetCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = assetCache.get(oldestKey);
      assetCache.delete(oldestKey);
      removeFilterNode(oldest?.filterId ?? null);
    }

    const assets: CrystalGlassAssets = {
      filterUrl,
      rimUrl: `url(${rimDataUrl})`,
    };
    assetCache.set(key, { assets, filterId });
    return assets;
  } catch {
    return null;
  }
}

export function subscribeGlassThemeChange(cb: () => void): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    observer = new MutationObserver(() => cb());
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-theme-time'],
    });
  }

  const mql =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  if (mql) {
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', cb);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(cb);
    }
  }

  return () => {
    observer?.disconnect();
    if (mql) {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', cb);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(cb);
      }
    }
  };
}
