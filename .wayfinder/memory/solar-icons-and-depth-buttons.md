---
title: Solar Icons and Depth Buttons
tags: [design-system, icons, buttons, sidebar, ui]
kind: fact
subject: [subject:apps/web]
created: 2026-12-25T12:24:38Z
updated: 2026-12-26T14:25:00Z
source: docs/DESIGN_SYSTEM.md
anchors:
  - apps/web/components/icons/index.tsx:8
    sha: 36d3e9c6bd4e407b
  - apps/web/components/ui/button.tsx:7
    sha: 9fecc74dd434b10f
  - apps/web/components/ui/action-link.ts:13
    sha: 967877d8af84bf52
  - apps/web/components/admin/shell/nav-group.tsx:369
    sha: bd0d5584cf30ba6f
  - docs/DESIGN_SYSTEM.md:123
    sha: 11935edfec02d5ea
---

Admin UI and shared UI primitives import icons through `apps/web/components/icons/index.tsx`, backed by `@icons-d2/react` pinned at `0.1.0`:
- Exports `63` runtime Solar Linear icons (`62` aliased re-exports plus custom `createIcon`-based `PencilOffIcon` with `strokeWidth: '1.5'`) plus `LucideIcon` and `LucideProps` compatibility type aliases.
- `WhiteThemeSwitch` uses the isolated `apps/web/components/icons/theme.tsx` entry point (`Moon`, `Sun`, `SunMoon`) so public storefront bundles do not pull the 63-icon admin barrel.
- Uses deep subpath imports only (`@icons-d2/react/create-icon` and `@icons-d2/react/icons/<slug>-linear`); barrel imports from `@icons-d2/react` and direct `react` imports are prohibited in both adapters (`components/icons/index.tsx` and `components/icons/theme.tsx`).
- Carries the required CC BY 4.0 attribution (`Solar Icons by 480 Design, adapted by icons-d2 (https://icons.d2studio.dev), CC BY 4.0.`).
- Listed in `experimental.optimizePackageImports` in `apps/web/next.config.mjs`. Two public account components (`WhiteAccountShowcase.tsx`, `WhiteTelegramLink.tsx`) remain on `lucide-react`, and editorial storefront glyphs live in `apps/web/app/[locale]/wv-icons.tsx`.

Tactile depth buttons and pressed active sidebar surfaces live as unlayered CSS rules in `apps/web/app/globals.css`, defining `19` `--depth-*` / `--sidebar-l2-*` tokens alongside `2` `--sidebar-active-*` tokens across all five theme blocks:
- `apps/web/components/ui/button.tsx` applies `analytics-depth-btn-primary` (`default`), `analytics-depth-btn-destructive` (`destructive`), and `analytics-depth-btn-surface` (`outline`, `secondary`), keeping `ghost`, `link`, `white`, and `owner` unstyled by depth rules. `outline`/`ghost` use `ui-accent` rather than bare `accent`.
- `apps/web/components/ui/action-link.ts` applies `analytics-depth-btn-surface` (and `analytics-depth-btn-grouped` inside groups) for default tone only; `amber` and `warning` tones use `border-destructive/45 bg-destructive/10 shadow-none`.
- `apps/web/components/admin/shell/nav-group.tsx` renders `.analytics-sidebar-expand` on split-expandable chevrons; the recessed pocket appears only when `data-parent-active="true"`.
- Depth rules preserve Tailwind focus rings via the `--tw-ring-offset-shadow`/`--tw-ring-shadow`/`--tw-shadow` triplet, enforce `transform: none` on hover/active (nudging direct children `0.5px` down via `--tw-translate-y`), and reset `--tw-translate-y: 0px` and `transition: none` under `prefers-reduced-motion: reduce` without breaking chevron rotation.
