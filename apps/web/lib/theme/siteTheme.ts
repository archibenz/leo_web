export const SITE_THEME_COOKIE = "rl_theme";
export const SITE_THEME_SYNC_KEY = "rl_theme_sync";
export const SITE_THEME_EVENT = "rl:theme-change";
export const DEFAULT_SITE_THEME: SiteThemePreference = "light";

/** Local wall-clock window used when `prefers-color-scheme` is unavailable (e.g. older Android WebViews). */
export const NIGHT_START_HOUR = 20;
export const NIGHT_END_HOUR = 7;

export const THEME_TRANSITION_MS = 450;
export const THEME_FADING_MS = 280;

export interface ThemeTransitionOrigin {
  x: number;
  y: number;
}

interface ViewTransitionLike {
  ready?: Promise<void>;
  finished?: Promise<void>;
  skipTransition?: () => void;
}

type StartViewTransitionFn = (
  updateCallback: () => void | Promise<void>,
) => ViewTransitionLike;

let activeThemeTransitionSeq = 0;
let activeThemeVt: ViewTransitionLike | null = null;
let themeFadingTimer: number | null = null;

function clearThemeFading(): void {
  if (themeFadingTimer !== null) {
    if (typeof window !== "undefined") {
      window.clearTimeout(themeFadingTimer);
    } else {
      clearTimeout(themeFadingTimer);
    }
    themeFadingTimer = null;
  }
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.themeFading;
  }
}

export function __resetThemeTransitionStateForTests(): void {
  clearThemeFading();
  activeThemeTransitionSeq = 0;
  activeThemeVt = null;
  if (typeof document !== "undefined") {
    delete document.documentElement.dataset.themeTransition;
    delete document.documentElement.dataset.themeFading;
  }
}

export type SiteThemePreference = "auto" | "light" | "dark";
export type ResolvedSiteTheme = "light" | "dark";
export type ThemeResolutionSource = "manual" | "system" | "time";

export interface ThemeResolution {
  resolved: ResolvedSiteTheme;
  source: ThemeResolutionSource;
}

export function parseSiteThemeCookie(
  raw: string | undefined | null,
): SiteThemePreference | null {
  if (raw === "dark" || raw === "auto" || raw === "light") return raw;
  return null;
}

export function parseSiteThemePreference(
  raw: string | undefined | null,
): SiteThemePreference {
  if (raw === "dark" || raw === "auto" || raw === "light") return raw;
  return DEFAULT_SITE_THEME;
}

export function isNightHour(hour: number): boolean {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  return normalized >= NIGHT_START_HOUR || normalized < NIGHT_END_HOUR;
}

export function supportsSystemColorScheme(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  const darkMedia = window.matchMedia("(prefers-color-scheme: dark)").media;
  const lightMedia = window.matchMedia("(prefers-color-scheme: light)").media;
  return darkMedia !== "not all" || lightMedia !== "not all";
}

export function resolveEffectiveTheme(
  preference: SiteThemePreference,
  env: {systemDark: boolean; supportsSystem: boolean; hour: number},
): ThemeResolution {
  if (preference === "dark" || preference === "light") {
    return {resolved: preference, source: "manual"};
  }
  if (env.supportsSystem) {
    return {resolved: env.systemDark ? "dark" : "light", source: "system"};
  }
  return {resolved: isNightHour(env.hour) ? "dark" : "light", source: "time"};
}

export function getClientThemeResolution(
  preference: SiteThemePreference | null,
): ThemeResolution {
  const supportsSystem = supportsSystemColorScheme();
  const systemDark =
    supportsSystem &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : false;
  if (preference === null) {
    const hasAdminShell =
      typeof document !== "undefined" &&
      Boolean(document.querySelector("[data-admin-shell]"));
    if (hasAdminShell && supportsSystem) {
      return {resolved: systemDark ? "dark" : "light", source: "system"};
    }
    return {resolved: "light", source: "manual"};
  }
  return resolveEffectiveTheme(preference, {
    systemDark,
    supportsSystem,
    hour: new Date().getHours(),
  });
}

export function readSiteThemeFromCookie(): SiteThemePreference | null {
  if (typeof document === "undefined") return null;
  const match = /(?:^|;\s*)rl_theme=(dark|auto|light)(?:;|$)/.exec(document.cookie);
  return match ? (match[1] as SiteThemePreference) : null;
}

export function readPersistedSiteTheme(): SiteThemePreference | null {
  const fromCookie = readSiteThemeFromCookie();
  if (fromCookie) return fromCookie;
  try {
    const raw = window.localStorage.getItem(SITE_THEME_SYNC_KEY);
    if (raw === "dark" || raw === "auto" || raw === "light") return raw;
  } catch {
    /* storage unavailable */
  }
  return null;
}

