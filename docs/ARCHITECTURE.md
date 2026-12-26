# Architecture

This repository is a monorepo containing the public storefront, customer account, and admin web application (`apps/web`) together with the REST API (`apps/api`).

## 1. System Overview

| Layer | Directory | Stack |
| --- | --- | --- |
| Web frontend & BFF | `apps/web` | Next.js `15.5.29` (App Router, `output: 'standalone'`), React `19`, TypeScript `5.7` (`strict: true`), Tailwind CSS `3.4`, `next-intl` (`en`, `ru`), `sharp` |
| Backend API | `apps/api` | Spring Boot `3.5.16`, Java `21`, Spring Security (stateless JWT + cookie auth), Spring Data JPA, PostgreSQL, Flyway (`43` migrations: `V1`–`V43`), Caffeine cache, Bucket4j rate limiting, Micrometer Prometheus registry, Logstash Logback encoder |

Key runtime characteristics:

- All public `/api/*` traffic is routed by the reverse proxy to `apps/api` (default local port `8080`).
- Server Components in `apps/web` read the published catalogue from `GET /api/catalog/storefront` (`revalidate: 600`, cache tag `storefront`), backed by Caffeine (`5` minute TTL, max `1000` entries), identity-cached SHA-256 `ETag` (`304 Not Modified`), and pre-commit `Cache-Control` (`public, max-age=60, stale-while-revalidate=300`) on the API side.
- Flyway manages the PostgreSQL schema across `43` versioned SQL migrations (`V1__create_users_table.sql` through `V43__wave4b_checkout_hardening.sql`) in `apps/api/src/main/resources/db/migration/`.
- `apps/api` exposes `/actuator/health` publicly and `/actuator/prometheus` to `ROLE_ADMIN` or `ROLE_METRICS`.

```mermaid
flowchart LR
  Browser["Browser"] --> Proxy["Reverse Proxy"]
  Proxy -->|"Page routes, /newsletter, /preorder, /search-index"| Edge["Next.js Edge Middleware"]
  Proxy -->|"/api/*, /uploads/*"| Api["Spring Boot API (apps/api)"]
  Edge --> NextApp["Next.js App Router (apps/web)"]
  NextApp -->|"GET /api/catalog/storefront (tag: storefront)"| Api
  NextApp -->|"GET /api/admin/storefront/preview (no-store)"| Api
  NextApp -->|"Newsletter & Preorder"| Resend["Resend API"]
  NextApp -->|"GET /[locale]/account/analytics-access"| Gate["Co-hosted Analytics Gate (127.0.0.1:8081)"]
  Api -->|"POST /api/revalidate (X-Revalidate-Secret)"| NextApp
  Api --> DB[("PostgreSQL (Flyway V1-V43)")]
  Api --> YooKassa["YooKassa API"]
  Api --> Telegram["Telegram Bot API"]
  Api --> Resend
```

## 2. Frontend Route Groups and Layout

The App Router tree under `apps/web/app/[locale]/` uses two route groups plus locale-level metadata routes (`i18n-routing.ts`: `locales = ['en', 'ru']`, `defaultLocale = 'en'`). Translation providers and templates are split across boundaries (`LocaleIntlProvider` in `[locale]/layout.tsx`, `ShopIntlProvider` in `(shop)/layout.tsx`, `AdminIntlProvider` in `(admin)/layout.tsx` via `apps/web/lib/clientMessages.ts`, plus separate `'use client'` `(shop)/template.tsx` and `(admin)/template.tsx` files) so Next.js 15 Flight does not couple admin/Radix chunks into public storefront routes and `ShopTemplate` skips `.page-enter` on initial mount while preserving it on soft navigations. `WhiteThemeSwitch` isolates its three Solar Linear icons in `apps/web/components/icons/theme.tsx`, and `WhiteHeader` loads `GiveawayBanner` dynamically:

- **`app/[locale]/(shop)/`** — Public storefront, legal/info pages, customer account, and auth callback routes:
  - `/` (`page.tsx`), `/shop`, `/sets`, `/lookbook`, `/product`, `/product/[slug]`
  - `/bag`, `/favourites`
  - `/care`, `/contact`, `/delivery`, `/faq`
  - `/cookies`, `/offer`, `/privacy`, `/terms`
  - `/account`, `/account/sso`, `/account/analytics-access` (`route.ts`)
  - `/auth/tg`
  - `[...rest]` (catch-all fallback)
- **`app/[locale]/(admin)/admin/`** — Management interface:
  - `/admin`, `/admin/homepage`, `/admin/inventory`, `/admin/socials`, `/admin/texts`
  - `/admin/products`, `/admin/products/new`, `/admin/products/[id]`
  - `/admin/care`, `/admin/care/new`, `/admin/care/[id]`
