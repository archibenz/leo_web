---
title: Generated Product Slugs and CI
tags: [ci, onboarding, build, slugs, middleware]
kind: fact
subject: [subject:apps/web]
created: 2026-12-25T12:24:38Z
updated: 2026-12-25T12:24:38Z
source: docs/ONBOARDING.md
anchors:
  - apps/web/scripts/generate-product-slugs.mjs:44
    sha: f1a6318d5c240461
  - apps/web/package.json:7
    sha: 136765f63d40c113
  - .github/workflows/ci.yml:54
    sha: b0f5c03259c65161
  - docs/ONBOARDING.md:174
    sha: 627ae75621db2663
---

`apps/web/scripts/generate-product-slugs.mjs` writes the gitignored module `apps/web/lib/generated/product-slugs.ts`, which `apps/web/middleware.ts` imports statically because edge middleware cannot read disk or rely on external files outside standalone import tracing.

Two execution modes are configured in `apps/web/package.json` and Vitest setup:
- Soft mode (`--allow-stub`): used by `predev`, `npm run typecheck`, and `vitest.global-setup.ts`. When the API is unavailable, it writes `CATALOGUE_SLUGS_IS_STUB = true` with an empty `Set`, letting middleware pass product URLs through instead of returning 404.
- Strict mode (no flag): used by `prebuild` before `next build`. Fetches `GET /api/catalog/storefront` from `API_BASE_INTERNAL || NEXT_PUBLIC_API_BASE || NEXT_PUBLIC_SITE_URL || http://127.0.0.1:8080` (`15s` timeout) and exits `1` on fetch failure, non-JSON, empty products, or unsafe slugs.

At runtime, `apps/web/lib/middlewareSlugs.ts` checks build-time slugs first and falls back to a TTL-cached internal fetch (`API_BASE_INTERNAL || NEXT_PUBLIC_API_BASE || http://127.0.0.1:8080`, never `NEXT_PUBLIC_SITE_URL`) so newly published products resolve without rebuilding.

CI (`.github/workflows/ci.yml`) runs four jobs on pushes and pull requests to `main`:
- `api`: Java 21 (Temurin), `./gradlew test --no-daemon` against in-memory H2 in PostgreSQL mode.
- `web`: Node 20, standalone `apps/web/package-lock.json` (`npm ci --no-audit --no-fund`), `npm run typecheck` (stub slugs + `tsc --noEmit`), `npm test -- --run`, and informational `npm run lint` (`continue-on-error: true`).
- `web-build`: PostgreSQL 16 service, boots `apps/api` from Flyway `V1`, waits for `http://127.0.0.1:8080/api/health`, then runs `npm run build` against `API_BASE_INTERNAL=http://127.0.0.1:8080`.
- `e2e`: Chromium Playwright run against `next dev` with `CATALOGUE_SOURCE=fixture` and a cap on skipped tests (`E2E_EXPECTED_SKIPPED`).