export function readSiteThemeFromDom(): SiteThemePreference {
  if (typeof document === "undefined") return DEFAULT_SITE_THEME;
  return (
    parseSiteThemeCookie(document.documentElement.dataset.theme) ??
    readSiteThemeFromCookie() ??
    DEFAULT_SITE_THEME
  );
}

function syncThemeColorMeta(color: "#ffffff" | "#121212"): void {
  if (typeof document === "undefined" || !document.head) return;
  const existing = document.head.querySelector<HTMLMetaElement>(
    "meta[name=\"theme-color\"]:not([media])",
  );
  if (existing) {
    existing.setAttribute("content", color);
    return;
  }
  const meta = document.createElement("meta");
  meta.setAttribute("name", "theme-color");
  meta.setAttribute("content", color);
  document.head.appendChild(meta);
}

export interface ApplySiteThemeOptions {
  /**
   * When `false` (fresh unpersisted session), leaves `data-theme` absent on `<html>`
   * so storefront stays default Light while `/ru/admin` continues following OS dark mode.
   * Defaults to `true` (explicit user choice / persisted preference).
   */
  explicit?: boolean;
}

export function applySiteThemeToDocument(
  preference: SiteThemePreference,
  options?: ApplySiteThemeOptions,
): ThemeResolution {
  const explicit = options?.explicit ?? true;
  if (!explicit && preference === "light") {
    const resolution = getClientThemeResolution(null);
    if (typeof document === "undefined") return resolution;

    const root = document.documentElement;
    const metaScheme = document.querySelector<HTMLMetaElement>(
      "meta[name=\"color-scheme\"]",
    );
    delete root.dataset.theme;
    delete root.dataset.themeTime;
    const adminDark =
      resolution.source === "system" && resolution.resolved === "dark";
    metaScheme?.setAttribute("content", adminDark ? "dark" : "light");
    syncThemeColorMeta(adminDark ? "#121212" : "#ffffff");
    return resolution;
  }

  const resolution = getClientThemeResolution(preference);
  if (typeof document === "undefined") return resolution;

  const root = document.documentElement;
  const metaScheme = document.querySelector<HTMLMetaElement>(
    "meta[name=\"color-scheme\"]",
  );

  if (preference === "dark") {
    root.dataset.theme = "dark";
    delete root.dataset.themeTime;
    metaScheme?.setAttribute("content", "dark");
    syncThemeColorMeta("#121212");
  } else if (preference === "auto") {
    root.dataset.theme = "auto";
    if (resolution.source === "time" && resolution.resolved === "dark") {
      root.dataset.themeTime = "dark";
      metaScheme?.setAttribute("content", "dark");
    } else {
      delete root.dataset.themeTime;
      metaScheme?.setAttribute("content", "light dark");
    }
    syncThemeColorMeta(resolution.resolved === "dark" ? "#121212" : "#ffffff");
  } else {
    root.dataset.theme = "light";
    delete root.dataset.themeTime;
    metaScheme?.setAttribute("content", "light");
    syncThemeColorMeta("#ffffff");
  }

  return resolution;
}

export function applySiteThemeWithTransition(
  preference: SiteThemePreference,
  origin?: ThemeTransitionOrigin,
  onApply?: (resolution: ThemeResolution) => void,
): ThemeResolution {
  const nextResolution = getClientThemeResolution(preference);
  if (typeof document === "undefined" || typeof window === "undefined") {
    onApply?.(nextResolution);
    return nextResolution;
  }

  const root = document.documentElement;
  activeThemeTransitionSeq += 1;
  const seq = activeThemeTransitionSeq;

  if (activeThemeVt) {
    const prevVt = activeThemeVt;
    activeThemeVt = null;
    try {
      prevVt.skipTransition?.();
    } catch {
      /* ignore */
    }
  }

  const domThemeAttr = parseSiteThemeCookie(root.dataset.theme);
  const prevResolution: ThemeResolution =
    domThemeAttr === "auto" && root.dataset.themeTime === "dark"
      ? {resolved: "dark", source: "time"}
      : getClientThemeResolution(domThemeAttr);
  const effectiveChanged = prevResolution.resolved !== nextResolution.resolved;
  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const routeVtActive = root.dataset.vtActive === "1";

  let applied = false;
  let resultResolution = nextResolution;
  const applyNow = (): ThemeResolution => {
    applied = true;
    const res = applySiteThemeToDocument(preference);
    resultResolution = res;
    onApply?.(res);
    return res;
  };

  if (!effectiveChanged || reducedMotion || routeVtActive) {
    if (typeof root.dataset.themeTransition !== "undefined") {
      delete root.dataset.themeTransition;
    }
    clearThemeFading();
    return applyNow();
  }

  const vw = window.innerWidth || 0;
  const vh = window.innerHeight || 0;
  const x =
    origin && Number.isFinite(origin.x) ? origin.x : Math.max(0, vw - 48);
  const y = origin && Number.isFinite(origin.y) ? origin.y : 28;
  const endRadius = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y));

  const doc = document as Document & {
    startViewTransition?: StartViewTransitionFn;
  };
  const startVT =
    typeof doc.startViewTransition === "function"
      ? doc.startViewTransition.bind(doc)
      : undefined;

  if (typeof startVT === "function") {
    clearThemeFading();
    root.dataset.themeTransition = "1";

    let vt: ViewTransitionLike | undefined;
    try {
      vt = startVT(() => {
        if (activeThemeTransitionSeq !== seq) return;
        applyNow();
      });
    } catch {
      if (activeThemeTransitionSeq === seq) {
        delete root.dataset.themeTransition;
        if (!applied) return applyNow();
      }
      return resultResolution;
    }

    if (activeThemeTransitionSeq !== seq) {
      try {
        vt?.skipTransition?.();
      } catch {
        /* ignore */
      }
      return resultResolution;
    }
    activeThemeVt = vt ?? null;

    if (vt?.ready && typeof vt.ready.then === "function") {
      vt.ready
        .then(() => {
          if (activeThemeTransitionSeq !== seq) return;
          if (typeof root.animate !== "function") return;
          try {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: THEME_TRANSITION_MS,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                pseudoElement: "::view-transition-new(root)",
              },
            );
          } catch {
            /* browsers without pseudoElement WAAPI support still complete VT cleanly */
          }
        })
        .catch(() => {});
    }

    const cleanup = () => {
      if (activeThemeVt === vt) activeThemeVt = null;
      if (activeThemeTransitionSeq === seq) {
        delete root.dataset.themeTransition;
      }
    };
    if (vt?.finished && typeof vt.finished.then === "function") {
      vt.finished.then(cleanup, cleanup);
    } else {
      cleanup();
    }
    return resultResolution;
  }

  clearThemeFading();
  root.dataset.themeFading = "1";
  const result = applyNow();
  themeFadingTimer = window.setTimeout(() => {
    themeFadingTimer = null;
    delete root.dataset.themeFading;
  }, THEME_FADING_MS);
  return result;
}

