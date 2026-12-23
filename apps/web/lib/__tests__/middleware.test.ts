import {describe, it, expect, beforeEach, vi} from 'vitest';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {NextRequest} from 'next/server';
import middleware, {config as middlewareConfig} from '../../middleware';
import {createProductSlugChecker, __resetLiveSlugsCacheForTests} from '../middlewareSlugs';

// The edge middleware decides what is a real address, and a wrong answer is
// expensive in both directions: a route segment missing from its list makes a
// whole section answer 404, and a segment it polices too eagerly 404s live
// content. Neither shows up in a build, so both are checked here.

describe('middleware route segments', () => {
  it('lists every first segment that has a page behind it', () => {
    const routeDir = join(process.cwd(), 'app', '[locale]');

    const listSegments = (dir: string): string[] =>
      readdirSync(dir, {withFileTypes: true})
        .filter((e) => e.isDirectory() && !e.name.startsWith('[') && !e.name.startsWith('_') && !e.name.startsWith('.'))
        .flatMap((e) =>
          e.name.startsWith('(') && e.name.endsWith(')')
            ? listSegments(join(dir, e.name))
            : [e.name]
        );

    const onDisk = listSegments(routeDir).sort();

    // Mirrors ROUTE_SEGMENTS in middleware.ts, which keeps it module-private —
    // the list is an edge implementation detail, not an export.
    const inMiddleware = [
      'account', 'admin', 'auth', 'bag', 'care', 'contact', 'cookies', 'delivery', 'faq',
      'favourites', 'lookbook', 'offer', 'opengraph-image', 'privacy', 'product', 'sets',
      'shop', 'terms',
    ].sort();

    expect(inMiddleware).toEqual(onDisk);
  });

  it('excludes /opengraph-image, /icon, /apple-icon only at their exact segments', () => {
    const pattern = new RegExp(`^${middlewareConfig.matcher[0]}$`);
    expect(pattern.test('/ru/opengraph-image')).toBe(false);
    expect(pattern.test('/en/opengraph-image')).toBe(false);
    expect(pattern.test('/opengraph-image')).toBe(false);
    expect(pattern.test('/icon')).toBe(false);
    expect(pattern.test('/apple-icon')).toBe(false);

    expect(pattern.test('/ru/opengraph-image/extra')).toBe(true);
    expect(pattern.test('/icon/extra')).toBe(true);
    expect(pattern.test('/apple-icon/extra')).toBe(true);
    expect(pattern.test('/ru/shop')).toBe(true);
  });
});

const edgeStatus = async (path: string, cookie?: string) => {
  const req = new NextRequest(new URL(`https://reinasleo.com${path}`));
  if (cookie) req.cookies.set('rl_session', cookie);
  return (await middleware(req)).status;
};

