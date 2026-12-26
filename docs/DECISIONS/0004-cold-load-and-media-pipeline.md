# 0004. Cold-Load Isolation, Media Prioritization, and Caching Pipeline

- **Status**: Accepted

## Context

Initial cold loads on the public storefront suffered from oversized SSR HTML payloads, admin/Radix chunk references leaking into public route manifests via shared client boundaries, delayed first-screen paint from initial-mount `.page-enter` / `.wv-rise` animations and unprioritized media, and missing conditional caching on storefront API responses and static assets.

## Decision

1. **Storefront JS bundle and SSR payload isolation:**
   - Split client translation providers into dedicated route-group boundaries: `LocaleIntlProvider` (`apps/web/components/i18n/LocaleIntlProvider.tsx`, base namespaces via `pickBaseMessages`), `ShopIntlProvider` (`apps/web/components/i18n/ShopIntlProvider.tsx`, storefront namespaces via `pickShopMessages`), and `AdminIntlProvider` (`apps/web/components/i18n/AdminIntlProvider.tsx`, admin namespaces via `pickAdminMessages`), backed by `apps/web/lib/clientMessages.ts`.
   - Keep `apps/web/app/[locale]/(admin)/template.tsx` as its own `'use client'` boundary matching `(shop)/template.tsx` so Next.js 15 Flight does not merge admin or Radix UI client-reference manifests into public storefront routes.
   - Extract the three theme switcher icons (`Moon`, `Sun`, `SunMoon`) into `apps/web/components/icons/theme.tsx` using deep `@icons-d2/react/icons/<slug>-linear` subpath imports for `WhiteThemeSwitch` instead of importing the 63-icon admin barrel (`@/components/icons`).
   - Dynamically load `GiveawayBanner` inside `apps/web/app/[locale]/WhiteHeader.tsx` (`next/dynamic`).
   - Remove the duplicate `<WhiteHeader>` `<Suspense fallback>` in `apps/web/app/[locale]/WhiteChrome.tsx` (isolating `useSearchParams()` inside a null-rendering `ShopCatReader` `<Suspense fallback={null}>` and resetting `shopCat` when leaving `/shop`) and remove `loading="eager"` from both theme wordmark `<Image>` elements in `WhiteHeader` so React 19 Fizz does not hoist SVG `Link: rel=preload` headers.
   - Verified standalone SSR HTML on `/ru` drops from `923.7 KiB` raw / `295.1 KiB` gz5 to `663.0 KiB` raw / `212.4 KiB` gz5, with `0` admin/Radix chunks emitted.

2. **Perceived first-screen speed and media prioritization:**
   - Skip `.page-enter` on initial mount in `apps/web/app/[locale]/(shop)/template.tsx` (`ShopTemplate`), preserving the enter animation only on client-side soft navigations (when `document.documentElement.dataset.vtActive !== '1'`).
   - Defer `WhiteHeroVideo` (`apps/web/app/[locale]/WhiteHeroVideo.tsx`) until window load (with a `400ms` fallback timer), intersection, and effective DOM visibility (`isEffectivelyVisible` holds playback at `time = 0` behind `display: none`, `visibility: hidden`, or `opacity < 0.99` ancestors even without `.page-enter`), respect `navigator.connection?.saveData` in both `WhiteHeroVideo.tsx` and `apps/web/lib/useVisibleVideo.ts`, and emit responsive hero AVIF `<link rel="preload" as="image" fetchPriority="high">` hints (`(min-width: 1024px)` and `(max-width: 1023px)`) in `apps/web/app/[locale]/WhiteShowcase.tsx`.
   - Remove decorative `.wv-tiles` placeholders and above-the-fold `.wv-rise` delays (hero text overlay, featured `WhiteShowcase` cards, `WhiteShopShowcase` cards, `WhitePdpShowcase` gallery/info, and `WhiteProductCard` when `priority || eager`).
   - Apply a tiny (`< 220 B`) warm SVG blur placeholder (`WARM_BLUR_DATA_URL` in `apps/web/lib/imageBlur.ts`) across storefront cards and inline PDP gallery frames (omitted on the full-screen PDP lightbox so dark-mode zoom does not flash cream while loading `q=85`).
   - Standardize storefront and PDP primary gallery image `quality={75}` (keeping PDP zoom lightbox frames at `quality={85}`), and tune `priority`, `fetchPriority="high"`, and responsive `sizes` across `WhiteSetsShowcase.tsx`, `WhiteLookbookShowcase.tsx`, `WhiteShopShowcase.tsx`, and `WhitePdpShowcase.tsx`.
   - Re-encode `apps/web/public/videos/white/sets-static.mp4` (`720x960` `+faststart`, `849.2 KiB`) with matching `apps/web/public/images/white/sets-static.avif` and `apps/web/public/images/white/sets-static.webp` poster stills.

3. **Backend conditional caching and asset warm-up primitives:**
   - Add identity-cached SHA-256 `ETag` generation and `If-None-Match` -> `304 Not Modified` handling to `StorefrontController` (`apps/api/src/main/java/com/reinasleo/api/controller/StorefrontController.java`).
   - Register `cacheControlFilter()` in `apps/api/src/main/java/com/reinasleo/api/config/WebConfig.java` to set `Cache-Control` before Tomcat commits large responses (`public, max-age=60, stale-while-revalidate=300` for `/api/catalog/*`, `public, max-age=300` for `/api/lookbook`), replacing duplicate `Cache-Control` headers and downgrading uncommitted `>= 400` responses to `no-store`.
   - Update `apps/web/next.config.mjs` to `imgOptConcurrency: 3`, `cacheMaxMemorySize: 32 * 1024 * 1024` (`32 MiB`), and add `/icons/:path*` `Cache-Control: public, max-age=2592000, stale-while-revalidate=604800` alongside `/images/:path*`, `/videos/:path*`, and `/logos/:path*` (`public, max-age=604800, stale-while-revalidate=2592000`).
   - Provide `scripts/warm-image-cache.mjs` (defaulting to public `https://reinasleo.com` and loopback `http://127.0.0.1:8080` to warm `/_next/image` AVIF/WebP variants) and `scripts/precompress-static.sh` (pre-compressing static `.js`, `.css`, `.svg`, `.json`, `.txt`, `.xml` assets larger than 1 KiB into `.gz`).

## Consequences

- Public storefront routes stay isolated from admin and Radix UI client chunks, reducing initial HTML and JS transfer without changing route structure or auth boundaries.
- First-screen media paints immediately using preloaded AVIF/WebP posters and warm SVG blur placeholders before deferred hero video playback starts, while `Save-Data` and `prefers-reduced-motion` clients skip video downloads altogether.
- Any new icon added to `WhiteThemeSwitch` must remain a deep subpath import in `apps/web/components/icons/theme.tsx` with CC BY 4.0 attribution enforced by `apps/web/lib/__tests__/icons.test.tsx`.
- Conditional `304` responses and pre-commit `Cache-Control` headers rely on `StorefrontController` returning a cached `StorefrontResponse` reference; if `StorefrontCaches` is bypassed, `ETag` recomputes from JSON serialization.
