import { locales } from '../i18n-routing';

export type NavTransitionDirection =
  | 'forward'
  | 'backward'
  | 'drill-in'
  | 'drill-back'
  | 'fade';

type ParsedStorefrontPath = {
  pathname: string;
  segments: string[];
};

const FALLBACK_ORIGIN = 'https://reinasleo.local';
const LOCALE_SET: ReadonlySet<string> = new Set(locales);
const NON_STOREFRONT_SEGMENTS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  '_next',
  '_vercel',
  'analytics',
  'newsletter',
  'preorder',
  'opengraph-image',
  'icon',
  'apple-icon',
]);

const SECTION_RANKS: Readonly<Record<string, number>> = {
  '': 0,
  shop: 1,
  sets: 2,
  lookbook: 3,
  favourites: 4,
  bag: 5,
  account: 6,
  auth: 6,
  care: 7,
  contact: 7,
  cookies: 7,
  delivery: 7,
  faq: 7,
  offer: 7,
  privacy: 7,
  terms: 7,
};

function getBaseUrl(): string {
  return typeof window !== 'undefined' && window.location?.href
    ? window.location.href
    : `${FALLBACK_ORIGIN}/`;
}

function getBaseOrigin(): string {
  return typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null'
    ? window.location.origin
    : FALLBACK_ORIGIN;
}

function parseStorefrontPath(urlOrPath: string): ParsedStorefrontPath | null {
  if (!urlOrPath || !urlOrPath.trim()) return null;

  let parsed: URL;
  try {
    parsed = new URL(urlOrPath, getBaseUrl());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.origin !== getBaseOrigin()) {
    return null;
  }

  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const rawSegments = pathname.split('/').filter(Boolean);
  const segments =
    rawSegments.length > 0 && LOCALE_SET.has(rawSegments[0]!)
      ? rawSegments.slice(1)
      : rawSegments;

  const first = segments[0];
  if (first && NON_STOREFRONT_SEGMENTS.has(first)) {
    return null;
  }

  return { pathname, segments };
}

function isStrictPrefix(ancestor: string[], descendant: string[]): boolean {
  if (ancestor.length >= descendant.length) return false;
  for (let i = 0; i < ancestor.length; i += 1) {
    if (ancestor[i] !== descendant[i]) return false;
  }
  return true;
}

function getSectionRank(section: string): number | null {
  return Object.prototype.hasOwnProperty.call(SECTION_RANKS, section)
    ? SECTION_RANKS[section]!
    : null;
}

export function isStorefrontPath(urlOrPath: string): boolean {
  return parseStorefrontPath(urlOrPath) !== null;
}

export function getStorefrontTabRank(urlOrPath: string): number | null {
  const parsed = parseStorefrontPath(urlOrPath);
  if (!parsed) return null;
  return getSectionRank(parsed.segments[0] ?? '');
}

export function resolveNavDirection(
  fromUrl: string,
  toUrl: string,
  options?: { isPopState?: boolean },
): NavTransitionDirection {
  const from = parseStorefrontPath(fromUrl);
  const to = parseStorefrontPath(toUrl);
  if (!from || !to || from.pathname === to.pathname) {
    return 'fade';
  }

  const fromSection = from.segments[0] ?? '';
  const toSection = to.segments[0] ?? '';
  const fromIsProduct = fromSection === 'product';
  const toIsProduct = toSection === 'product';

  if (fromIsProduct && toIsProduct) {
    if (isStrictPrefix(from.segments, to.segments)) return 'drill-in';
    if (isStrictPrefix(to.segments, from.segments)) return 'drill-back';
    return options?.isPopState ? 'drill-back' : 'forward';
  }

  if (toIsProduct && !fromIsProduct) return 'drill-in';
  if (fromIsProduct && !toIsProduct) return 'drill-back';

  if (fromSection && fromSection === toSection) {
    if (isStrictPrefix(from.segments, to.segments)) return 'drill-in';
    if (isStrictPrefix(to.segments, from.segments)) return 'drill-back';
  }

  const fromRank = getSectionRank(fromSection);
  const toRank = getSectionRank(toSection);
  if (fromRank !== null && toRank !== null) {
    if (toRank > fromRank) return 'forward';
    if (toRank < fromRank) return 'backward';
  }

  return options?.isPopState ? 'backward' : 'fade';
}

export function shouldUseViewTransition(fromUrl: string, toUrl: string): boolean {
  const from = parseStorefrontPath(fromUrl);
  const to = parseStorefrontPath(toUrl);
  return Boolean(from && to && from.pathname !== to.pathname);
}
