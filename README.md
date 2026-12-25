# leo_web

REINASLEO web application.

- `apps/web/` — Next.js 15.5.29 (React 19) frontend
- `apps/api/` — Spring Boot 3.5.16 (Java 21) backend

## Local

```bash
npm install
npm run api:dev    # http://localhost:8080
npm run web:dev    # http://localhost:3000
```

`apps/web/lib/generated/product-slugs.ts` is generated, not committed: `predev`,
`prebuild` and the vitest setup write it. In a fresh clone `tsc --noEmit` therefore
fails on a missing module until one of them has run — start the dev server or run the
tests once first.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/ONBOARDING.md](docs/ONBOARDING.md) | Local setup, environment variable names, scripts, and CI checks |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Monorepo structure, routing, API/BFF boundaries, and security guardrails |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Visual registers, theme tokens, Liquid Glass, depth buttons, and Solar Linear icons |
| [docs/DECISIONS/README.md](docs/DECISIONS/README.md) | Architecture Decision Records (ADRs) |
| [apps/web/e2e/README.md](apps/web/e2e/README.md) | Playwright E2E test scenarios |
| [apps/web/TYPE_STRICTNESS.md](apps/web/TYPE_STRICTNESS.md) | TypeScript strictness notes (`noUncheckedIndexedAccess`) |

Portable, repository-anchored architecture notes live in `.wayfinder/memory/`. Derived index and runtime lock files (`.wayfinder/index.db*`, `.wayfinder/write.lock`) are gitignored.
