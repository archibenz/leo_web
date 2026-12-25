# Design System

This document describes the visual registers, theme architecture, optical glass primitives, tactile depth controls, icon adapter, and contract tests in `apps/web`.

## 1. Dual Visual Registers

The frontend maintains two intentionally distinct visual registers backed by CSS custom properties in `apps/web/app/globals.css`:

| Register | Scope | Token prefix | Primitive surface | Icons |
| --- | --- | --- | --- | --- |
| Public editorial storefront | Storefront routes wrapped in `.wv-root` | `--wv-*` (helpers in `apps/web/app/[locale]/wv-palette.ts`) | `.wv-*` classes; `Button` `variant="white"` (`.wv-btn`) and `variant="owner"` (`.wv-owner-link`) | Custom hairline and mask SVGs in `apps/web/app/[locale]/wv-icons.tsx` |
| Admin and shared UI | `/admin` shell (`[data-admin-shell]`) and shared UI primitives | `--sh-*` HSL triplets from `apps/web/lib/theme/theme-tokens.json` | Radix-based primitives under `apps/web/components/ui/`, depth controls, Crystal Liquid Glass | Solar Linear icons via `apps/web/components/icons/index.tsx` |

### Shared `--sh-*` Token Palette

`apps/web/lib/theme/theme-tokens.json` defines **27** canonical HSL triplet tokens shared with the companion analytics application mounted under `/analytics`, covering both `light` (matching the storefront White palette) and `dark` (monochrome dark palette).

Three token names are mapped when declared in `apps/web/app/globals.css`:

| `theme-tokens.json` key | CSS variable in `globals.css` | Reason |
| --- | --- | --- |
| `accent` | `--sh-ui-accent` | Bare `accent` in `apps/web/tailwind.config.ts` is storefront brand gold (`#D4A574`); separating `ui-accent` prevents hover highlights from turning gold |
| `accent-foreground` | `--sh-ui-accent-foreground` | Paired foreground for `--sh-ui-accent` |
| `sidebar-background` | `--sh-sidebar` | Matches Tailwind `sidebar` color mapping |

Chart palette variables (`--sh-chart-1` through `--sh-chart-5`) are intentionally outside the shared 27-token table because series colors carry domain meaning in the admin dashboard.

Token parity and hygiene are enforced automatically by:
- `apps/web/lib/theme/__tests__/themeTokens.test.ts` (27 light and dark tokens match `globals.css`)
- `apps/web/components/ui/__tests__/no-bare-accent.test.ts` (prevents bare `accent` utility classes on UI primitives)
- `apps/web/components/ui/__tests__/no-bare-registry-name.test.ts` (prevents default English `aria-label`/`sr-only` names from unlocalized primitives)
- `apps/web/app/[locale]/(admin)/admin/__tests__/paletteCompliance.test.ts` (blocks legacy dark palette variables and raw Tailwind/hex/rgb colors in covered admin files)

Tailwind `darkMode` stays `'class'`; dark mode is driven strictly through CSS custom properties rather than `dark:` utility classes.

## 2. Theme Switching and CSS Theme Blocks

Theme state and transitions live in `apps/web/lib/theme/siteTheme.ts` and `apps/web/app/[locale]/WhiteThemeSwitch.tsx`.

### Five CSS Theme Blocks

All theme tokens, pressed-surface tokens, and Liquid Glass tokens are declared across five blocks in `apps/web/app/globals.css`:

1. `:root` — default light palette (storefront White + light admin tokens).
2. `@media (prefers-color-scheme: dark)` -> `html:has([data-admin-shell])` — when no explicit theme attribute is set, the admin shell (including body-portaled Radix overlays) follows the OS dark scheme while the public storefront remains light.
3. `@media (prefers-color-scheme: dark)` -> `html[data-theme="auto"]` — explicit `auto` follows OS dark mode across both storefront and admin.
4. `html[data-theme="dark"], html[data-theme="auto"][data-theme-time="dark"]` — explicit `dark` mode, plus local night-window fallback (`20:00`–`07:00`) when `prefers-color-scheme` is unavailable.
5. `html[data-theme="light"], html[data-theme="light"]:has([data-admin-shell])` — explicit `light` override beats OS dark mode on both storefront and admin.