describe('middleware dead ends', () => {
  beforeEach(() => {
    __resetLiveSlugsCacheForTests();
  });

  it('recognizes only the exact account permission route', async () => {
    expect(await edgeStatus('/ru/account/analytics-access')).toBe(200);
    expect(await edgeStatus('/en/account/analytics-access')).toBe(200);
    expect(await edgeStatus('/ru/account/unknown')).toBe(404);
    expect(await edgeStatus('/ru/account/analytics-access/unknown')).toBe(404);
  });

  it('allows valid product slugs in stub mode, allows draft preview with session, and rejects deeper/malformed ones', async () => {
    expect(await edgeStatus('/ru/product/new-dynamic-slug')).toBe(200);
    expect(await edgeStatus('/en/product/palto-pidzhak-pritalennoe')).toBe(200);
    expect(await edgeStatus('/ru/product/unpublished-draft?edit=1', 'session')).toBe(200);
    expect(await edgeStatus('/ru/product')).toBe(200);
    expect(await edgeStatus('/ru/product/a/b')).toBe(404);
    expect(await edgeStatus('/ru/product/Bad_Slug')).toBe(404);
    expect(await edgeStatus('/ru/product/-leading-dash')).toBe(404);
  });

  it('passes localized opengraph-image routes through while 404ing nested segments', async () => {
    expect(await edgeStatus('/ru/opengraph-image')).toBe(200);
    expect(await edgeStatus('/en/opengraph-image')).toBe(200);
    expect(await edgeStatus('/ru/opengraph-image/extra')).toBe(404);
    expect(await edgeStatus('/en/opengraph-image/extra')).toBe(404);
  });

  it('returns 404 for retired /info and unknown segments while allowing real routes', async () => {
    expect(await edgeStatus('/ru/info')).toBe(404);
    expect(await edgeStatus('/en/info')).toBe(404);
    expect(await edgeStatus('/ru/nonsense')).toBe(404);
    expect(await edgeStatus('/ru/shop')).toBe(200);
    expect(await edgeStatus('/ru/cookies')).toBe(200);
    expect(await edgeStatus('/en/cookies')).toBe(200);
  });

  it('passes /search-index through without locale redirect and keeps security headers', async () => {
    const req = new NextRequest(new URL('https://reinasleo.com/search-index'));
    const res = await middleware(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(res.headers.get('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains');
  });
});

describe('createProductSlugChecker', () => {
  it('returns true immediately without fetching for build-time slugs', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const checker = createProductSlugChecker({
      buildSlugs: new Set(['palto']),
      isStub: false,
      fetchFn,
    });

    await expect(checker.isKnownProductSlug('palto')).resolves.toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('returns true immediately without fetching when stub flag is active', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const checker = createProductSlugChecker({
      buildSlugs: new Set(),
      isStub: true,
      fetchFn,
    });

    await expect(checker.isKnownProductSlug('anything-valid')).resolves.toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('fetches live storefront slugs once per TTL for dynamically published garments and fails closed on unknown slugs', async () => {
    let clock = 1_000;
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({products: [{slug: 'palto'}, {slug: 'novyy-tovar'}]}), {status: 200}),
    );
    const checker = createProductSlugChecker({
      buildSlugs: new Set(['palto']),
      isStub: false,
      apiBase: 'http://127.0.0.1:8080',
      fetchFn,
      now: () => clock,
      ttlMs: 30_000,
    });

    await expect(checker.isKnownProductSlug('novyy-tovar')).resolves.toBe(true);
    await expect(checker.isKnownProductSlug('takogo-net')).resolves.toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    clock = 40_000;
    fetchFn.mockResolvedValueOnce(
      new Response(JSON.stringify({products: [{slug: 'palto'}, {slug: 'novyy-tovar'}, {slug: 'third-slug'}]}), {status: 200}),
    );
    await expect(checker.isKnownProductSlug('third-slug')).resolves.toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('rejects malformed slugs without network calls and fails closed with backoff on API error', async () => {
    let clock = 5_000;
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response('oops', {status: 500}));
    const checker = createProductSlugChecker({
      buildSlugs: new Set(['palto']),
      isStub: false,
      apiBase: 'http://127.0.0.1:8080',
      fetchFn,
      now: () => clock,
      errorBackoffMs: 10_000,
    });

    await expect(checker.isKnownProductSlug('Bad_Slug')).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();

    await expect(checker.isKnownProductSlug('unknown-one')).resolves.toBe(false);
    await expect(checker.isKnownProductSlug('unknown-two')).resolves.toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    clock = 16_000;
    fetchFn.mockRejectedValueOnce(new Error('timeout'));
    await expect(checker.isKnownProductSlug('unknown-three')).resolves.toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

// Сторож админки без куки уводит на вход С АДРЕСОМ ВОЗВРАТА (26.09, общее
// меню с аналитикой): иначе после входа владелец оставался в аккаунте, а не в
// разделе, куда шёл по ссылке из меню.
describe('admin guard keeps the way back', () => {
  const guard = async (path: string, cookie?: string) => {
    const req = new NextRequest(new URL(`https://reinasleo.com${path}`));
    if (cookie) req.cookies.set('rl_session', cookie);
    return middleware(req);
  };

  it('sends a signed-out visitor to the sign-in page with next= the section and its query', async () => {
    const res = await guard('/ru/admin/inventory?filter=low');
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get('location')!);
    expect(to.pathname).toBe('/ru/account');
    expect(to.searchParams.get('next')).toBe('/ru/admin/inventory?filter=low');
  });

  it('keeps the locale of the section', async () => {
    const to = new URL((await guard('/en/admin')).headers.get('location')!);
    expect(to.pathname).toBe('/en/account');
    expect(to.searchParams.get('next')).toBe('/en/admin');
  });

  it('lets a visitor with a session through', async () => {
    const res = await guard('/ru/admin/products', 'session');
    expect(res.headers.get('location') ?? '').not.toContain('/account');
  });

  it.each(['/ru/admin', '/en/admin', '/ru/admin/', '/en/admin?next=https://example.invalid'])(
    'redirects only the legacy entry %s before locale rendering',
    async (path) => {
      const res = await guard(path, 'session');
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe('https://reinasleo.com/analytics');
      expect(res.headers.has('x-middleware-rewrite')).toBe(false);
    },
  );

  it.each(['/ru/admin/products', '/en/admin/inventory', '/ru/admin/homepage', '/ru/administrator'])(
    'does not redirect the management or unrelated path %s to Analytics',
    async (path) => {
      expect((await guard(path, 'session')).headers.get('location')).toBeNull();
    },
  );
});
