# Developer Onboarding

This guide covers local setup, dependency management, environment variables,
commands, generated files, and CI checks for `leo_web` (`apps/web` + `apps/api`).

## Prerequisites

- Node.js `>= 20.0.0` and npm `>= 10.0.0` (enforced by root `package.json` `engines`).
- Java `21` (Eclipse Temurin is used in CI; Gradle toolchain is pinned to `21` in `apps/api/build.gradle.kts`).
- PostgreSQL (16 in CI) for running `apps/api` locally. Flyway migrations run automatically on startup. Spring Boot tests run against an in-memory H2 database configured in PostgreSQL compatibility mode.
- Optional: Gradle on `PATH` if using root `api:dev` / `api:build` scripts; otherwise use the included `./gradlew` wrapper inside `apps/api/`.

## Install and Dual Lockfile Model

This repository intentionally maintains two npm lockfiles:

- `package-lock.json` at the repo root (npm workspaces with `"workspaces": ["apps/web"]`).
- `apps/web/package-lock.json`, a standalone lockfile used by CI (`cache-dependency-path: apps/web/package-lock.json`) and `apps/web/Dockerfile`.

Standard workspace install from the repo root:

```bash
npm install
```

Standalone frontend install (CI runs `npm ci --no-audit --no-fund` inside `apps/web`; `--workspaces=false` is used locally inside a root workspace checkout to verify standalone `apps/web/package-lock.json`):

```bash
cd apps/web
npm ci --no-audit --no-fund --workspaces=false
```

Note: `apps/web/Dockerfile` also passes `--legacy-peer-deps` to `npm ci --no-audit --no-fund --legacy-peer-deps` because of legacy peer ranges under React 19.

Whenever you add, remove, or upgrade dependencies in `apps/web/package.json`, update and commit both the root `package-lock.json` and `apps/web/package-lock.json` so workspace installs, CI, and container builds stay in sync.

## Environment Variables

Copy `apps/web/.env.example` to `apps/web/.env.local` and `apps/api/.env.example` to `apps/api/.env` (both local files are gitignored). Values below list variable **names only** — never commit real credentials, tokens, or keys.

### `apps/web`

Variables declared in `apps/web/.env.example`:

| Variable | Scope | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE` | Client + server | Public base URL of the Spring Boot API (e.g., `http://localhost:8080` in local dev; empty or same-origin when proxied). Bundled into client JS; do not store secrets in `NEXT_PUBLIC_*`. |
| `NEXT_PUBLIC_SITE_URL` | Client + server | Absolute site origin without trailing slash for metadata, canonical links, OpenGraph, and sitemap (e.g., `http://localhost:3000` in local dev). |
| `RESEND_API_KEY` | Server only | Optional Resend API key for newsletter subscription handling. |
| `RESEND_AUDIENCE_ID` | Server only | Optional Resend Audience ID. If unset while `RESEND_API_KEY` is set, subscriptions fall back to forwarding mail. |
| `REVALIDATE_SECRET` | Server only | Shared secret checked in `X-Revalidate-Secret` by `POST /api/revalidate` to trigger `revalidateTag('storefront')`. Returns `503` if unset. Must match `apps/api`. |

Additional optional build/runtime variables read by `apps/web`:

| Variable | Scope | Notes |
| --- | --- | --- |
| `API_BASE_INTERNAL` | Server only | Internal API origin read first on the server (`lib/api.ts`, `lib/middlewareSlugs.ts`, `instrumentation.ts`, `scripts/generate-product-slugs.mjs`). Use `http://127.0.0.1:8080` when targeting a local API process. |
| `CATALOGUE_SOURCE` | Server only | Set to `fixture` for API-free local dev and Playwright E2E runs. Forbidden when `NODE_ENV=production`. |
| `NEXT_PUBLIC_YM_ID` | Client + server | Optional Yandex.Metrika counter ID; also enables corresponding CSP hosts in `middleware.ts`. |
| `NEXT_PUBLIC_YANDEX_VERIFICATION` | Server/HTML | Optional Yandex search-console verification meta tag value. |
| `NEXT_PUBLIC_GOOGLE_VERIFICATION` | Server/HTML | Optional Google search-console verification meta tag value. |
| `NEXT_PUBLIC_RELEASE` | Client + server | Optional release identifier attached to client and server error reports (`apps/web/next.config.mjs` auto-populates it via `buildRelease()` when unset). |
| `RESEND_FROM` | Server only | Optional sender header used by `lib/resend.ts` when forwarding forms. |
| `NEWSLETTER_TO` | Server only | Optional destination override for forwarded newsletter signups. |
| `PREORDER_TO` | Server only | Optional destination override for forwarded preorder requests. |
| `CONTACT_TO` | Server only | Optional destination override for forwarded contact messages. |
| `STOCK_FILE` | Server only | Optional override for the marketplace stock snapshot JSON file path read by `lib/stock.ts`. |

