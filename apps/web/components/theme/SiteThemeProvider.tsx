"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {flushSync} from "react-dom";
import {
  DEFAULT_SITE_THEME,
  SITE_THEME_EVENT,
  SITE_THEME_SYNC_KEY,
  applySiteThemeToDocument,
  applySiteThemeWithTransition,
  parseSiteThemeCookie,
  parseSiteThemePreference,
  persistSiteThemePreference,
  readPersistedSiteTheme,
  readSiteThemeFromCookie,
  supportsSystemColorScheme,
  type SiteThemePreference,
  type ThemeResolution,
  type ThemeTransitionOrigin,
} from "../../lib/theme/siteTheme";

export interface SiteThemeContextValue {
  preference: SiteThemePreference;
  resolved: ThemeResolution["resolved"] | null;
  source: ThemeResolution["source"] | null;
  /**
   * `true` when the user has a persisted theme choice (`rl_theme` cookie or
   * `rl_theme_sync` localStorage) or explicitly changed theme in this session;
   * `false` on a fresh unpersisted load (storefront defaults Light, `/ru/admin`
   * follows OS dark mode so `NavUser` can display `"auto"`).
   */
  hasExplicitPreference: boolean;
  setPreference: (
    next: SiteThemePreference,
    origin?: ThemeTransitionOrigin,
  ) => void;
}

const SiteThemeContext = createContext<SiteThemeContextValue | null>(null);

export function SiteThemeProvider({
  initialPreference,
  initialHasExplicitPreference,
  children,
}: {
  initialPreference: SiteThemePreference;
  initialHasExplicitPreference?: boolean;
  children: ReactNode;
}) {
  const [preference, setPreferenceState] =
    useState<SiteThemePreference>(initialPreference);
  const [hasExplicitPreference, setHasExplicitPreference] = useState<boolean>(
    initialHasExplicitPreference ?? initialPreference !== DEFAULT_SITE_THEME,
  );
  const [resolution, setResolution] = useState<ThemeResolution | null>(null);
  const recoveredRef = useRef(false);
  const selfDispatchingRef = useRef(false);

  const syncDom = useCallback(
    (pref: SiteThemePreference, explicit: boolean) => {
      setResolution(applySiteThemeToDocument(pref, {explicit}));
    },
    [],
  );

  const setPreference = useCallback(
    (next: SiteThemePreference, origin?: ThemeTransitionOrigin) => {
      recoveredRef.current = true;
      applySiteThemeWithTransition(next, origin, (nextResolution) => {
        selfDispatchingRef.current = true;
        try {
          persistSiteThemePreference(next);
        } finally {
          selfDispatchingRef.current = false;
        }
        try {
          flushSync(() => {
            setPreferenceState(next);
            setHasExplicitPreference(true);
            setResolution(nextResolution);
          });
        } catch {
          setPreferenceState(next);
          setHasExplicitPreference(true);
          setResolution(nextResolution);
        }
      });
    },
    [],
  );

  useEffect(() => {
    let activePref = preference;
    let activeExplicit = hasExplicitPreference;
    if (!recoveredRef.current) {
      recoveredRef.current = true;
      // On statically prerendered (SSG) routes `initialPreference` is stock "light"
      // and `initialHasExplicitPreference` is false, while the browser holds the saved
      // choice in cookie / localStorage.
      const persisted = readPersistedSiteTheme();
      if (persisted !== null) {
        activeExplicit = true;
        if (!hasExplicitPreference) {
          setHasExplicitPreference(true);
        }
        if (persisted !== activePref) {
          activePref = persisted;
          setPreferenceState(persisted);
        }
      }
    }
    syncDom(activePref, activeExplicit);

    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    const onSchemeChange = () => syncDom(activePref, activeExplicit);
    if (mq) {
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onSchemeChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onSchemeChange);
      }
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== SITE_THEME_SYNC_KEY) return;
      const parsed = parseSiteThemeCookie(event.newValue);
      if (parsed !== null) {
        setHasExplicitPreference(true);
        setPreferenceState(parsed);
        syncDom(parsed, true);
        return;
      }
      const fromCookie = readSiteThemeFromCookie();
      const explicit = fromCookie !== null;
      const next = fromCookie ?? DEFAULT_SITE_THEME;
      setHasExplicitPreference(explicit);
      setPreferenceState(next);
      syncDom(next, explicit);
    };

    const onCustomTheme = (event: Event) => {
      if (selfDispatchingRef.current) return;
      const next = parseSiteThemePreference(
        (event as CustomEvent<SiteThemePreference>).detail,
      );
      setHasExplicitPreference(true);
      setPreferenceState((prev) => (prev === next ? prev : next));
      syncDom(next, true);
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(SITE_THEME_EVENT, onCustomTheme);

    let timeInterval: number | null = null;
    if (activePref === "auto" && !supportsSystemColorScheme()) {
      timeInterval = window.setInterval(() => syncDom("auto", true), 300_000);
    }

    return () => {
      if (mq) {
        if (typeof mq.removeEventListener === "function") {
          mq.removeEventListener("change", onSchemeChange);
        } else if (typeof mq.removeListener === "function") {
          mq.removeListener(onSchemeChange);
        }
      }
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SITE_THEME_EVENT, onCustomTheme);
      if (timeInterval !== null) window.clearInterval(timeInterval);
    };
  }, [preference, hasExplicitPreference, syncDom]);

  return (
    <SiteThemeContext.Provider
      value={{
        preference,
        resolved: resolution?.resolved ?? null,
        source: resolution?.source ?? null,
        hasExplicitPreference,
        setPreference,
      }}
    >
      {children}
    </SiteThemeContext.Provider>
  );
}

