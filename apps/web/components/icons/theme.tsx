/**
 * Minimal icon entry point for the theme switch: Solar Linear icons via deep
 * subpath imports `@icons-d2/react/icons/<slug>` (no barrel import from
 * `@icons-d2/react` or `@/components/icons`).
 *
 * Solar Icons by 480 Design, adapted by icons-d2 (https://icons.d2studio.dev), CC BY 4.0.
 */
import type {IconComponent, IconProps} from '@icons-d2/react/create-icon';

export type {IconProps};
export type LucideIcon = IconComponent;

export {MoonLinear as Moon} from '@icons-d2/react/icons/moon-linear';
export {SunLinear as Sun} from '@icons-d2/react/icons/sun-linear';
export {CloudSun2Linear as SunMoon} from '@icons-d2/react/icons/cloud-sun-2-linear';