- **Locale-level route handler:** `app/[locale]/opengraph-image/route.ts` (`GET`, statically generated per locale).
- **Root-level handlers and file conventions (`app/`):**
  - `/newsletter/route.ts` (`POST`), `/preorder/route.ts` (`POST`), `/search-index/route.ts` (`GET`)
  - `/api/revalidate/route.ts` (`POST`, internal loopback only)
  - `icon.tsx`, `apple-icon.tsx`, `opengraph-image.tsx`, `robots.ts`, `sitemap.ts`, `global-error.tsx`

## 3. Edge Middleware (`apps/web/middleware.ts`)

The middleware runs on all non-static routes (excluding `_next`, `_vercel`, `icon`, `apple-icon`, `opengraph-image`, and paths containing a file extension) and handles:

1. **Locale routing:** Uses `next-intl/middleware` with `localePrefix: 'always'` (`en`, `ru`; default `en`). API and sibling BFF paths (`/api/*`, `/newsletter`, `/preorder`, `/search-index`) bypass locale routing while still receiving security headers.
2. **Per-request CSP nonce:** Generates a 16-byte random nonce per request, exposes it via the `x-nonce` request header (plus `x-pathname` for layout chrome selection), and sets `Content-Security-Policy` with:
   - `script-src 'self' 'nonce-<nonce>' 'strict-dynamic'` (`'unsafe-eval'` added only when `NODE_ENV === 'development'`).
   - `style-src 'self' 'unsafe-inline'` (required by `next/image` inline sizing styles).
   - `img-src 'self' data: blob:` restricted to `https://images.unsplash.com`, `https://reinasleo.com`, and `https://www.reinasleo.com` (kept in sync with `next.config.mjs` `images.remotePatterns` and `apps/web/lib/imageHost.ts`).
   - `connect-src` set to `'self'` (plus `NEXT_PUBLIC_API_BASE` when configured, e.g. `http://localhost:8080` in local dev).
   - Yandex.Metrika hosts (`https://mc.yandex.ru`, `https://mc.yandex.com`) are added to `img-src`, `script-src`, and `connect-src` only when `NEXT_PUBLIC_YM_ID` is set.
   - Additional headers on every matched response: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Strict-Transport-Security` (2 years, `includeSubDomains`), and `Cross-Origin-Opener-Policy: same-origin`.
3. **Edge admin guard:** Requests matching `/(en|ru)/admin` (or subpaths) without an `rl_session` cookie redirect to `/<locale>/account?next=<original>` before rendering RSC payloads. This is cookie-presence defense-in-depth only; Spring Security's `ROLE_ADMIN` check on `/api/admin/**` remains authoritative. Authenticated requests to exact `/(en|ru)/admin` or `/(en|ru)/admin/` redirect to `/analytics`.
4. **Legacy URL redirects:**
   - `308` permanent: `/<locale>/white/atelier` -> `/<locale>/sets` (matched before the generic `/white` rule).
   - `308` permanent: `/<locale>/white/*` -> `/<locale>/*` (preserves query string).
   - `301` permanent: `/<locale>/product?p=<key>` -> `/<locale>/product/<slug>` using `apps/web/lib/productSlugs.ts`.
   - `308` permanent aliases (query string preserved): `/cart` -> `/bag`, `/favorites` -> `/favourites`, `/collections` -> `/shop`, `/about` -> `/sets`, plus retired numeric `/product/<id>` and `/shop/<slug>` -> `/shop`.
   - `307` temporary (in `apps/web/next.config.mjs`, executed before `next-intl` middleware): `/white-version` -> `/ru/white` and `/white-version/:path*` -> `/ru/white/:path*`.
5. **Honest 404 status on dead ends:** Because `next-intl` rewrites page requests internally, `isDeadEnd()` inspects the first segment against `ROUTE_SEGMENTS` and validates `/product/<slug>` via `apps/web/lib/middlewareSlugs.ts` (`isKnownProductSlug`), rewriting unknown routes with HTTP status `404`. The `?edit=1` draft preview bypass applies only to this edge 404 slug check when `rl_session` is present, while `/api/admin/storefront/preview` still enforces `ROLE_ADMIN`.

## 4. API and BFF Boundaries

### Spring Boot Controllers (`/api/*`)

`apps/api/src/main/java/com/reinasleo/api/controller/` contains `34` Java files: `33` `@RestController` classes plus `RestExceptionHandler` (`@RestControllerAdvice`):

| Domain | Controllers | Base paths / notes |
| --- | --- | --- |
| Storefront & public (`7`) | `HealthController`, `StorefrontController`, `LookbookController`, `PublicCareGuideController`, `SiteSocialsController`, `SiteTextsController`, `ContactController` | `/api/health`, `/api/catalog/storefront` (identity-cached SHA-256 `ETag` + `304 Not Modified`), `/api/lookbook`, `/api/care-guides`, `/api/site/socials`, `/api/site/texts`, `/api/contact` (`SiteSocialsController` and `SiteTextsController` also expose `GET`/`PUT` under `/api/admin/site/*`; `WebConfig.cacheControlFilter()` sets pre-commit `Cache-Control` for `/api/catalog/*` and `/api/lookbook`) |
| Customer account (`4`) | `MeCartController`, `MeFavoriteController`, `MeOrderController`, `MeProductAlertController` | `/api/me/cart`, `/api/me/favorites`, `/api/me/orders`, `/api/me/product-alerts` (authenticated) |
| Auth, Telegram & SSO (`5`) | `AuthController`, `TelegramAuthController`, `TelegramLinkController`, `CrossHostSsoController`, `AnalyticsIdentityController` | `/api/auth`, `/api/auth/telegram`, `/api/auth/me/telegram-link/*`, `/api/auth/sso`, `GET /api/auth/analytics-session` |
| Admin & storefront management (`9`) | `AdminSessionController`, `AdminAnalyticsSessionController`, `AdminDashboardController`, `AdminProductController`, `AdminCollectionController`, `AdminCareGuideController`, `AdminSiteConfigController`, `StorefrontAdminController`, `FileUploadController` | `/api/admin/session`, `/api/admin/analytics-session`, `/api/admin`, `/api/admin/products`, `/api/admin/collections`, `/api/admin/care-guides`, `/api/admin/config`, `/api/admin/storefront`, `/api/admin/upload` (`ROLE_ADMIN`) |
| Checkout & payments (`2`) | `CheckoutController`, `YooKassaWebhookController` | `POST /api/checkout` (guest or authenticated, rate-limited), `/api/payments/yookassa/webhook` (unauthenticated webhook; payment state is re-verified via YooKassa API fetch) |
| Bot, observability & intake (`6`) | `BotController`, `BotAdminController`, `BotTelegramLinkController`, `SiteEventController`, `ClientErrorController`, `MarketplacePriceIntakeController` | `/api/bot`, `/api/bot/admin`, `POST /api/bot/telegram-link/confirm` (`X-Bot-Secret`), `/api/events`, `POST /api/client-errors`, `/api/integrations/marketplace-prices` (`X-Pricing-Secret`) |
| Exception handling (`1`) | `RestExceptionHandler` | `@RestControllerAdvice` mapping errors to JSON responses |

### Next.js Route Handlers

Handlers meant to be answered directly by Next.js live **outside** `/api/` so the reverse proxy does not send them to Spring Boot:

| Route | Method | Behavior |
| --- | --- | --- |
| `/newsletter` | `POST` | Validates email (max `1024` B body, `5` req/hour/IP), subscribes via Resend (`no-store`). |
| `/preorder` | `POST` | Validates preorder request (max `2048` B body, `3` req/hour/IP, strips CR/LF to block header injection), sends via Resend (`no-store`). |
| `/search-index` | `GET` | `force-dynamic`; reads `getStorefront()` and returns compact search items with `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600` (`503` + `no-store` on failure). |
| `/[locale]/opengraph-image` | `GET` | Static Node.js handler (`generateStaticParams` for `en`, `ru`) generating locale OG PNG via `ImageResponse`. |
| `/[locale]/account/analytics-access` | `GET` | `force-dynamic` (`30` req/min/IP); forwards only the validated `rl_session` cookie to `http://127.0.0.1:8081/api/v1/auth/web-gate` and returns `204`, `401`, `403`, `429`, or `503` (`no-store`). |

### Internal Cache Invalidation

`POST /api/revalidate` is served by `apps/web/app/api/revalidate/route.ts`. Because public `/api/*` requests proxy to Spring Boot, `NextRevalidator` in `apps/api` calls this endpoint directly over loopback (`WEB_REVALIDATE_URL`, e.g. `http://127.0.0.1:3000/api/revalidate`) after storefront commits and post-commit Caffeine eviction (`StorefrontCaches`).

- Authenticates using header `X-Revalidate-Secret` matched against `REVALIDATE_SECRET` with `crypto.timingSafeEqual` (`503` if unset, `401` on mismatch).
- Calls `revalidateTag('storefront')` and returns `{ "revalidated": "storefront" }` with `Cache-Control: no-store`.

## 5. Catalogue Fetching and Offline Mode

- **`apps/web/lib/catalogue/fetch.ts`** wraps `GET ${API_BASE}/api/catalog/storefront` in React `cache()` with Next.js Data Cache (`revalidate: 600`, tag `storefront`, `8s` timeout). It also keeps an in-process `lastKnownGood` copy to survive cold-start races while the API restarts.
- **Draft preview (`getStorefrontPreview`)** uses a separate `GET /api/admin/storefront/preview` call with `cache: 'no-store'`, explicit cookie forwarding, and no `lastKnownGood` fallback, returning a discriminated union (`draft`, `forbidden`, or `unavailable`) so unpublished edits never enter shared caches.
- **Fixture mode (`CATALOGUE_SOURCE=fixture`)** dynamically imports `apps/web/lib/catalogue/fixture.ts` (a small typed sample of products, colours, and a set) for local development and e2e tests without a running API. It throws unconditionally when `NODE_ENV === 'production'`.
- **Generated slug list (`apps/web/lib/generated/product-slugs.ts`, gitignored)** is generated by `apps/web/scripts/generate-product-slugs.mjs` from `GET /api/catalog/storefront`:
  - `prebuild`: strict mode — exits non-zero if the API is unreachable, returns non-JSON, has no products, or emits unsafe slugs.
  - `predev` and `typecheck` (and Vitest setup): runs with `--allow-stub`, emitting an empty stub marked `CATALOGUE_SLUGS_IS_STUB = true` so offline work still succeeds.
  - At runtime, `apps/web/lib/middlewareSlugs.ts` checks build-time slugs first and falls back to a TTL-cached (`30s`, `10s` error backoff, `1.5s` timeout) internal fetch to `/api/catalog/storefront` so newly published slugs resolve without rebuilding.

## 6. Security and Build Guardrails

- **Next.js hardening & media caching (`apps/web/next.config.mjs`):** `poweredByHeader: false`, `compress: false` (compression handled by reverse proxy), `dangerouslyAllowSVG` omitted (brand SVGs are served directly from `public/`), strict `images.remotePatterns` matching `apps/web/lib/imageHost.ts` (`http://localhost:8080/uploads/**` enabled only in development), and `headers()` cache policies for `/images/*`, `/videos/*`, `/logos/*` (`max-age=604800, stale-while-revalidate=2592000`) and `/icons/*` (`max-age=2592000, stale-while-revalidate=604800`). Cold-load operational helpers live in `scripts/warm-image-cache.mjs` (warms `/_next/image` via public URL and loopback API defaults) and `scripts/precompress-static.sh` (pre-compresses static assets > 1 KiB to `.gz`).
- **Backend security (`SecurityConfig.java`):** Stateless filter chain (`CSRF`, `httpBasic`, `formLogin`, `logout` disabled; `CookieMutationOriginFilter`, `JwtAuthFilter`, `MetricsAuthFilter`, `AnalyticsIdentityRateLimitFilter`), explicit CORS allowlist via required `CORS_ORIGIN` env var (startup fails if empty), `allowCredentials: true` for `HttpOnly; Secure; SameSite=Lax` `rl_session` cookies, HSTS (`2` years), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, BCrypt password hashing, and deny-by-default `.anyRequest().denyAll()`.
- **Rate limiting (`RateLimitFilter.java`):** `@Order(1)` servlet filter backed by Caffeine-bounded Bucket4j token buckets (max `10,000` buckets per map, `5` min idle eviction) returning HTTP `429` with `Retry-After` and incrementing `reinasleo.rate_limit.hit` metrics:
  - `/api/auth/**`: `10`/min/IP (plus max `2` concurrent OTP-verifying requests per IP on `POST /api/auth/register`, `POST /api/auth/link-email`, `DELETE /api/auth/me`).
  - `/api/auth/telegram/**` and `/api/auth/sso/**`: `60`/min/IP; `GET /api/auth/me/telegram-link/status`: `30`/min/IP.
  - `/api/auth/me/delete-challenge`: `3` per `15` min/IP.
  - `/api/bot/**`: `30`/min/IP; `POST /api/contact`: `3`/min/IP; `POST /api/checkout`: `5`/min/IP; `POST /api/events`: `60`/min/IP; `/api/integrations/**`: configurable via `app.rate-limit.integrations-per-minute` (default `10`/min/IP).
  - `/api/payments/yookassa/webhook` is intentionally excluded so legitimate provider retries are not dropped; `GET /api/auth/analytics-session` is rate-limited after JWT validation by `AnalyticsIdentityRateLimitFilter`.
- **Build and verification separation:** `next.config.mjs` sets `eslint.ignoreDuringBuilds: true` and `typescript.ignoreBuildErrors: true` so `next build` stays within memory limits alongside `cacheMaxMemorySize: 32 MiB`, `cpus: 2`, `memoryBasedWorkersCount: true`, `preloadEntriesOnStart: false`, `webpackMemoryOptimizations: true`, `imgOptConcurrency: 3`, and `imgOptSequentialRead: true`. Quality gates run as separate CI steps (`npm run typecheck`, `npm run lint`, `npm run build`).
- **Type strictness:** `apps/web/tsconfig.json` enables `strict: true`. `noUncheckedIndexedAccess` is deliberately disabled for now; rationale and migration plan are tracked in `apps/web/TYPE_STRICTNESS.md`.