### Persistence and Pre-Paint Initialization

- **Default**: `DEFAULT_SITE_THEME = "light"`. Fresh unpersisted sessions leave `data-theme` unset so the storefront renders light and `[data-admin-shell]` follows OS preference. In `WhiteThemeSwitch` with `variant="menu"`, an unpersisted session visually highlights `auto` until the user selects a mode.
- **Cookie & storage**: explicit choices write the `rl_theme` cookie (`Path=/; Max-Age=31536000; SameSite=Lax`, plus `; Secure` on HTTPS), mirror to `localStorage` under `rl_theme_sync`, and dispatch the `rl:theme-change` window event.
- **Pre-paint sync**: `SITE_THEME_INIT_SCRIPT` synchronously restores `data-theme`, `data-theme-time`, and `<meta name="color-scheme">` before first paint across SSR and static pages.

### Radial Circular View Transition

`applySiteThemeWithTransition` animates effective light/dark changes using a `450ms` (`THEME_TRANSITION_MS`) radial circular `clipPath` expansion from the toggle center to the farthest viewport corner:

- Easing: `cubic-bezier(0.22, 1, 0.36, 1)` on `::view-transition-new(root)`.
- Scoping: enabled only under `html[data-theme-transition="1"]`, keeping route View Transitions (`html[data-vt-active="1"]`) separate and avoiding persistent `view-transition-name` rules at rest.
- Fallback: browsers without `document.startViewTransition` crossfade background, text, and border colors for `280ms` (`THEME_FADING_MS`) via `html[data-theme-fading="1"]`.
- Reduced motion / conflict guard: skips animation when the effective theme is unchanged, `prefers-reduced-motion: reduce` is active, or a route View Transition is running.

`WhiteThemeSwitch` exposes three variants (`footer`, `account`, `menu`), all rendered with the Crystal Liquid Glass capsule (`.analytics-theme-capsule`, `.analytics-theme-thumb`, `[data-glass-rim="true"]`) and vertical-only hit-area extensions (`inset: -8px 0`) so adjacent targets do not overlap horizontally.

## 3. Crystal Liquid Glass

Crystal Liquid Glass powers segmented navigation and theme capsules via `apps/web/lib/liquid-glass-optics.ts` and `apps/web/lib/use-liquid-lens.ts`. Consumers include `LiquidGlassNav`, `SegmentedControl`, `SectionSubnav`, `StorefrontSectionNav`, and `WhiteThemeSwitch`.

### Optical Specification (`CRYSTAL_GLASS_SPEC`)

| Constant | Value | Purpose |
| --- | --- | --- |
| `strength` | `0.5` | Global displacement strength multiplier |
| `refractionPower` | `4.0` | Edge refraction falloff exponent (`ratio^refractionPower`) |
| `domeStrength` | `0.024` | Subtle inner dome refraction coefficient |
| `verticalRefractionGain` | `1.35` | Displacement amplitude multiplier relative to element height |
| `edgeAlphaDark` | `0.15` | Peak rim specular opacity in dark theme |
| `edgeAlphaLight` | `0.18` | Peak rim specular opacity in light theme |
| `featherPx` | `4.2` | Gaussian rim falloff width |
| `pillPeakPx` | `1.7` | Peak rim distance for compact pills (`qH <= 40`) |
| `largePeakPx` | `2.4` | Peak rim distance for taller tracks (`qH > 40`) |
| `pillSigmaScale` | `0.68` | Gaussian width scale for compact pills |
| `bounceRatio` | `0.22` | Opposite-edge bounce highlight ratio |
| `blurPx` | `0` | Zero Gaussian blur (refraction + saturation carry the lens effect) |

### Displacement, Rim, and SVG Filter Pipeline

