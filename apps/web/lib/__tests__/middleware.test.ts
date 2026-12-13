import {describe, it, expect} from 'vitest';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {NextRequest} from 'next/server';
import middleware from '../../middleware';
import {CATALOGUE_SLUGS, CATALOGUE_SLUGS_IS_STUB} from '../generated/product-slugs';

// The edge middleware decides what is a real address, and a wrong answer is
// expensive in both directions: a route segment missing from its list makes a
// whole section answer 404, and a segment it polices too eagerly 404s live
// content. Neither shows up in a build, so both are checked here.

describe('middleware route segments', () => {
  it('lists every first segment that has a page behind it', () => {
    const routeDir = join(process.cwd(), 'app', '[locale]');

    // Dot-directories are never routes: Next ignores them, and tools drop their
    // state wherever the process happened to be running — `.omc` from the
    // orchestration plugin turned up here and reddened this test for a
    // directory that is not in the repository. Filtered by the leading dot
    // rather than by name, so the next tool does not repeat it.
    //
    // (shop) and (admin) are route GROUPS — the parens keep them out of the
    // URL entirely (task-route-groups-brief.md), so they never appear in
    // ROUTE_SEGMENTS themselves; what used to sit directly under
    // app/[locale] now sits one level deeper, inside one of the groups. A
    // flat readdir would otherwise see "(shop)"/"(admin)" where it expects
    // "account"/"admin"/etc. and fail for the wrong reason.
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
      'favourites', 'info', 'lookbook', 'offer', 'privacy', 'product', 'sets',
      'shop', 'terms',
    ].sort();

    expect(inMiddleware).toEqual(onDisk);
  });
});

// The status the edge puts on a page request — 404 only where middleware is
// certain there is nothing behind the address.
//
// What this file can and cannot prove: it runs the real middleware, so it sees
// the decision, but not the status the browser receives — that one is settled
// on the next-intl rewrite inside a built app, which is why e2e/tests/
// 07-soft-404-status.spec.ts exists. The previous version of this file expected
// `/ru/product/anything` to be 200 and passed while production served a soft
// 404: an expectation dictated by the change it was meant to guard proves
// nothing.
const edgeStatus = (path: string) => middleware(new NextRequest(new URL(`https://reinasleo.com${path}`))).status;

// Whatever the build put in the list — the same value middleware compares
// against, so the case cannot drift away from the catalogue. The fallback is
// only there to keep the expression total under the stub, where the cases that
// use it are skipped.
const KNOWN_SLUG = [...CATALOGUE_SLUGS][0] ?? 'catalogue-was-not-available';

// Two worlds, and the split is on a fact about the build, not on a decision
// inside isDeadEnd: vitest.global-setup.ts generates the list with --allow-stub,
// so without an API (clean clone, CI job `web`) it is empty on purpose. Which
// world it is decides what correct behaviour even means — with no catalogue the
// edge must not police slugs at all.
describe('middleware dead ends', () => {
  it('recognizes only the exact account permission route', () => {
    expect(edgeStatus('/ru/account/analytics-access')).toBe(200);
    expect(edgeStatus('/en/account/analytics-access')).toBe(200);
    expect(edgeStatus('/ru/account/unknown')).toBe(404);
    expect(edgeStatus('/ru/account/analytics-access/unknown')).toBe(404);
  });

  it.runIf(CATALOGUE_SLUGS_IS_STUB)('lets product slugs through when the build had no catalogue', () => {
    // The stub is the fail-open path: an empty list would otherwise 404 every
    // garment on the site. Production can never get one — prebuild exits 1
    // without an API, and generateStaticParams refuses to build against it.
    expect(CATALOGUE_SLUGS.size).toBe(0);
    expect(edgeStatus('/ru/product/anything')).toBe(200);
    // Depth it can still judge, catalogue or no catalogue.
    expect(edgeStatus('/ru/product/a/b')).toBe(404);
  });

  it.skipIf(CATALOGUE_SLUGS_IS_STUB)('404s a product slug the catalogue does not carry', () => {
    expect(edgeStatus('/ru/product/anything')).toBe(404);
    expect(edgeStatus('/ru/product/a/b')).toBe(404);
  });

  it.skipIf(CATALOGUE_SLUGS_IS_STUB)('leaves a slug the catalogue does carry alone', () => {
    expect(CATALOGUE_SLUGS.size).toBeGreaterThan(0);
    expect(edgeStatus(`/ru/product/${KNOWN_SLUG}`)).toBe(200);
    // /product itself is a page (the legacy ?p=<key> address), not a dead end.
    expect(edgeStatus('/ru/product')).toBe(200);
  });

  it('still 404s a segment that has no page at all', () => {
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