### `apps/api`

Variables declared in `apps/api/.env.example`:

| Variable | Requirement | Notes |
| --- | --- | --- |
| `DB_URL` | Required | JDBC PostgreSQL connection URL (e.g., `jdbc:postgresql://localhost:5432/reinasleo`). |
| `DB_USER` | Required | Database username. |
| `DB_PASSWORD` | Required | Database password. |
| `JWT_SECRET` | Required | HS256 signing secret (minimum 32 bytes enforced at startup). |
| `BOT_API_SECRET` | Required | Shared secret validated in the `X-Bot-Secret` header. |
| `JWT_EXPIRATION_MS` | Required | JWT lifetime in milliseconds (no default in `application.yml`). |
| `CORS_ORIGIN` | Required | Comma-separated list of allowed browser origins. |
| `RESEND_API_KEY` | Required | Resend API key for transactional email. |
| `RESEND_FROM` | Required | Sender value for transactional email. |
| `BOT_USERNAME` | Required | Telegram bot username (without `@`) used in deep links. |
| `TELEGRAM_BOT_TOKEN` | Required | Telegram bot token for outbound messages. |
| `UPLOAD_DIR` | Optional | Override for local upload storage directory (defaults to `uploads`). |
| `WEB_REVALIDATE_URL` | Optional | Internal Next.js revalidate endpoint URL (e.g., `http://127.0.0.1:3000/api/revalidate`). |
| `REVALIDATE_SECRET` | Optional | Shared secret sent to `WEB_REVALIDATE_URL`; must match `apps/web`. |
| `METRICS_SECRET` | Required | Shared secret validated in `X-Metrics-Secret` for `GET /actuator/prometheus`. |

Additional variables referenced in `apps/api/src/main/resources/application.yml`:

- **Required (no default in `application.yml`, missing from `apps/api/.env.example`):** `PRICING_INTAKE_SECRET`. The API refuses to start without it (CI passes a placeholder value).
- **Optional (have defaults or empty fallbacks):** `PUBLIC_BASE_URL`, `SSO_PEER_ENDPOINTS_ENABLED`, `ANALYTICS_INGEST_URL`, `ANALYTICS_INGEST_SECRET`, `APP_RELEASE`, `APP_ENV`, `APP_ERRORS_FLUSH_MS`, `SITE_EVENTS_RETENTION_DAYS`, `CHECKOUT_ENABLED`, `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY`, `YOOKASSA_VAT_CODE`, `YOOKASSA_TAX_SYSTEM_CODE`, `YOOKASSA_DRAFT_EXPIRATION_MINUTES`, `YOOKASSA_PAYMENT_RECONCILE_MINUTES`, `YOOKASSA_PAYMENT_HARD_EXPIRATION_HOURS`, `YOOKASSA_SWEEP_INTERVAL_MS`. Setting `CHECKOUT_ENABLED=true` requires non-empty `YOOKASSA_SHOP_ID` and `YOOKASSA_SECRET_KEY`.

### Playwright E2E

Optional variables for `apps/web/e2e/`:

| Variable | Notes |
| --- | --- |
| `E2E_ADMIN_EMAIL` | Enables `04-admin-login.spec.ts` when paired with `E2E_ADMIN_PASSWORD` and a local admin user in PostgreSQL. |
| `E2E_ADMIN_PASSWORD` | Password paired with `E2E_ADMIN_EMAIL`. |
| `E2E_SKIP_WEB_SERVER` | Set to `1` to disable Playwright's auto-started `next dev` server and test against an already running instance. |
| `E2E_BASE_URL` | Target URL override (defaults to `http://localhost:3000`). |
| `E2E_BUILT` | Enables built-server-only checks such as `07-soft-404-status.spec.ts`. |
| `E2E_API_PROXY` | Upstream API URL used by `07-storefront-editor.spec.ts` when testing against a live API. |
| `E2E_EDITOR_TOKEN` | Optional editor token override for `07-storefront-editor.spec.ts`. |

## Local Development and Verification Commands

### Root shortcuts

```bash
npm run api:dev      # runs `gradle bootRun` in apps/api (requires Gradle on PATH)
npm run api:build    # runs `gradle build` in apps/api
npm run web:dev      # runs `npm run dev` in apps/web (http://localhost:3000)
npm run web:build    # runs `npm run build` in apps/web (strict product-slug fetch)
npm run web:start    # runs `npm start` in apps/web
```

### Backend (`apps/api`)

Using the committed Gradle wrapper (no global Gradle required):

```bash
cd apps/api
./gradlew bootRun                # start API on http://localhost:8080
./gradlew test --no-daemon       # run unit/integration tests on H2 (maxHeapSize = 1g)
./gradlew build                  # compile, test, and package jar
```