/**
 * Works both under `<SiteThemeProvider>` and standalone in isolated unit-test renders
 * (reading/mutating `document.documentElement` directly when no provider is mounted).
 */
export function useSiteTheme(): SiteThemeContextValue {
  const ctx = useContext(SiteThemeContext);
  const [fallbackPref, setFallbackPref] =
    useState<SiteThemePreference>(DEFAULT_SITE_THEME);
  const [fallbackHasExplicit, setFallbackHasExplicit] =
    useState<boolean>(false);
  const [fallbackResolution, setFallbackResolution] =
    useState<ThemeResolution | null>(null);
  const fallbackSelfDispatchingRef = useRef(false);

  useEffect(() => {
    if (ctx) return;
    const persisted = readPersistedSiteTheme();
    const domAttr = parseSiteThemeCookie(
      document.documentElement.dataset.theme,
    );
    const explicit = persisted !== null || domAttr !== null;
    const current = persisted ?? domAttr ?? DEFAULT_SITE_THEME;
    setFallbackPref(current);
    setFallbackHasExplicit(explicit);
    setFallbackResolution(applySiteThemeToDocument(current, {explicit}));

    const onCustomTheme = (event: Event) => {
      if (fallbackSelfDispatchingRef.current) return;
      const next = parseSiteThemePreference(
        (event as CustomEvent<SiteThemePreference>).detail,
      );
      setFallbackHasExplicit(true);
      setFallbackPref(next);
      setFallbackResolution(applySiteThemeToDocument(next, {explicit: true}));
    };
    window.addEventListener(SITE_THEME_EVENT, onCustomTheme);
    return () => window.removeEventListener(SITE_THEME_EVENT, onCustomTheme);
  }, [ctx]);

  const fallbackSetPreference = useCallback(
    (next: SiteThemePreference, origin?: ThemeTransitionOrigin) => {
      applySiteThemeWithTransition(next, origin, (nextResolution) => {
        fallbackSelfDispatchingRef.current = true;
        try {
          persistSiteThemePreference(next);
        } finally {
          fallbackSelfDispatchingRef.current = false;
        }
        try {
          flushSync(() => {
            setFallbackPref(next);
            setFallbackHasExplicit(true);
            setFallbackResolution(nextResolution);
          });
        } catch {
          setFallbackPref(next);
          setFallbackHasExplicit(true);
          setFallbackResolution(nextResolution);
        }
      });
    },
    [],
  );

  if (ctx) return ctx;

  return {
    preference: fallbackPref,
    resolved: fallbackResolution?.resolved ?? null,
    source: fallbackResolution?.source ?? null,
    hasExplicitPreference: fallbackHasExplicit,
    setPreference: fallbackSetPreference,
  };
}
