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
  SITE_THEME_EVENT,
  SITE_THEME_SYNC_KEY,
  applySiteThemeToDocument,
  applySiteThemeWithTransition,
  parseSiteThemePreference,
  persistSiteThemePreference,
  readPersistedSiteTheme,
  readSiteThemeFromDom,
  supportsSystemColorScheme,
  type SiteThemePreference,
  type ThemeResolution,
  type ThemeTransitionOrigin,
} from "../../lib/theme/siteTheme";

export interface SiteThemeContextValue {
  preference: SiteThemePreference;
  resolved: ThemeResolution["resolved"] | null;
  source: ThemeResolution["source"] | null;
  setPreference: (
    next: SiteThemePreference,
    origin?: ThemeTransitionOrigin,
  ) => void;
}

const SiteThemeContext = createContext<SiteThemeContextValue | null>(null);

export function SiteThemeProvider({
  initialPreference,
  children,
}: {
  initialPreference: SiteThemePreference;
  children: ReactNode;
}) {
  const [preference, setPreferenceState] =
    useState<SiteThemePreference>(initialPreference);
  const [resolution, setResolution] = useState<ThemeResolution | null>(null);
  const recoveredRef = useRef(false);
  const selfDispatchingRef = useRef(false);

  const syncDom = useCallback((pref: SiteThemePreference) => {
    setResolution(applySiteThemeToDocument(pref));
  }, []);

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
            setResolution(nextResolution);
          });
        } catch {
          setPreferenceState(next);
          setResolution(nextResolution);
        }
      });
    },
    [],
  );

  useEffect(() => {
    let activePref = preference;
    if (!recoveredRef.current) {
      recoveredRef.current = true;
      // On statically prerendered (SSG) routes `initialPreference` is stock "light",
      // while the browser holds the saved choice in cookie / localStorage.
      const persisted = readPersistedSiteTheme();
      if (persisted && persisted !== activePref) {
        activePref = persisted;
        setPreferenceState(persisted);
      }
    }
    syncDom(activePref);

    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    const onSchemeChange = () => syncDom(activePref);
    if (mq) {
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onSchemeChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onSchemeChange);
      }
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== SITE_THEME_SYNC_KEY) return;
      const synced = parseSiteThemePreference(event.newValue);
      setPreferenceState(synced);
      syncDom(synced);
    };

    const onCustomTheme = (event: Event) => {
      if (selfDispatchingRef.current) return;
      const next = parseSiteThemePreference(
        (event as CustomEvent<SiteThemePreference>).detail,
      );
      setPreferenceState((prev) => (prev === next ? prev : next));
      syncDom(next);
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(SITE_THEME_EVENT, onCustomTheme);

    let timeInterval: number | null = null;
    if (activePref === "auto" && !supportsSystemColorScheme()) {
      timeInterval = window.setInterval(() => syncDom("auto"), 300_000);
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
  }, [preference, syncDom]);

  return (
    <SiteThemeContext.Provider
      value={{
        preference,
        resolved: resolution?.resolved ?? null,
        source: resolution?.source ?? null,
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
  const [fallbackPref, setFallbackPref] = useState<SiteThemePreference>("light");
  const [fallbackResolution, setFallbackResolution] =
    useState<ThemeResolution | null>(null);
  const fallbackSelfDispatchingRef = useRef(false);

  useEffect(() => {
    if (ctx) return;
    const current = readPersistedSiteTheme() ?? readSiteThemeFromDom();
    setFallbackPref(current);
    setFallbackResolution(applySiteThemeToDocument(current));

    const onCustomTheme = (event: Event) => {
      if (fallbackSelfDispatchingRef.current) return;
      const next = parseSiteThemePreference(
        (event as CustomEvent<SiteThemePreference>).detail,
      );
      setFallbackPref(next);
      setFallbackResolution(applySiteThemeToDocument(next));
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
            setFallbackResolution(nextResolution);
          });
        } catch {
          setFallbackPref(next);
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
    setPreference: fallbackSetPreference,
  };
}