- **Geometry**: `evaluateRoundedRect` computes the signed distance `d` and outward unit normal `(nx, ny)` for pill geometry (`r = qH / 2`).
- **Displacement field**: `computeRatio6Displacement` sums rim refraction (`0.24 * strength * ratio^4.0`) and dome curvature (`domeStrength * strength * ratio^1.35`), gated by `smoothstep(2.0, -1.0, sdOut)` and scaled by `minHalf * 2 * verticalRefractionGain`. Vectors are encoded into red/green channels of a PNG data URL.
- **Specular rim**: `computeSoftRimAlpha` applies a directional highlight along `-(nx + ny) * Math.SQRT1_2` with `bounceRatio: 0.22` and anti-aliased edge attenuation, rendered at DPR clamped to `1..2`.
- **Two SVG primitives**: each registered filter mounts `<feImage>` (displacement map) and `<feDisplacementMap>` (`xChannelSelector="R"`, `yChannelSelector="G"`) inside a shared hidden `<svg data-crystal-glass-defs="true"><defs>` host.
- **Browser gate**: `canUseSvgBackdropRefraction()` enables SVG backdrop displacement on Chromium/Edge desktop user agents (excluding `CriOS`, `FxiOS`, and `EdgiOS`). Other browsers still receive the specular rim and CSS backdrop filter.
- **Quantization & LRU cache**: asset sizes are quantized to `qW = max(28, round(w / 4) * 4)` and `qH = max(24, round(h / 2) * 2)`. `assetCache` holds up to `64` entries (`MAX_CACHE_ENTRIES`), removing evicted `<filter>` nodes from the shared `<defs>`.
- **Theme subscription**: `subscribeGlassThemeChange` watches `data-theme` and `data-theme-time` mutations plus `prefers-color-scheme: dark` changes and refreshes optics immediately.

### CSS Backdrop Filters

| State | Token | Value |
| --- | --- | --- |
| Rest | `--glass-thumb-filter` | `saturate(1.32) contrast(1.05) brightness(1.05)` |
| Lifted (`[data-lifted="true"]`) | `--glass-thumb-filter-lifted` | `saturate(1.38) contrast(1.06) brightness(1.06)` |

### Spring Physics (`LIQUID_LENS_PHYSICS`)

`useLiquidLens` animates position, size, squash/stretch, windup, slingshot launch, wall bounce, and cross-remount handoff:

| Parameter | Value |
| --- | --- |
| `stiffness` | `270` |
| `damping` | `18.0` |
| `stretchGain` / `maxStretch` | `0.00054` / `0.26` |
| `holdScaleX` / `holdScaleY` | `1.07` / `1.15` |
| `windupDuration` / `windupPullMaxPx` | `0.042` s / `2.5` px |
| `slingshotLaunchMin` / `Gain` / `Max` | `160` / `1.6` / `360` |
| `slingshotSquash` | `0.09` |
| `wallRestitution` / `wallCushionPx` | `0.28` / `0` |
| `wallImpactSquashGain` / `maxWallSquash` | `0.00028` / `0.11` |

When bounded and neither dragging nor holding, `stepLiquidLensSpring` clamps horizontal scale to `maxSafeSx = w > 0 ? 1 + (edgeMargin * 2) / w : 1` so the lens cannot stretch outside its track. Cross-remount handoffs retain up to `16` entries with a `2000ms` TTL. When `prefers-reduced-motion: reduce` matches, motion snaps directly to the target rect.

## 4. Tactile Depth Buttons and Pressed Active Sidebar

Non-toggle actions, form triggers, and active sidebar items use recessed tactile surfaces defined as unlayered CSS rules in `apps/web/app/globals.css` (deliberately outside `@layer` so they override base Tailwind utilities reliably).

### Token Inventory

All five theme blocks declare **19** `--depth-*` and `--sidebar-l2-*` tokens alongside **2** `--sidebar-active-*` tokens:

