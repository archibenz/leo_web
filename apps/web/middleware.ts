import createIntlMiddleware from 'next-intl/middleware';
import {defaultLocale, locales} from './i18n-routing';
// Frozen map of the retired numeric addresses, used by the ?p= redirect below.
import {PRODUCT_SLUGS} from './lib/productSlugs';
// The slugs the catalogue carried when this build was made — a different list
// with a different job; generated, never committed. See
// scripts/generate-product-slugs.mjs.
import {CATALOGUE_SLUGS} from './lib/generated/product-slugs';
import {NextRequest, NextResponse} from 'next/server';

// The holiday cards are published through the catalogue API after the web release.
// Before publication their paths reach the page but no product data is rendered.
const HOLIDAY_CATALOGUE_SLUGS = new Set([
  'barhatnoe-plate-pidzhak',
  'barhatnoe-plate-s-kruzhevom',
  'barhatnoe-plate-s-shirokimi-rukavami',
  'barhatnyy-longsliv-na-odno-plecho',
  'naryadnye-bryuki-alladiny',
  'yubka-s-bahromoy',
  'bomber-polupalto',
  'bomber-iz-zhakkarda',
  'bomber-iz-velveta',
  'sportivnyy-kostyum-s-vyshivkoy',
  'sportivnyy-kostyum-s-lampasami',
  'svitshot-s-bantom-na-spine',
  'svitshot-s-kruzhevom',
  'svitshot-s-kantom',
  'svitshot-s-ryushami-na-spine',
  'svitshot-s-ryushami-na-rukavah',
  'svitshot-s-volanami',
  'svitshot-s-tsvetami',
  'svitshot-s-gipyurom',
]);

const intlMiddleware = createIntlMiddleware({
  locales,
  defaultLocale,
  localePrefix: 'always'
});

// connect-src needs to allow the API origin. NEXT_PUBLIC_API_BASE is empty in
// production (same-origin via nginx) and 'self' covers it; in local dev it's
// the http://localhost:8080 backend that fetches from :3000.
const apiBase = process.env.NEXT_PUBLIC_API_BASE?.trim();
const connectSrc = apiBase && apiBase.length > 0 ? `'self' ${apiBase}` : "'self'";

// style-src keeps 'unsafe-inline' because next/image inline sizing styles
// require it. Script XSS is the higher-impact vector and is closed via
// per-request nonce + 'strict-dynamic'.
// img-src tightened from broad `https:` to the same allowlist we already trust in
// next.config.mjs remotePatterns — stops an injected <img src="https://attacker"> from
// leaking data via URL params or referrers. Keep in sync with remotePatterns.
const imgHosts = [
  'https://images.unsplash.com',
  'https://reinasleo.com',
  'https://www.reinasleo.com'
].join(' ');

// Yandex.Metrika hosts are allowed only when the counter is configured.
// tag.js itself loads via the nonce'd inline snippet + 'strict-dynamic';
// the explicit script-src entry is a fallback for CSP2-only browsers.
const ymHosts = process.env.NEXT_PUBLIC_YM_ID?.trim()
  ? ' https://mc.yandex.ru https://mc.yandex.com'
  : '';

// Next's dev runtime (Fast Refresh) evaluates code via eval, which the strict
// production CSP forbids — without this, dev hydration dies with an EvalError
// and every client component renders blank. Production builds never get it.
const devEval = process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';

function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `img-src 'self' data: blob: ${imgHosts}${ymHosts}`,
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devEval}${ymHosts}`,
    "font-src 'self' data:",
    `connect-src ${connectSrc}${ymHosts}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
  ].join('; ');
}

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

// Edge guard for /admin/* — redirects unauthenticated requests BEFORE the RSC
// payload (containing customer emails, revenue figures, etc.) is rendered.
// JWT signature is not verified here (no secret at the edge); the backend
// /api/admin/** matcher remains the source of truth via ROLE_ADMIN auth.
// Presence of rl_session cookie is enough to filter out anonymous probes.
// Derive the locale alternation from the actual locale list so a future
// non-two-letter locale (e.g. `zh-CN`) does not silently bypass the guard.
const ADMIN_PATH = new RegExp(`^/(${locales.join('|')})/admin(/|$)`);
const SESSION_COOKIE = 'rl_session';

// The White storefront moved from /<locale>/white/* to the locale root. Old
// /white URLs stay alive as permanent 308s so external links and indexed pages
// keep resolving; retired gradient URLs that have no root page anymore
// (cart/favorites/collections/about, path-style /product/<id>) 308 to their
// White successors. Legal pages (privacy/terms/offer), auth and admin stay put.
const WHITE_LEGACY_PATH = new RegExp(`^/(${locales.join('|')})/white(/.*)?$`);
const WHITE_ATELIER_PATH = new RegExp(`^/(${locales.join('|')})/white/atelier/?$`);
const LEGACY_ALIAS_PATH = new RegExp(`^/(${locales.join('|')})(/.*)?$`);
const LEGACY_ALIASES: Record<string, string> = {
  '/cart': '/bag',
  '/favorites': '/favourites',
  '/collections': '/shop',
  '/about': '/sets',
};

