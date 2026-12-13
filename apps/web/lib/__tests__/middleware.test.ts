import {describe, it, expect} from 'vitest';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {NextRequest} from 'next/server';
import middleware, {config as middlewareConfig} from '../../middleware';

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

  it('excludes /opengraph-image and localized opengraph-image routes from matcher', () => {
    const pattern = new RegExp(`^${middlewareConfig.matcher[0]}$`);
    expect(pattern.test('/ru/opengraph-image')).toBe(false);
    expect(pattern.test('/en/opengraph-image')).toBe(false);
    expect(pattern.test('/opengraph-image')).toBe(false);
    expect(pattern.test('/ru/shop')).toBe(true);
  });
});

const edgeStatus = (path: string) => middleware(new NextRequest(new URL(`https://reinasleo.com${path}`))).status;

describe('middleware dead ends', () => {
  it('recognizes only the exact account permission route', () => {
    expect(edgeStatus('/ru/account/analytics-access')).toBe(200);
    expect(edgeStatus('/en/account/analytics-access')).toBe(200);
    expect(edgeStatus('/ru/account/unknown')).toBe(404);
    expect(edgeStatus('/ru/account/analytics-access/unknown')).toBe(404);
  });

  it('allows dynamic product slugs matching slug syntax and rejects deeper/malformed ones', () => {
    expect(edgeStatus('/ru/product/new-dynamic-slug')).toBe(200);
    expect(edgeStatus('/en/product/palto-pidzhak-pritalennoe')).toBe(200);
    expect(edgeStatus('/ru/product')).toBe(200);
    expect(edgeStatus('/ru/product/a/b')).toBe(404);
    expect(edgeStatus('/ru/product/Bad_Slug')).toBe(404);
    expect(edgeStatus('/ru/product/-leading-dash')).toBe(404);
  });

  it('passes localized opengraph-image routes through while 404ing nested segments', () => {
    expect(edgeStatus('/ru/opengraph-image')).toBe(200);
    expect(edgeStatus('/en/opengraph-image')).toBe(200);
    expect(edgeStatus('/ru/opengraph-image/extra')).toBe(404);
  });

  it('returns 404 for retired /info and unknown segments while allowing real routes', () => {
    expect(edgeStatus('/ru/info')).toBe(404);
    expect(edgeStatus('/en/info')).toBe(404);
    expect(edgeStatus('/ru/nonsense')).toBe(404);
    expect(edgeStatus('/ru/shop')).toBe(200);
    expect(edgeStatus('/ru/cookies')).toBe(200);
    expect(edgeStatus('/en/cookies')).toBe(200);
  });
});

// Сторож админки без куки уводит на вход С АДРЕСОМ ВОЗВРАТА (26.09, общее
// меню с аналитикой): иначе после входа владелец оставался в аккаунте, а не в
// разделе, куда шёл по ссылке из меню.
describe('admin guard keeps the way back', () => {
  const guard = (path: string, cookie?: string) => {
    const req = new NextRequest(new URL(`https://reinasleo.com${path}`));
    if (cookie) req.cookies.set('rl_session', cookie);
    return middleware(req);
  };

  it('sends a signed-out visitor to the sign-in page with next= the section and its query', () => {
    const res = guard('/ru/admin/inventory?filter=low');
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get('location')!);
    expect(to.pathname).toBe('/ru/account');
    expect(to.searchParams.get('next')).toBe('/ru/admin/inventory?filter=low');
  });

  it('keeps the locale of the section', () => {
    const to = new URL(guard('/en/admin').headers.get('location')!);
    expect(to.pathname).toBe('/en/account');
    expect(to.searchParams.get('next')).toBe('/en/admin');
  });

  it('lets a visitor with a session through', () => {
    const res = guard('/ru/admin/products', 'session');
    expect(res.headers.get('location') ?? '').not.toContain('/account');
  });

  it.each(['/ru/admin', '/en/admin', '/ru/admin/', '/en/admin?next=https://example.invalid'])(
    'redirects only the legacy entry %s before locale rendering',
    (path) => {
      const res = guard(path, 'session');
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe('https://reinasleo.com/analytics');
      expect(res.headers.has('x-middleware-rewrite')).toBe(false);
    },
  );

  it.each(['/ru/admin/products', '/en/admin/inventory', '/ru/admin/homepage', '/ru/administrator'])(
    'does not redirect the management or unrelated path %s to Analytics',
    (path) => {
      expect(guard(path, 'session').headers.get('location')).toBeNull();
    },
  );
});
