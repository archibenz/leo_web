---
title: Next App Router and BFF Boundaries
tags: [architecture, nextjs, bff, middleware, security]
kind: fact
subject: [subject:apps/web]
created: 2026-12-25T12:24:38Z
updated: 2026-12-26T14:25:00Z
source: docs/ARCHITECTURE.md
anchors:
  - apps/web/middleware.ts:131
    sha: cb49725234fe6413
  - apps/web/next.config.mjs:7
    sha: 99d28bd6956f52f9
  - apps/web/app/api/revalidate/route.ts:31
    sha: b30abd08acd700bb
  - apps/web/app/newsletter/route.ts:23
    sha: 47ff0beeecc2b108
  - docs/ARCHITECTURE.md:79
    sha: 480441b045dec922
---

Public `/api/*` traffic is routed by the reverse proxy to `apps/api` (default local port `8080`). Next.js route handlers meant to answer browser requests directly live outside `/api/` so the proxy does not send them to Spring Boot:

- `/newsletter` (`POST`, `apps/web/app/newsletter/route.ts`): `1024` B max JSON body, `5` req/hour/IP bounded rate limiter, `no-store`, forwards valid emails via Resend.
- `/preorder` (`POST`) and `/search-index` (`GET`): sibling root handlers kept outside `next-intl` locale routing by `isApiRoute` in `apps/web/middleware.ts`.
- `/[locale]/account/analytics-access` (`GET`): forwards only the validated `rl_session` cookie to `http://127.0.0.1:8081/api/v1/auth/web-gate`.

Internal cache invalidation uses `POST /api/revalidate` (`apps/web/app/api/revalidate/route.ts`). Spring Boot calls it over loopback (`WEB_REVALIDATE_URL`, e.g. `http://127.0.0.1:3000/api/revalidate`) with `X-Revalidate-Secret`, compared against `REVALIDATE_SECRET` via `crypto.timingSafeEqual` (`503` if unset, `401` on mismatch), to call `revalidateTag('storefront')`.

`apps/web/middleware.ts` enforces:
- `next-intl` locale routing (`en`, `ru`, `localePrefix: 'always'`).
- Per-request 16-byte CSP nonce (`x-nonce`), `x-pathname`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS, and `COOP: same-origin`.
- Cookie-presence edge redirect on `/<locale>/admin` when `rl_session` is absent (Spring Security `ROLE_ADMIN` remains authoritative); authenticated exact `/<locale>/admin` redirects to `/analytics`.
- Permanent `308`/`301` redirects for retired `/white/*`, `/white/atelier`, `/product?p=<key>`, and legacy aliases, plus honest HTTP `404` status via `isDeadEnd()`.

`apps/web/next.config.mjs` sets `output: 'standalone'`, `compress: false`, `poweredByHeader: false`, `cacheMaxMemorySize: 32 MiB`, `imgOptConcurrency: 3`, `imgOptSequentialRead: true`, strict `images.remotePatterns` without `dangerouslyAllowSVG`, `optimizePackageImports`, cache headers for `/images/*`, `/videos/*`, `/logos/*`, and `/icons/*`, and temporary `307` redirects from `/white-version` to `/ru/white`. `eslint.ignoreDuringBuilds` and `typescript.ignoreBuildErrors` are enabled so `next build` stays within memory limits while lint and `typecheck` run separately.

Route-group boundaries isolate storefront JS bundles from admin/Radix chunks: `[locale]/layout.tsx` (`LocaleIntlProvider`), `(shop)/layout.tsx` (`ShopIntlProvider`), and `(admin)/layout.tsx` (`AdminIntlProvider`) slice namespaces via `apps/web/lib/clientMessages.ts`, paired with separate `'use client'` `(shop)/template.tsx` (skipping `.page-enter` on initial mount) and `(admin)/template.tsx` boundaries. On the API side, `StorefrontController` emits identity-cached SHA-256 `ETag` (`304 Not Modified`) and `WebConfig.cacheControlFilter()` sets pre-commit `Cache-Control` for `/api/catalog/*` and `/api/lookbook`.