// Every first segment that has a page under app/[locale]. Kept in step by
// lib/__tests__/middleware.test.ts, which reads the route directory and fails
// when this list drifts — a new section that is missing here would answer 404 for
// real content, which is worse than the soft 404 this fixes.
const ROUTE_SEGMENTS = new Set([
  'account', 'admin', 'auth', 'bag', 'care', 'contact', 'cookies', 'delivery', 'faq',
  'favourites', 'info', 'lookbook', 'offer', 'privacy', 'product', 'sets',
  'shop', 'terms',
]);

// Sections whose depth the edge does not police: /admin/** carries dynamic ids
// and is behind the session guard, /auth/** is a callback surface. Both are
// noindex, so a soft 404 inside them costs nothing.
const UNPOLICED = new Set(['admin', 'auth']);

// True only when the address certainly has no page behind it. Anything this
// function is unsure about is treated as real and left to render.
function isDeadEnd(pathname: string): boolean {
  const [locale, first, second, ...deeper] = pathname.split('/').filter(Boolean);
  if (!locale || !locales.includes(locale as (typeof locales)[number])) return false;
  if (!first) return false;
  if (!ROUTE_SEGMENTS.has(first)) return true;
  if (UNPOLICED.has(first)) return false;
  if (first === 'account' && second === 'analytics-access' && deeper.length === 0) return false;
  if (first === 'product') {
    // /product with no slug is the legacy ?p=<key> address, and it has a page.
    if (!second) return false;
    // Nothing is routed below /product/<slug>.
    if (deeper.length > 0) return true;
    // The edge cannot ask the database, so the build hands it the answer:
    // scripts/generate-product-slugs.mjs writes the list from the same
    // GET /api/catalog/storefront the storefront itself reads. Leaving the slug
    // to the page looked safe — it does render an honest 404 body — but the
    // status is lost on the next-intl rewrite, so every mistyped garment
    // answered 200.
    //
    // The list is frozen at build time while the catalogue is not: nothing here
    // prerenders (the locale layout awaits headers() for the CSP nonce) and the
    // catalogue is fetched per request with revalidate 600. A garment that can
    // appear without a build — the storefront editor — would therefore render
    // for the visitor and answer 404 to the crawler. When that day comes the
    // list has to become dynamic, or this check has to leave the edge.
    //
    // An empty list would 404 the whole catalogue, which is worse than a soft
    // 404, so it reads as "the edge does not know" and the page answers. That is
    // also what the dev/test stub relies on; production cannot get one, because
    // prebuild exits 1 without an API.
    if (CATALOGUE_SLUGS.size === 0) return false;
    return !CATALOGUE_SLUGS.has(second) && !HOLIDAY_CATALOGUE_SLUGS.has(second);
  }
  return Boolean(second);
}

