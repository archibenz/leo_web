---
title: Theme Tokens and Liquid Glass
tags: [design-system, theme, tokens, liquid-glass, css]
kind: fact
subject: [subject:apps/web]
created: 2026-12-25T12:24:38Z
updated: 2026-12-25T12:24:38Z
source: docs/DESIGN_SYSTEM.md
anchors:
  - apps/web/app/globals.css:22
    sha: 319ca7a60e991a4e
  - apps/web/lib/theme/theme-tokens.json:3
    sha: a8163beff6c92868
  - apps/web/lib/liquid-glass-optics.ts:3
    sha: 2c3af68af650f5d4
  - apps/web/lib/use-liquid-lens.ts:18
    sha: b26679e05b982c7f
  - docs/DESIGN_SYSTEM.md:14
    sha: 11935edfec02d5ea
---

`apps/web` separates two visual registers in `apps/web/app/globals.css`:
- Public editorial storefront (`.wv-root`): `--wv-*` tokens and `.wv-*` surfaces.
- Admin shell (`[data-admin-shell]`) and shared UI primitives: `--sh-*` HSL triplet tokens synced with `apps/web/lib/theme/theme-tokens.json` (`27` canonical light and dark keys; `--sh-chart-1..5` remain app-specific).

Three token names are mapped when declared in `globals.css`: `accent` becomes `--sh-ui-accent` (keeping bare `accent` reserved for storefront brand gold `#D4A574`), `accent-foreground` becomes `--sh-ui-accent-foreground`, and `sidebar-background` becomes `--sh-sidebar`. Five CSS theme blocks (`:root`, OS-dark `[data-admin-shell]`, OS-dark `data-theme="auto"`, explicit `dark` / night fallback, and explicit `light` override) drive theming via CSS variables while Tailwind `darkMode` stays `'class'`.

`apps/web/lib/theme/siteTheme.ts` defaults to `light`, persists explicit choices in `rl_theme` cookie and `rl_theme_sync` `localStorage`, restores state pre-paint via `SITE_THEME_INIT_SCRIPT`, and animates switches with a `450ms` radial circular View Transition (`280ms` fade fallback, skipped under reduced motion).

Crystal Liquid Glass powers segmented navigation and theme capsules:
- `apps/web/lib/liquid-glass-optics.ts` (`CRYSTAL_GLASS_SPEC`) computes rounded-pill signed distance displacement maps (`refractionPower: 4.0`, `domeStrength: 0.024`, `verticalRefractionGain: 1.35`, `blurPx: 0`) and specular rim PNGs (`edgeAlphaLight: 0.18`, `edgeAlphaDark: 0.15`, `bounceRatio: 0.22`). SVG backdrop refraction registers `<feImage>` + `<feDisplacementMap>` inside `<svg data-crystal-glass-defs="true">` on desktop Chromium/Edge only, with quantized dimensions and a `64`-entry LRU cache.
- `apps/web/lib/use-liquid-lens.ts` (`LIQUID_LENS_PHYSICS`) drives spring motion (`stiffness: 270`, `damping: 18.0`), squash/stretch, windup, slingshot launch, wall bounce, edge-safe clamping, cross-remount handoffs, and reduced-motion snapping.