### Frontend (`apps/web`)

```bash
cd apps/web
npm run dev                      # predev generates stubs if API is down, then next dev
CATALOGUE_SOURCE=fixture npm run dev   # run storefront UI without a local API
npm run typecheck                # generate-product-slugs --allow-stub && tsc --noEmit
npm test                         # single-pass Vitest run (vitest run)
npm test -- --run                # single-pass Vitest run (CI invocation)
npx vitest                       # Vitest watch mode
npm run lint                     # runs `next lint`
npm run build                    # strict prebuild slug fetch, then next build
npm run start                    # serve production build
```

When running `eslint` directly under ESLint 9, pass `ESLINT_USE_FLAT_CONFIG=false` because the frontend uses the legacy `apps/web/.eslintrc.json` config:

```bash
cd apps/web
ESLINT_USE_FLAT_CONFIG=false npx eslint .
```

### E2E (`apps/web`)

Playwright automatically starts `next dev` with `CATALOGUE_SOURCE=fixture` unless `E2E_SKIP_WEB_SERVER` is set. See `apps/web/e2e/README.md` for scenario descriptions.

```bash
cd apps/web
npm run test:e2e                 # headless run (HTML report on failure)
npm run test:e2e:ui              # interactive Playwright UI
npm run test:e2e:debug           # headed Chromium with PWDEBUG=1
```

To verify HTTP 404 behavior against a production build (requires a running API for `npm run build`):

```bash
cd apps/web
npm run build && npm run start -- -p 3100
E2E_BUILT=1 E2E_SKIP_WEB_SERVER=1 E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test e2e/tests/07-soft-404-status.spec.ts
```

## Generated Product Slugs Workflow

`apps/web/scripts/generate-product-slugs.mjs` writes `apps/web/lib/generated/product-slugs.ts` (gitignored). `apps/web/middleware.ts` imports this module statically so edge middleware can distinguish known product slugs from invalid paths.

The script runs in two modes:

- **Soft mode (`--allow-stub`)**: invoked automatically by `predev`, `npm run typecheck`, and `apps/web/vitest.global-setup.ts`. If the API is unreachable or returns invalid/empty data, it writes a valid module with `CATALOGUE_SLUGS_IS_STUB = true` and an empty `Set`. With an empty stub, middleware lets product URLs pass through instead of returning 404 on valid products.
- **Strict mode (no flag)**: invoked by `prebuild` before `next build`. It fetches `GET /api/catalog/storefront` from `API_BASE_INTERNAL || NEXT_PUBLIC_API_BASE || NEXT_PUBLIC_SITE_URL || http://127.0.0.1:8080` and exits with code `1` if the request fails, returns non-JSON, has an empty `products` array, or contains URL-unsafe slugs.

At runtime, `apps/web/lib/middlewareSlugs.ts` resolves the internal API base using `API_BASE_INTERNAL || NEXT_PUBLIC_API_BASE || http://127.0.0.1:8080` (it intentionally does not fall back to `NEXT_PUBLIC_SITE_URL` to avoid self-looping requests).

## CI Workflow Overview

`.github/workflows/ci.yml` defines four jobs running on pushes and pull requests to `main`:

| Job | Purpose |
| --- | --- |
| `api` | Sets up Java 21 (Temurin), runs `./gradlew test --no-daemon`, and uploads `apps/api/build/reports/tests/test` on failure. |
| `web` | Sets up Node 20, installs from standalone `apps/web/package-lock.json` (`npm ci --no-audit --no-fund`), runs `npm run typecheck`, `npm test -- --run`, and informational `npm run lint` (`continue-on-error: true`). |
| `web-build` | Starts a PostgreSQL 16 service, boots the Spring Boot API from Flyway `V1` with CI placeholder env vars, waits for `http://127.0.0.1:8080/api/health`, and runs `npm run build` with `API_BASE_INTERNAL=http://127.0.0.1:8080`. |
| `e2e` | Installs Chromium, runs `npx playwright test --project=chromium --reporter=list,json` against `next dev` with `CATALOGUE_SOURCE=fixture`, prints every skipped test title, fails if skipped count exceeds `E2E_EXPECTED_SKIPPED` (currently `5`), and uploads `apps/web/test-results/` on failure. |

## Contributing and Wayfinder

- Keep pull requests focused on a single concern and verify the relevant API, web, typecheck, and test commands before requesting review.
- Update the relevant `docs/` pages and portable `.wayfinder/memory/*.md` notes whenever architecture, contracts, or workflows change.
- Never commit secrets, `.env` / `.env.local` files, logs, generated slug modules (`apps/web/lib/generated/`), test artifacts, or local Wayfinder index/lock files (`.wayfinder/index.db*`, `.wayfinder/write.lock`).
- If `wayfinder` is installed locally, run `wayfinder check` after editing `.wayfinder/memory/*.md`.