- **Active sidebar surface (2)**: `--sidebar-active-bg`, `--sidebar-active-shadow` (5-layer stack led by `inset 0 2px 5px` in light themes and `inset 0 2px 6px` in dark themes).
- **L1->L2 expand pocket (4)**: `--sidebar-l2-bg`, `--sidebar-l2-shadow`, `--sidebar-l2-open-bg`, `--sidebar-l2-open-shadow`.
- **Standard surface button (4)**: `--depth-btn-bg`, `--depth-btn-hover-bg`, `--depth-btn-shadow`, `--depth-btn-active-shadow`.
- **Primary button (5)**: `--depth-primary-bg`, `--depth-primary-hover-bg`, `--depth-primary-pressed-bg`, `--depth-primary-shadow`, `--depth-primary-pressed-shadow`.
- **Destructive button (6)**: `--depth-danger-bg`, `--depth-danger-hover-bg`, `--depth-danger-pressed-bg`, `--depth-danger-fg`, `--depth-danger-shadow`, `--depth-danger-pressed-shadow`.

### Consumers

- `apps/web/components/ui/button.tsx` — `default` (`analytics-depth-btn-primary`), `destructive` (`analytics-depth-btn-destructive`), `outline` and `secondary` (`analytics-depth-btn-surface`).
- `apps/web/components/ui/action-link.ts` — default tone of `actionLinkClass` (`analytics-depth-btn-surface`, plus `analytics-depth-btn-grouped` when `withinGroup: true`).
- `apps/web/components/ui/select.tsx` — `SelectTrigger` (`analytics-control analytics-depth-btn analytics-depth-btn-surface`).
- `apps/web/components/admin/shell/custom-sidebar-trigger.tsx` — wraps `SidebarTrigger` with `variant="outline"`, localized `aria-label`, and `size-11 md:size-9` hit target.
- `apps/web/components/admin/shell/nav-group.tsx` and `apps/web/components/admin/shell/app-shared.tsx` — `.analytics-sidebar-nav-item` on L1/L2 links and `.analytics-sidebar-expand` on split-expandable L1->L2 chevrons.

### Interaction and Cascade Contracts

- **Ring-safe `box-shadow` triplet**: every depth and sidebar shadow rule updates `--tw-shadow` and `--tw-shadow-colored` and outputs `box-shadow: var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), var(--tw-shadow)` so keyboard focus rings compose cleanly instead of being overwritten.
- **Transparent borders and tint opt-out**: `.analytics-depth-btn:not([data-depth-tint='true'])` sets `border-color: transparent` so the 1px outer ring inside the shadow stack draws the edge. Controls that need a custom tinted border set `data-depth-tint="true"`.
- **Zero hover `-1px` jump**: `.analytics-depth-btn:hover`, `:active`, and `.analytics-control.analytics-depth-btn:is(:hover, :active)` enforce `transform: none`. Only direct children nudge downward (`--tw-translate-y: 0.5px`) while pressed or open (`:active`, `[data-state='open']`, `[aria-expanded='true']`), composing with `var(--tw-translate-x, 0)` and `var(--tw-rotate, 0)`.
- **Reduced motion**: standalone `@media (prefers-reduced-motion: reduce)` blocks for `.analytics-depth-btn` and `.analytics-sidebar-expand` reset `--tw-translate-y: 0px` and `transition: none` without setting `transform: none;`, preserving chevron rotation states.
- **L1->L2 expand chevron pocket**: `.analytics-sidebar-expand` receives the recessed pocket only when `[data-parent-active='true']` (deepening to `--sidebar-l2-open-bg` / `--sidebar-l2-open-shadow` on `:active` or `[aria-expanded='true']`). Inactive parents (`[data-parent-active='false']`) stay transparent at rest and use `hsl(var(--sh-sidebar-accent) / 0.7)` on hover.

### Exclusions

Depth button styling is intentionally excluded from:
- Liquid Glass toggles (`LiquidGlassNav`, `SegmentedControl`, `SectionSubnav`, `WhiteThemeSwitch`)
- `.analytics-info-trigger` (borderless help trigger with a `6px` hover bridge)
- `Button` variants `ghost`, `link`, `white`, and `owner`
- `actionLinkClass` attention tones (`amber` / `warning`, rendered with `border-destructive/45 bg-destructive/10 shadow-none`)
- Profile avatar (`NavUser` `Avatar` / `AvatarFallback`)

## 5. Solar Linear Icons