export default function middleware(request: NextRequest) {
  const nonce = generateNonce();
  // Mutate request headers so Server Components can read the nonce via
  // `headers()` and apply it to <Script nonce={nonce}>. Next.js automatically
  // applies the same nonce to its own inline bootstrap script when this header
  // is present in the request.
  request.headers.set('x-nonce', nonce);

  const pathname = request.nextUrl.pathname;
  // Let Server Components know which route they serve (the locale layout keeps
  // the gradient chrome only on privacy/terms/offer/admin/auth; everything else
  // renders the White storefront chrome). Same mechanism as the nonce.
  request.headers.set('x-pathname', pathname);

  // The atelier section became Sets — permanent, real 308 at the edge (a
  // page-level redirect can't change the status once the shell streams).
  // Checked before the generic /white rule so /white/atelier lands on /sets.
  const atelier = pathname.match(WHITE_ATELIER_PATH);
  if (atelier) {
    return NextResponse.redirect(new URL(`/${atelier[1]}/sets`, request.url), 308);
  }

  // Old /<locale>/white/* addresses → the same path at the locale root, query
  // intact (/ru/white/product?p=key must keep its ?p).
  const whiteLegacy = pathname.match(WHITE_LEGACY_PATH);
  if (whiteLegacy) {
    const rest = whiteLegacy[2] === '/' ? '' : (whiteLegacy[2] ?? '');
    return NextResponse.redirect(
      new URL(`/${whiteLegacy[1]}${rest}${request.nextUrl.search}`, request.url),
      308
    );
  }

  // Garments moved from /product?p=<key> to /product/<slug> for search. Redirect
  // at the edge, not in the page: a page-level redirect fires after the shell
  // has begun streaming, so the status is already sent and the visitor lands on
  // the 404 instead. 301 — the move is permanent and should pass link equity on.
  const legacyKey = pathname.match(new RegExp(`^/(${locales.join('|')})/product/?$`));
  if (legacyKey) {
    const key = Number.parseInt(request.nextUrl.searchParams.get('p') ?? '', 10);
    const slug = Number.isFinite(key) ? PRODUCT_SLUGS[key] : undefined;
    if (slug) {
      return NextResponse.redirect(new URL(`/${legacyKey[1]}/product/${slug}`, request.url), 301);
    }
  }

  // Retired gradient URLs. The old PDPs were path-style /product/<numeric id>
  // and old collections /shop/<slug> — both fall back to the shop.
  //
  // The White PDP now also lives under a path segment (/product/<slug>), so the
  // product arm has to match ONLY the retired numeric ids. Without that digit
  // anchor this rule swallowed every readable product URL and 308'd the whole
  // catalogue into /shop.
  const legacy = pathname.match(LEGACY_ALIAS_PATH);
  if (legacy) {
    const rest = legacy[2] ?? '';
    let target: string | null = null;
    if (rest in LEGACY_ALIASES) target = LEGACY_ALIASES[rest]!;
    else if (/^\/product\/\d+(?:[/?]|$)/.test(rest) || /^\/shop\/[^/?]/.test(rest)) target = '/shop';
    if (target) {
      return NextResponse.redirect(
        new URL(`/${legacy[1]}${target}${request.nextUrl.search}`, request.url),
        308
      );
    }
  }

  // Defense-in-depth: anonymous users get redirected to the account/login
  // page instead of receiving the admin RSC payload. Authenticated non-admin
  // users still reach the page but the backend rejects every /api/admin/*
  // call with 403, and AdminGuard.tsx hides the UI client-side.
  //
  // ?next= — вернуть в тот же раздел после входа (страница входа уводит туда
  // сама, пропуская только пути своего сайта: lib/safeNext.ts). Без него
  // владелец, пришедший из общего меню аналитики с истёкшей кукой, после входа
  // оставался в аккаунте, а не в разделе, куда шёл.
  if (ADMIN_PATH.test(pathname) && !request.cookies.has(SESSION_COOKIE)) {
    const locale = pathname.split('/')[1] || defaultLocale;
    const redirectUrl = new URL(`/${locale}/account`, request.url);
    redirectUrl.searchParams.set('next', pathname + request.nextUrl.search);
    return NextResponse.redirect(redirectUrl);
  }

  // Cross-app navigation must redirect before the localized shell streams.
  if (locales.some((locale) => pathname === `/${locale}/admin` || pathname === `/${locale}/admin/`)) {
    return NextResponse.redirect(new URL('/analytics', request.url));
  }

  // Next.js API route handlers (/api/*) must NOT go through next-intl
  // (no locale routing) but they DO need the same security headers as pages —
  // otherwise endpoints like /api/newsletter/subscribe ship without CSP, HSTS,
  // X-Frame-Options, etc. Skip intl, still apply headers below.
  // /newsletter and /preorder are Next route handlers that live OUTSIDE /api/
  // on purpose: nginx proxies every /api/* to the Spring backend, so an /api/
  // Next route is never reached. They must be kept out of intl locale-routing
  // like the /api/ handlers — left in, a POST to /preorder answers 307 to
  // /en/preorder and the form never reaches the handler.
  const isApiRoute =
    pathname.startsWith('/api/') || pathname === '/newsletter' || pathname === '/preorder';
  // next-intl rewrites every page request, including paths that already carry
  // their locale. Tempting to skip that as a no-op — but the rewrite is how the
  // router resolves the [locale] segment at all, and bypassing it 404s the
  // entire site. Verified: skipping it made every page, valid ones included,
  // answer 404. Dropping just the no-op rewrite header is no better: the page
  // then renders to an empty 200 body. The rewrite stays; the status is set on
  // it instead — see below.
  let response = isApiRoute
    ? NextResponse.next({request: {headers: request.headers}})
    : intlMiddleware(request);

  // A rewritten response takes its status from the rewrite, so notFound() in
  // the catch-all never reached the client and every mistyped address answered
  // 200 with the 404 body — an invitation to index them all. The rewrite is
  // load-bearing (see above), so the status is put on the rewrite itself, and
  // only for addresses isDeadEnd is certain about. The page still renders: the
  // body is the same White 404, the status is now honest.
  const rewrite = response.headers.get('x-middleware-rewrite');
  if (rewrite && !isApiRoute && isDeadEnd(pathname)) {
    const notFound = NextResponse.rewrite(new URL(rewrite, request.url), {
      request: {headers: request.headers},
      status: 404,
    });
    response.headers.forEach((value, key) => {
      if (key !== 'x-middleware-rewrite') notFound.headers.set(key, value);
    });
    response = notFound;
  }

  const csp = buildCsp(nonce);

  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()'
  );
  response.headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  // COOP prevents cross-origin popups (e.g. Telegram OAuth) from retaining
  // window.opener references that enable timing attacks against auth state.
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  response.headers.set('Content-Security-Policy', csp);

  return response;
}

export const config = {
  // Include `/api/*` so Next.js API route handlers receive security headers.
  // Exclude only static asset routes and Next.js File Convention dynamic routes
  // (icon, apple-icon, opengraph-image) — they have no extension so the .*\..*
  // exclusion doesn't catch them, and they don't need security headers.
  matcher: ['/((?!_next|_vercel|icon|apple-icon|opengraph-image|.*\\..*).*)']
};