export function persistSiteThemePreference(
  preference: SiteThemePreference,
): void {
  if (typeof document !== "undefined") {
    const secure =
      typeof window !== "undefined" && window.location?.protocol === "https:"
        ? "; Secure"
        : "";
    document.cookie = `${SITE_THEME_COOKIE}=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }

  try {
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, preference);
  } catch {
    /* storage unavailable — cookie still persists preference */
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<SiteThemePreference>(SITE_THEME_EVENT, {
        detail: preference,
      }),
    );
  }
}

/**
 * Synchronous pre-paint initializer: keeps <meta name="color-scheme"> and `data-theme`
 * aligned across dynamic SSR and SSG (`●`) HTML. Unpersisted sessions leave `data-theme`
 * absent (storefront defaults Light, `/ru/admin` follows OS dark mode); explicit `light`,
 * `dark`, or `auto` selections read from cookie (`rl_theme`) and `localStorage`
 * (`rl_theme_sync`) before first paint set `data-theme` accordingly. In `auto`, activates
 * `data-theme-time="dark"` on legacy devices without `prefers-color-scheme` during
 * 20:00-07:00 local time. Mutates attributes ONLY.
 */
export const SITE_THEME_INIT_SCRIPT =
  "(function(){try{var r=document.documentElement,m=document.querySelector(\"meta[name=color-scheme]\"),t=r.getAttribute(\"data-theme\");if(t!==\"dark\"&&t!==\"auto\"&&t!==\"light\"){var cm=/(?:^|;\\s*)rl_theme=(dark|auto|light)(?:;|$)/.exec(document.cookie);if(cm){t=cm[1]}else{try{var ls=window.localStorage.getItem(\"rl_theme_sync\");if(ls===\"dark\"||ls===\"auto\"||ls===\"light\")t=ls}catch(e){}}}if(t===\"dark\"){r.setAttribute(\"data-theme\",\"dark\");r.removeAttribute(\"data-theme-time\");if(m)m.setAttribute(\"content\",\"dark\");return}if(t===\"light\"){r.setAttribute(\"data-theme\",\"light\");r.removeAttribute(\"data-theme-time\");if(m)m.setAttribute(\"content\",\"light\");return}if(t===\"auto\"){r.setAttribute(\"data-theme\",\"auto\");var mm=window.matchMedia,s=typeof mm===\"function\"&&(mm(\"(prefers-color-scheme: dark)\").media!==\"not all\"||mm(\"(prefers-color-scheme: light)\").media!==\"not all\");if(!s){var h=(new Date).getHours();if(h>=20||h<7){r.setAttribute(\"data-theme-time\",\"dark\");if(m)m.setAttribute(\"content\",\"dark\");return}}r.removeAttribute(\"data-theme-time\");if(m)m.setAttribute(\"content\",\"light dark\");return}r.removeAttribute(\"data-theme\");r.removeAttribute(\"data-theme-time\");if(m)m.setAttribute(\"content\",\"light\")}catch(e){}})();";