Admin UI, shared UI primitives, and `WhiteThemeSwitch` use `@icons-d2/react` pinned to `0.1.0` in `apps/web/package.json` through a single adapter module: `apps/web/components/icons/index.tsx`.

- **Attribution (CC BY 4.0)**: `apps/web/components/icons/index.tsx` carries the required notice verbatim:
  `Solar Icons by 480 Design, adapted by icons-d2 (https://icons.d2studio.dev), CC BY 4.0.`
- **Exports**: **63** runtime icon exports (`62` aliased re-exports plus `1` custom `createIcon`-based `PencilOffIcon` composing `PenLinear` with a diagonal slash), along with compatibility type aliases `LucideIcon` and `LucideProps`.
- **Deep subpath imports only**: every import matches `@icons-d2/react/create-icon` or `@icons-d2/react/icons/<slug>-linear`. Barrel imports from `@icons-d2/react` and direct `react` imports are prohibited in `apps/web/components/icons/index.tsx`.
- **Stroke weight**: native `1.5` linear stroke weight (`strokeWidth: '1.5'` on custom `PencilOffIcon`).
- **Bundling optimization**: `apps/web/next.config.mjs` includes `'@icons-d2/react'` (and `'lucide-react'`) in `experimental.optimizePackageImports`.
- **Storefront exceptions**:
  - Two public account components remain on `lucide-react`: `apps/web/app/[locale]/(shop)/account/WhiteAccountShowcase.tsx` and `apps/web/components/account/WhiteTelegramLink.tsx`.
  - Editorial storefront glyphs remain custom inline/masked SVGs in `apps/web/app/[locale]/wv-icons.tsx`.

## 6. Automated Contract Tests

| Test file | Enforces |
| --- | --- |
| `apps/web/lib/__tests__/icons.test.tsx` | All 63 runtime exports and `MENU_ICONS` render valid Solar Linear `<svg data-icon="...-linear" viewBox="0 0 24 24">`; CC BY 4.0 notice; deep-only imports; `optimizePackageImports`; zero `lucide-react` in UI/admin/`WhiteThemeSwitch` |
| `apps/web/lib/__tests__/liquid-glass-optics.test.ts` | `CRYSTAL_GLASS_SPEC`, displacement field math, rim alpha, browser SVG gate, LRU cache eviction, theme observer subscription |
| `apps/web/lib/__tests__/use-liquid-lens.test.ts` | `LIQUID_LENS_PHYSICS`, spring integration, windup/slingshot, wall restitution, `maxSafeSx` clamping, rubber-banding, handoff cache, reduced motion |
| `apps/web/lib/theme/__tests__/themeTokens.test.ts` | All 27 tokens in `theme-tokens.json` match `:root` and `html:has([data-admin-shell])` in `globals.css` |
| `apps/web/lib/theme/__tests__/siteTheme.test.ts` | Default `light`, cookie/`localStorage` persistence, `SITE_THEME_INIT_SCRIPT`, OS/time resolution, `450ms` View Transition and `280ms` fallback |
| `apps/web/components/ui/__tests__/section-subnav.test.tsx` | `SectionSubnav`, `StorefrontSectionNav`, `LiquidGlassNav`, `SegmentedControl`, `actionLinkClass` depth vs attention tones, primitive source hygiene |
| `apps/web/components/ui/__tests__/no-bare-accent.test.ts` | Managed UI primitives never use bare `accent` utility classes (must use `ui-accent` or `sidebar-accent`) |
| `apps/web/components/ui/__tests__/no-bare-registry-name.test.ts` | Inventory of built-in English `aria-label`/`sr-only` strings in `components/ui/*` and required `aria-label` overrides at call sites |
| `apps/web/app/[locale]/(admin)/admin/__tests__/paletteCompliance.test.ts` | Covered admin files contain no legacy dark tokens (`var(--accent)`, `var(--paper*)`, `var(--ink*)`, gold hex) and no raw Tailwind/hex/rgb colors |
| `apps/web/components/admin/shell/__tests__/nav-group.test.tsx` | Sidebar grouping, split-chevron expand button class `analytics-sidebar-expand`, and `data-parent-active` pocket state |
