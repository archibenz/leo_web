# 0001. Dual Visual Registers and Shared Token Parity

- **Status**: Accepted

## Context

The application serves two visually distinct surfaces inside one Next.js codebase:

1. The public editorial storefront (white/monochrome editorial layout, sharp rectangular CTAs, hairline custom glyphs).
2. The admin workspace and shared UI primitives (rounded cards, tactile depth buttons, Crystal Liquid Glass controls, and visual continuity with the companion analytics dashboard mounted under `/analytics`).

Previously, bare Tailwind `accent` referenced storefront brand gold (`#D4A574`), which collided with UI primitives expecting `accent` to be a neutral hover surface. Raw Tailwind color utilities and legacy dark tokens could also leak into admin screens, breaking automatic light/dark switching.

## Decision

1. Separate the two registers explicitly in `apps/web/app/globals.css`:
   - Storefront styles stay under `.wv-*` classes and `--wv-*` variables (exported for inline styling via `apps/web/app/[locale]/wv-palette.ts`), using `Button` variants `white` and `owner`.
   - Admin and shared UI styles read the 27 canonical HSL triplet tokens from `apps/web/lib/theme/theme-tokens.json` with the `--sh-*` prefix.
2. Keep bare `accent` reserved for storefront gold and map the UI primitive hover surface to `--sh-ui-accent` (`ui-accent` in Tailwind) and sidebar background to `--sh-sidebar`.
3. Enforce dark/light switching across five CSS blocks in `globals.css`, keeping `tailwind.config.ts` at `darkMode: 'class'` so unpersisted storefront sessions stay light while `[data-admin-shell]` follows OS color scheme.
4. Guard boundaries with automated unit tests: `themeTokens.test.ts`, `no-bare-accent.test.ts`, `no-bare-registry-name.test.ts`, and `paletteCompliance.test.ts`.

## Consequences

- Admin UI and the companion analytics dashboard share identical light/dark token values and transition seamlessly without touching storefront gold styles.
- Updating any shared `--sh-*` token requires updating `theme-tokens.json`, `globals.css`, and the companion analytics token table together, otherwise parity tests fail.
- Adding a new UI primitive or migrating an admin file requires using `ui-accent` and semantic tokens rather than bare `accent`, `dark:`, or raw color classes.
