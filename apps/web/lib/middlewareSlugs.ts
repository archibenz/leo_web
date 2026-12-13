import {CATALOGUE_SLUGS, CATALOGUE_SLUGS_IS_STUB} from './generated/product-slugs';

export const PRODUCT_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,127}$/;

const LIVE_SLUGS_TTL_MS = 30_000;
const LIVE_SLUGS_ERROR_BACKOFF_MS = 10_000;
const LIVE_SLUGS_TIMEOUT_MS = 1_500;

interface LiveSlugsCacheEntry {
  slugs: Set<string>;
  expiresAt: number;
}

export interface ProductSlugCheckerOptions {
  buildSlugs?: ReadonlySet<string> | (() => ReadonlySet<string>);
  isStub?: boolean | (() => boolean);
  apiBase?: string | (() => string);
  fetchFn?: typeof fetch;
  now?: () => number;
  ttlMs?: number;
  errorBackoffMs?: number;
  timeoutMs?: number;
}

export function resolveInternalApiBase(): string {
  // Never fall back to NEXT_PUBLIC_SITE_URL here: calling the public origin
  // from edge middleware would self-loop back through nginx and Next.js.
  const raw =
    process.env.API_BASE_INTERNAL?.trim() ||
    process.env.NEXT_PUBLIC_API_BASE?.trim() ||
    'http://127.0.0.1:8080';
  return raw.replace(/\/+$/, '');
}

export function createProductSlugChecker(options: ProductSlugCheckerOptions = {}) {
  const buildSlugsOpt = options.buildSlugs;
  const getBuildSlugs = (): ReadonlySet<string> =>
    typeof buildSlugsOpt === 'function'
      ? buildSlugsOpt()
      : (buildSlugsOpt ?? CATALOGUE_SLUGS);

  const isStubOpt = options.isStub;
  const getIsStub = (): boolean =>
    typeof isStubOpt === 'function' ? isStubOpt() : (isStubOpt ?? CATALOGUE_SLUGS_IS_STUB);

  const apiBaseOpt = options.apiBase;
  const getApiBase = (): string => {
    const raw =
      typeof apiBaseOpt === 'function'
        ? apiBaseOpt()
        : (apiBaseOpt !== undefined ? apiBaseOpt : resolveInternalApiBase());
    return raw.replace(/\/+$/, '');
  };
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? LIVE_SLUGS_TTL_MS;
  const errorBackoffMs = options.errorBackoffMs ?? LIVE_SLUGS_ERROR_BACKOFF_MS;
  const timeoutMs = options.timeoutMs ?? LIVE_SLUGS_TIMEOUT_MS;

  let cache: LiveSlugsCacheEntry | null = null;
  let errorBackoffUntil = 0;
  let inFlight: Promise<Set<string> | null> | null = null;

  async function loadLiveSlugs(): Promise<Set<string> | null> {
    if (inFlight) return inFlight;

    inFlight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const base = getApiBase();
        const res = await fetchFn(`${base}/api/catalog/storefront`, {
          cache: 'no-store',
          headers: {Accept: 'application/json'},
          signal: controller.signal,
        });
        if (!res.ok) {
          errorBackoffUntil = nowFn() + errorBackoffMs;
          return cache ? cache.slugs : null;
        }
        const data = (await res.json()) as {products?: Array<{slug?: unknown}>} | null;
        if (!data || !Array.isArray(data.products)) {
          errorBackoffUntil = nowFn() + errorBackoffMs;
          return cache ? cache.slugs : null;
        }
        const slugs = new Set<string>();
        for (const item of data.products) {
          if (typeof item?.slug === 'string' && PRODUCT_SLUG_RE.test(item.slug)) {
            slugs.add(item.slug);
          }
        }
        cache = {slugs, expiresAt: nowFn() + ttlMs};
        errorBackoffUntil = 0;
        return slugs;
      } catch {
        errorBackoffUntil = nowFn() + errorBackoffMs;
        return cache ? cache.slugs : null;
      } finally {
        clearTimeout(timer);
        inFlight = null;
      }
    })();

    return inFlight;
  }

  async function isKnownProductSlug(slug: string): Promise<boolean> {
    if (!PRODUCT_SLUG_RE.test(slug)) return false;
    if (getIsStub()) return true;
    const buildSlugs = getBuildSlugs();
    if (buildSlugs.size === 0 || buildSlugs.has(slug)) return true;

    const now = nowFn();
    if (cache && now < cache.expiresAt) {
      return cache.slugs.has(slug);
    }
    if (now < errorBackoffUntil) {
      return cache ? cache.slugs.has(slug) : false;
    }

    const liveSlugs = await loadLiveSlugs();
    return liveSlugs ? liveSlugs.has(slug) : false;
  }

  function reset(): void {
    cache = null;
    errorBackoffUntil = 0;
    inFlight = null;
  }

  return {isKnownProductSlug, reset};
}

const defaultChecker = createProductSlugChecker();

export async function isKnownProductSlug(slug: string): Promise<boolean> {
  return defaultChecker.isKnownProductSlug(slug);
}

export function __resetLiveSlugsCacheForTests(): void {
  defaultChecker.reset();
}
