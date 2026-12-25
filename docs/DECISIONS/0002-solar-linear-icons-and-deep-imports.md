# 0002. Solar Linear Icons via Deep Subpath Imports

- **Status**: Accepted

## Context

Admin and shared UI icons needed a uniform linear stroke style (`1.5`) consistent with the rest of the workspace, without pulling an entire icon barrel into client bundles or breaking compatibility with existing `LucideIcon` / `LucideProps` component signatures.

## Decision

1. Pin `@icons-d2/react` to exact version `0.1.0` in `apps/web/package.json` and include `'@icons-d2/react'` in `experimental.optimizePackageImports` in `apps/web/next.config.mjs`.
2. Route all UI, admin, and `WhiteThemeSwitch` icon imports through `apps/web/components/icons/index.tsx` (`63` runtime exports, plus `LucideIcon` and `LucideProps` type aliases).
3. Permit only deep subpath imports matching `@icons-d2/react/create-icon` or `@icons-d2/react/icons/<slug>-linear`; disallow barrel imports from `@icons-d2/react` and direct `react` imports inside `components/icons/index.tsx`.
4. Implement missing glyphs (such as `PencilOffIcon`) with `createIcon` at the native `1.5` stroke weight rather than mixing icon libraries inside admin/UI chrome.
5. Include the required CC BY 4.0 attribution header in `apps/web/components/icons/index.tsx`:
   `Solar Icons by 480 Design, adapted by icons-d2 (https://icons.d2studio.dev), CC BY 4.0.`
6. Keep two public storefront account components on `lucide-react` (`apps/web/app/[locale]/(shop)/account/WhiteAccountShowcase.tsx` and `apps/web/components/account/WhiteTelegramLink.tsx`), and keep editorial storefront glyphs in `apps/web/app/[locale]/wv-icons.tsx`.
7. Enforce exports, attribution, deep-only imports, `optimizePackageImports`, and migration scope via `apps/web/lib/__tests__/icons.test.tsx`.

## Consequences

- Client bundles tree-shake to only imported icon modules while retaining predictable Solar Linear geometry (`viewBox="0 0 24 24"`, native `1.5` stroke).
- Any version bump of `@icons-d2/react` must be verified against the 63 runtime exports, `MENU_ICONS`, and `icons.test.tsx` before adoption.
- New admin or shared UI components must import icons from `@/components/icons`, not directly from `lucide-react` or `@icons-d2/react`.
- CC BY 4.0 attribution remains intact in source control alongside the adapter.
