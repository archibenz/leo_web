import {createElement, type ComponentProps, type ComponentType, type ReactNode} from "react";
import {act, cleanup, render} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
  SiteThemeProvider,
  useSiteTheme,
  type SiteThemeContextValue,
} from "../../../components/theme/SiteThemeProvider";
import {
  DEFAULT_SITE_THEME,
  SITE_THEME_COOKIE,
  SITE_THEME_INIT_SCRIPT,
  SITE_THEME_SYNC_KEY,
  THEME_FADING_MS,
  THEME_TRANSITION_MS,
  __resetThemeTransitionStateForTests,
  applySiteThemeToDocument,
  applySiteThemeWithTransition,
  getClientThemeResolution,
  isNightHour,
  parseSiteThemeCookie,
  parseSiteThemePreference,
  persistSiteThemePreference,
  readPersistedSiteTheme,
  readSiteThemeFromDom,
  resolveEffectiveTheme,
  supportsSystemColorScheme,
} from "../siteTheme";

function installLocalStorageFallbackIfNeeded(): (() => void) | null {
  if (
    typeof window.localStorage?.clear === "function" &&
    typeof window.localStorage?.getItem === "function" &&
    typeof window.localStorage?.setItem === "function"
  ) {
    return null;
  }
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  return () => {
    if (originalDescriptor) {
      Object.defineProperty(window, "localStorage", originalDescriptor);
    } else {
      Reflect.deleteProperty(window, "localStorage");
    }
  };
}

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

async function flushMicrotasks(ticks = 4): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe("siteTheme resolution & persistence", () => {
  let restoreLocalStorage: (() => void) | null = null;

  beforeEach(() => {
    restoreLocalStorage = installLocalStorageFallbackIfNeeded();
    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themeTime;
    const meta = document.createElement("meta");
    meta.setAttribute("name", "color-scheme");
    meta.setAttribute("content", "light");
    document.head.appendChild(meta);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    restoreLocalStorage?.();
    restoreLocalStorage = null;
    document.head.querySelectorAll("meta[name=\"color-scheme\"], meta[name=\"theme-color\"]").forEach((el) => el.remove());
  });

  it("defaults stock theme to light and validates cookie/preference values", () => {
    expect(DEFAULT_SITE_THEME).toBe("light");
    expect(parseSiteThemeCookie("dark")).toBe("dark");
    expect(parseSiteThemeCookie("light")).toBe("light");
    expect(parseSiteThemeCookie("auto")).toBe("auto");
    expect(parseSiteThemeCookie("sepia")).toBeNull();
    expect(parseSiteThemeCookie("")).toBeNull();

    expect(parseSiteThemePreference(undefined)).toBe("light");
    expect(parseSiteThemePreference(null)).toBe("light");
    expect(parseSiteThemePreference("invalid")).toBe("light");
    expect(parseSiteThemePreference("auto")).toBe("auto");
    expect(parseSiteThemePreference("dark")).toBe("dark");
  });

  it("identifies evening/night hours (20:00..06:59) for legacy Android fallback in auto mode", () => {
    expect(isNightHour(19)).toBe(false);
    expect(isNightHour(20)).toBe(true);
    expect(isNightHour(23)).toBe(true);
    expect(isNightHour(0)).toBe(true);
    expect(isNightHour(6)).toBe(true);
    expect(isNightHour(7)).toBe(false);
    expect(isNightHour(14)).toBe(false);
  });

  it("stays light in stock, respects dark override, and supports OS + night fallback in auto", () => {
    expect(resolveEffectiveTheme("light", {systemDark: true, supportsSystem: true, hour: 23})).toEqual({
      resolved: "light",
      source: "manual",
    });
    expect(resolveEffectiveTheme("dark", {systemDark: false, supportsSystem: true, hour: 12})).toEqual({
      resolved: "dark",
      source: "manual",
    });
    expect(resolveEffectiveTheme("auto", {systemDark: true, supportsSystem: true, hour: 12})).toEqual({
      resolved: "dark",
      source: "system",
    });
    expect(resolveEffectiveTheme("auto", {systemDark: false, supportsSystem: true, hour: 23})).toEqual({
      resolved: "light",
      source: "system",
    });
    expect(resolveEffectiveTheme("auto", {systemDark: false, supportsSystem: false, hour: 22})).toEqual({
      resolved: "dark",
      source: "time",
    });
    expect(resolveEffectiveTheme("auto", {systemDark: false, supportsSystem: false, hour: 13})).toEqual({
      resolved: "light",
      source: "time",
    });
  });

  it("detects when matchMedia does not support prefers-color-scheme (`not all`) and only applies time rule in auto", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: false,
      media: "not all",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      query,
    })));
    expect(supportsSystemColorScheme()).toBe(false);

    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 8, 22, 30, 0));

    // Unpersisted stock light leaves data-theme absent even at night
    const unpersistedRes = applySiteThemeToDocument("light", {explicit: false});
    expect(unpersistedRes).toEqual({resolved: "light", source: "manual"});
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.documentElement.dataset.themeTime).toBeUndefined();
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    // Explicit manual light sets data-theme="light" and stays light even at night
    const lightRes = applySiteThemeToDocument("light");
    expect(lightRes).toEqual({resolved: "light", source: "manual"});
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.themeTime).toBeUndefined();
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    // Auto falls back to time-based dark on legacy devices
    const autoRes = applySiteThemeToDocument("auto");
    expect(autoRes).toEqual({resolved: "dark", source: "time"});
    expect(document.documentElement.dataset.theme).toBe("auto");
    expect(document.documentElement.dataset.themeTime).toBe("dark");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("dark");
    vi.useRealTimers();
  });

  it("writes cookie + attribute for dark, auto, and explicit light while unpersisted sessions leave data-theme absent", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));

    // Unpersisted session: no cookie, no localStorage -> readPersistedSiteTheme returns null, data-theme stays absent
    expect(readPersistedSiteTheme()).toBeNull();
    applySiteThemeToDocument("light", {explicit: false});
    expect(document.documentElement.dataset.theme).toBeUndefined();

    persistSiteThemePreference("dark");
    applySiteThemeToDocument("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(readSiteThemeFromDom()).toBe("dark");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=dark`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("dark");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("dark");
    expect(document.querySelector("meta[name=\"theme-color\"]")?.getAttribute("content")).toBe("#121212");

    persistSiteThemePreference("auto");
    applySiteThemeToDocument("auto");
    expect(document.documentElement.dataset.theme).toBe("auto");
    expect(readSiteThemeFromDom()).toBe("auto");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=auto`);
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light dark");

    // Explicit manual light persists rl_theme=light cookie + localStorage + data-theme="light"
    persistSiteThemePreference("light");
    applySiteThemeToDocument("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(readSiteThemeFromDom()).toBe("light");
    expect(readPersistedSiteTheme()).toBe("light");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=light`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("light");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");
    expect(document.querySelector("meta[name=\"theme-color\"]")?.getAttribute("content")).toBe("#ffffff");
  });

  it("resolves unpersisted [data-admin-shell] from OS theme while keeping explicit light manual", () => {
    const adminShell = document.createElement("div");
    adminShell.setAttribute("data-admin-shell", "");
    document.body.appendChild(adminShell);

    try {
      vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
        matches: query.includes("prefers-color-scheme: dark"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })));

      // Unpersisted admin shell follows dark OS and keeps data-theme absent
      expect(getClientThemeResolution(null)).toEqual({resolved: "dark", source: "system"});
      const unpersistedAdmin = applySiteThemeToDocument("light", {explicit: false});
      expect(unpersistedAdmin).toEqual({resolved: "dark", source: "system"});
      expect(document.documentElement.dataset.theme).toBeUndefined();
      expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("dark");
      expect(document.querySelector("meta[name=\"theme-color\"]")?.getAttribute("content")).toBe("#121212");

      // Explicit manual light overrides dark OS inside [data-admin-shell]
      expect(getClientThemeResolution("light")).toEqual({resolved: "light", source: "manual"});
      const explicitLight = applySiteThemeToDocument("light");
      expect(explicitLight).toEqual({resolved: "light", source: "manual"});
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");
      expect(document.querySelector("meta[name=\"theme-color\"]")?.getAttribute("content")).toBe("#ffffff");

      // Unpersisted admin shell with light OS resolves light via system
      vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
        matches: query.includes("prefers-color-scheme: light"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })));
      expect(getClientThemeResolution(null)).toEqual({resolved: "light", source: "system"});
    } finally {
      adminShell.remove();
    }
  });

  it("SITE_THEME_INIT_SCRIPT leaves unpersisted data-theme absent and applies light/dark/auto synchronously without inserting head nodes", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const headCountBefore = document.head.childElementCount;

    // 1. Unpersisted (no cookie, no localStorage) -> data-theme stays absent even if dark OS
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBeNull();
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    // 2. rl_theme=dark -> immediate dark
    document.cookie = `${SITE_THEME_COOKIE}=dark; Path=/`;
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("dark");

    // 3. rl_theme=auto on OS-capable device -> immediate auto (light dark)
    document.cookie = `${SITE_THEME_COOKIE}=auto; Path=/`;
    delete document.documentElement.dataset.theme;
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("auto");
    expect(document.documentElement.getAttribute("data-theme-time")).toBeNull();
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light dark");

    // 4. rl_theme=auto on legacy device at night -> data-theme-time=dark
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: false,
      media: "not all",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 8, 22, 30, 0));
    delete document.documentElement.dataset.theme;
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("auto");
    expect(document.documentElement.getAttribute("data-theme-time")).toBe("dark");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("dark");
    vi.useRealTimers();

    // 5. Empty cookie + localStorage fallback ("dark" / "light")
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themeTime;
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, "dark");
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    delete document.documentElement.dataset.theme;
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, "light");
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    // 6. Explicit rl_theme=light cookie overrides localStorage "dark" and sets data-theme="light"
    delete document.documentElement.dataset.theme;
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, "dark");
    document.cookie = `${SITE_THEME_COOKIE}=light; Path=/`;
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    // 7. SSR-rendered data-theme="light" is preserved cleanly
    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    window.localStorage.clear();
    document.documentElement.setAttribute("data-theme", "light");
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    expect(document.head.childElementCount).toBe(headCountBefore);
  });
});

describe("applySiteThemeWithTransition", () => {
  let restoreLocalStorage: (() => void) | null = null;
  let originalStartVT: PropertyDescriptor | undefined;
  let originalAnimate: PropertyDescriptor | undefined;
  let originalInnerWidth: PropertyDescriptor | undefined;
  let originalInnerHeight: PropertyDescriptor | undefined;

  const stubMatchMedia = (options?: {
    systemDark?: boolean;
    reducedMotion?: boolean;
  }) => {
    const systemDark = options?.systemDark ?? false;
    const reducedMotion = options?.reducedMotion ?? false;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion")
          ? reducedMotion
          : query.includes("prefers-color-scheme: dark")
            ? systemDark
            : query.includes("prefers-color-scheme: light")
              ? !systemDark
              : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    );
  };

  beforeEach(() => {
    restoreLocalStorage = installLocalStorageFallbackIfNeeded();
    originalStartVT = Object.getOwnPropertyDescriptor(
      document,
      "startViewTransition",
    );
    originalAnimate = Object.getOwnPropertyDescriptor(
      document.documentElement,
      "animate",
    );
    originalInnerWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      "innerHeight",
    );

    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1200,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 800,
    });

    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themeTime;
    delete document.documentElement.dataset.vtActive;
    __resetThemeTransitionStateForTests();

    const meta = document.createElement("meta");
    meta.setAttribute("name", "color-scheme");
    meta.setAttribute("content", "light");
    document.head.appendChild(meta);
    stubMatchMedia({systemDark: false, reducedMotion: false});
  });

  afterEach(() => {
    __resetThemeTransitionStateForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themeTime;
    delete document.documentElement.dataset.vtActive;

    if (originalStartVT) {
      Object.defineProperty(document, "startViewTransition", originalStartVT);
    } else {
      Reflect.deleteProperty(document, "startViewTransition");
    }
    if (originalAnimate) {
      Object.defineProperty(
        document.documentElement,
        "animate",
        originalAnimate,
      );
    } else {
      Reflect.deleteProperty(document.documentElement, "animate");
    }
    if (originalInnerWidth) {
      Object.defineProperty(window, "innerWidth", originalInnerWidth);
    } else {
      Reflect.deleteProperty(window, "innerWidth");
    }
    if (originalInnerHeight) {
      Object.defineProperty(window, "innerHeight", originalInnerHeight);
    } else {
      Reflect.deleteProperty(window, "innerHeight");
    }

    restoreLocalStorage?.();
    restoreLocalStorage = null;
    document.head
      .querySelectorAll("meta[name=\"color-scheme\"], meta[name=\"theme-color\"]")
      .forEach((el) => el.remove());
  });

  it("uses View Transitions API, mutates DOM inside callback, animates clipPath on ready, and clears flag on finished", async () => {
    const ready = createDeferred<void>();
    const finished = createDeferred<void>();
    const animate = vi.fn();
    let themeWhenStartVtEntered: string | undefined;
    let themeInsideCallback: string | undefined;
    let flagWhenStartVtEntered: string | undefined;

    const startViewTransition = vi.fn((cb: () => void) => {
      themeWhenStartVtEntered = document.documentElement.dataset.theme;
      flagWhenStartVtEntered =
        document.documentElement.dataset.themeTransition;
      cb();
      themeInsideCallback = document.documentElement.dataset.theme;
      return {ready: ready.promise, finished: finished.promise};
    });

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });

    const onApply = vi.fn();
    const res = applySiteThemeWithTransition("dark", {x: 100, y: 50}, onApply);

    expect(res).toEqual({resolved: "dark", source: "manual"});
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(themeWhenStartVtEntered).toBeUndefined();
    expect(flagWhenStartVtEntered).toBe("1");
    expect(themeInsideCallback).toBe("dark");
    expect(document.documentElement.dataset.themeTransition).toBe("1");
    expect(onApply).toHaveBeenCalledWith({resolved: "dark", source: "manual"});
    expect(animate).not.toHaveBeenCalled();

    const expectedRadius = Math.hypot(
      Math.max(100, 1200 - 100),
      Math.max(50, 800 - 50),
    );
    ready.resolve();
    await flushMicrotasks();

    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledWith(
      {
        clipPath: [
          "circle(0px at 100px 50px)",
          `circle(${expectedRadius}px at 100px 50px)`,
        ],
      },
      {
        duration: THEME_TRANSITION_MS,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        pseudoElement: "::view-transition-new(root)",
      },
    );
    expect(document.documentElement.dataset.themeTransition).toBe("1");

    finished.resolve();
    await flushMicrotasks();
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it("uses default origin (innerWidth - 48, 28) when origin is omitted", async () => {
    const ready = createDeferred<void>();
    const finished = createDeferred<void>();
    const animate = vi.fn();

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: vi.fn((cb: () => void) => {
        cb();
        return {ready: ready.promise, finished: finished.promise};
      }),
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });

    applySiteThemeWithTransition("dark");
    ready.resolve();
    await flushMicrotasks();

    const x = 1200 - 48;
    const y = 28;
    const expectedRadius = Math.hypot(Math.max(x, 1200 - x), Math.max(y, 800 - y));

    expect(animate).toHaveBeenCalledWith(
      {
        clipPath: [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${expectedRadius}px at ${x}px ${y}px)`,
        ],
      },
      {
        duration: THEME_TRANSITION_MS,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        pseudoElement: "::view-transition-new(root)",
      },
    );

    finished.resolve();
    await flushMicrotasks();
  });

  it("guards against stale View Transitions finishing or rejecting after a rapid second switch", async () => {
    const ready1 = createDeferred<void>();
    const finished1 = createDeferred<void>();
    const ready2 = createDeferred<void>();
    const finished2 = createDeferred<void>();
    const animate = vi.fn();

    let call = 0;
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: vi.fn((cb: () => void) => {
        call += 1;
        cb();
        return call === 1
          ? {ready: ready1.promise, finished: finished1.promise}
          : {ready: ready2.promise, finished: finished2.promise};
      }),
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });

    applySiteThemeWithTransition("dark", {x: 10, y: 10});
    applySiteThemeWithTransition("light", {x: 20, y: 20});

    // Rejecting first ready should not throw or animate
    ready1.reject(new Error("aborted"));
    finished1.resolve();
    await flushMicrotasks();

    expect(document.documentElement.dataset.themeTransition).toBe("1");
    expect(animate).not.toHaveBeenCalled();

    // Resolving second ready animates only once for the latest transition
    ready2.resolve();
    await flushMicrotasks();
    expect(animate).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.themeTransition).toBe("1");

    // Resolving second finished clears the flag
    finished2.resolve();
    await flushMicrotasks();
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it("bypasses View Transitions when route data-vt-active='1' and applies theme directly", () => {
    const startViewTransition = vi.fn();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    document.documentElement.dataset.vtActive = "1";

    const onApply = vi.fn();
    const res = applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApply);

    expect(res).toEqual({resolved: "dark", source: "manual"});
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(onApply).toHaveBeenCalledWith({resolved: "dark", source: "manual"});
  });

  it("bypasses View Transitions when prefers-reduced-motion: reduce matches", () => {
    const startViewTransition = vi.fn();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    stubMatchMedia({systemDark: false, reducedMotion: true});

    const onApply = vi.fn();
    const res = applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApply);

    expect(res).toEqual({resolved: "dark", source: "manual"});
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(onApply).toHaveBeenCalledWith({resolved: "dark", source: "manual"});
  });

  it("bypasses View Transitions when resolved theme does not change (light -> auto with light system)", () => {
    const startViewTransition = vi.fn();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    stubMatchMedia({systemDark: false, reducedMotion: false});

    const onApply = vi.fn();
    const res = applySiteThemeWithTransition("auto", {x: 10, y: 10}, onApply);

    expect(res).toEqual({resolved: "light", source: "system"});
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe("auto");
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(onApply).toHaveBeenCalledWith({resolved: "light", source: "system"});
  });

  it("falls back to data-theme-fading='1' for THEME_FADING_MS and resets timer on rapid clicks", () => {
    vi.useFakeTimers();
    Reflect.deleteProperty(document, "startViewTransition");

    applySiteThemeWithTransition("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themeFading).toBe("1");

    vi.advanceTimersByTime(THEME_FADING_MS - 100);
    expect(document.documentElement.dataset.themeFading).toBe("1");

    // Rapid second switch resets the timer and sets explicit data-theme="light"
    applySiteThemeWithTransition("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.themeFading).toBe("1");

    vi.advanceTimersByTime(THEME_FADING_MS - 1);
    expect(document.documentElement.dataset.themeFading).toBe("1");

    vi.advanceTimersByTime(1);
    expect(document.documentElement.dataset.themeFading).toBeUndefined();
  });

  it("recovers gracefully if startViewTransition throws synchronously", () => {
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: vi.fn(() => {
        throw new Error("transition rejected");
      }),
    });

    const onApply = vi.fn();
    const res = applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApply);

    expect(res).toEqual({resolved: "dark", source: "manual"});
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith({resolved: "dark", source: "manual"});
  });

  it("async VT rapid light -> dark -> light skips stale dark VT, ignores queued callback, and clears flag", async () => {
    const queued: Array<() => void> = [];
    const ready1 = createDeferred<void>();
    const finished1 = createDeferred<void>();
    const skipTransition1 = vi.fn();
    const animate = vi.fn();

    const startViewTransition = vi.fn((cb: () => void) => {
      queued.push(cb);
      return {
        ready: ready1.promise,
        finished: finished1.promise,
        skipTransition: skipTransition1,
      };
    });

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });

    const onApplyDark = vi.fn();
    const onApplyLight = vi.fn();
    applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApplyDark);
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.documentElement.dataset.themeTransition).toBe("1");

    const lightRes = applySiteThemeWithTransition(
      "light",
      {x: 20, y: 20},
      onApplyLight,
    );
    expect(lightRes).toEqual({resolved: "light", source: "manual"});
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(skipTransition1).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(onApplyLight).toHaveBeenCalledWith({
      resolved: "light",
      source: "manual",
    });

    // Late execution of queued dark callback and promise settlements must be ignored
    queued[0]();
    ready1.resolve();
    finished1.resolve();
    await flushMicrotasks();

    expect(onApplyDark).not.toHaveBeenCalled();
    expect(animate).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
  });

  it("async VT rapid light -> dark -> light -> dark applies dark and animates without reverting", async () => {
    const queued: Array<() => void> = [];
    const transitions = [
      {
        ready: createDeferred<void>(),
        finished: createDeferred<void>(),
        skipTransition: vi.fn(),
      },
      {
        ready: createDeferred<void>(),
        finished: createDeferred<void>(),
        skipTransition: vi.fn(),
      },
    ];
    const animate = vi.fn();
    let idx = 0;

    const startViewTransition = vi.fn((cb: () => void) => {
      const current = transitions[idx];
      idx += 1;
      queued.push(cb);
      return {
        ready: current.ready.promise,
        finished: current.finished.promise,
        skipTransition: current.skipTransition,
      };
    });

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });

    const onApply1 = vi.fn();
    const onApply2 = vi.fn();
    const onApply3 = vi.fn();

    applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApply1);
    applySiteThemeWithTransition("light", {x: 20, y: 20}, onApply2);
    applySiteThemeWithTransition("dark", {x: 30, y: 40}, onApply3);

    expect(startViewTransition).toHaveBeenCalledTimes(2);
    expect(transitions[0].skipTransition).toHaveBeenCalledTimes(1);
    expect(transitions[1].skipTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.themeTransition).toBe("1");

    // Stale callback from first dark attempt is ignored; explicit light remains until latest applies dark
    queued[0]();
    expect(onApply1).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe("light");

    queued[1]();
    expect(onApply3).toHaveBeenCalledWith({
      resolved: "dark",
      source: "manual",
    });
    expect(document.documentElement.dataset.theme).toBe("dark");

    transitions[0].ready.resolve();
    transitions[0].finished.resolve();
    await flushMicrotasks();
    expect(animate).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.themeTransition).toBe("1");

    transitions[1].ready.resolve();
    await flushMicrotasks();
    expect(animate).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.theme).toBe("dark");

    transitions[1].finished.resolve();
    await flushMicrotasks();
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("async VT rapid light -> dark -> auto (dark system) cancels stale dark VT and animates to auto", async () => {
    stubMatchMedia({systemDark: true, reducedMotion: false});
    const queued: Array<() => void> = [];
    const transitions = [
      {
        ready: createDeferred<void>(),
        finished: createDeferred<void>(),
        skipTransition: vi.fn(),
      },
      {
        ready: createDeferred<void>(),
        finished: createDeferred<void>(),
        skipTransition: vi.fn(),
      },
    ];
    const animate = vi.fn();
    let idx = 0;

    const startViewTransition = vi.fn((cb: () => void) => {
      const current = transitions[idx];
      idx += 1;
      queued.push(cb);
      return {
        ready: current.ready.promise,
        finished: current.finished.promise,
        skipTransition: current.skipTransition,
      };
    });

    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });

    const onApplyDark = vi.fn();
    const onApplyAuto = vi.fn();

    applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApplyDark);
    applySiteThemeWithTransition("auto", {x: 50, y: 60}, onApplyAuto);

    expect(startViewTransition).toHaveBeenCalledTimes(2);
    expect(transitions[0].skipTransition).toHaveBeenCalledTimes(1);
    expect(transitions[1].skipTransition).not.toHaveBeenCalled();

    queued[0]();
    expect(onApplyDark).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBeUndefined();

    queued[1]();
    expect(onApplyAuto).toHaveBeenCalledWith({
      resolved: "dark",
      source: "system",
    });
    expect(document.documentElement.dataset.theme).toBe("auto");

    transitions[0].ready.resolve();
    transitions[0].finished.resolve();
    await flushMicrotasks();
    expect(animate).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.themeTransition).toBe("1");

    transitions[1].ready.resolve();
    await flushMicrotasks();
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0][0].clipPath[0]).toBe("circle(0px at 50px 60px)");

    transitions[1].finished.resolve();
    await flushMicrotasks();
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(document.documentElement.dataset.theme).toBe("auto");
  });

  it("does not set data-theme-fading when prefers-reduced-motion: reduce and startViewTransition is unavailable", () => {
    Reflect.deleteProperty(document, "startViewTransition");
    stubMatchMedia({systemDark: false, reducedMotion: true});

    const onApply = vi.fn();
    const res = applySiteThemeWithTransition("dark", {x: 10, y: 10}, onApply);

    expect(res).toEqual({resolved: "dark", source: "manual"});
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.themeFading).toBeUndefined();
    expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    expect(onApply).toHaveBeenCalledWith({resolved: "dark", source: "manual"});
  });

  it("triggers 450ms radial VT wave when switching from unpersisted dark-OS [data-admin-shell] to explicit light", async () => {
    const adminShell = document.createElement("div");
    adminShell.setAttribute("data-admin-shell", "");
    document.body.appendChild(adminShell);

    try {
      stubMatchMedia({systemDark: true, reducedMotion: false});
      const ready = createDeferred<void>();
      const finished = createDeferred<void>();
      const animate = vi.fn();
      let themeBeforeCallback: string | undefined;
      let themeInsideCallback: string | undefined;

      const startViewTransition = vi.fn((cb: () => void) => {
        themeBeforeCallback = document.documentElement.dataset.theme;
        cb();
        themeInsideCallback = document.documentElement.dataset.theme;
        return {ready: ready.promise, finished: finished.promise};
      });

      Object.defineProperty(document, "startViewTransition", {
        configurable: true,
        value: startViewTransition,
      });
      Object.defineProperty(document.documentElement, "animate", {
        configurable: true,
        value: animate,
      });

      const onApply = vi.fn();
      const res = applySiteThemeWithTransition("light", {x: 900, y: 40}, onApply);

      expect(res).toEqual({resolved: "light", source: "manual"});
      expect(startViewTransition).toHaveBeenCalledTimes(1);
      expect(themeBeforeCallback).toBeUndefined();
      expect(themeInsideCallback).toBe("light");
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.documentElement.dataset.themeTransition).toBe("1");
      expect(onApply).toHaveBeenCalledWith({resolved: "light", source: "manual"});

      const expectedRadius = Math.hypot(
        Math.max(900, 1200 - 900),
        Math.max(40, 800 - 40),
      );
      ready.resolve();
      await flushMicrotasks();

      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate).toHaveBeenCalledWith(
        {
          clipPath: [
            "circle(0px at 900px 40px)",
            `circle(${expectedRadius}px at 900px 40px)`,
          ],
        },
        {
          duration: THEME_TRANSITION_MS,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );

      finished.resolve();
      await flushMicrotasks();
      expect(document.documentElement.dataset.themeTransition).toBeUndefined();
    } finally {
      adminShell.remove();
    }
  });

  it("bypasses redundant VT wave when switching from unpersisted dark-OS [data-admin-shell] to explicit dark", () => {
    const adminShell = document.createElement("div");
    adminShell.setAttribute("data-admin-shell", "");
    document.body.appendChild(adminShell);

    try {
      stubMatchMedia({systemDark: true, reducedMotion: false});
      const startViewTransition = vi.fn();
      Object.defineProperty(document, "startViewTransition", {
        configurable: true,
        value: startViewTransition,
      });

      const onApply = vi.fn();
      const res = applySiteThemeWithTransition("dark", {x: 900, y: 40}, onApply);

      expect(res).toEqual({resolved: "dark", source: "manual"});
      expect(startViewTransition).not.toHaveBeenCalled();
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(onApply).toHaveBeenCalledWith({resolved: "dark", source: "manual"});
    } finally {
      adminShell.remove();
    }
  });
});

describe("SiteThemeProvider & useSiteTheme hasExplicitPreference", () => {
  let restoreLocalStorage: (() => void) | null = null;

  beforeEach(() => {
    restoreLocalStorage = installLocalStorageFallbackIfNeeded();
    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.themeTime;
    __resetThemeTransitionStateForTests();
    const meta = document.createElement("meta");
    meta.setAttribute("name", "color-scheme");
    meta.setAttribute("content", "light");
    document.head.appendChild(meta);
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: query.includes("prefers-color-scheme: dark"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
  });

  afterEach(() => {
    cleanup();
    __resetThemeTransitionStateForTests();
    vi.unstubAllGlobals();
    restoreLocalStorage?.();
    restoreLocalStorage = null;
    document.head
      .querySelectorAll("meta[name=\"color-scheme\"], meta[name=\"theme-color\"]")
      .forEach((el) => el.remove());
  });

  const ThemeProvider = SiteThemeProvider as unknown as ComponentType<
    Omit<ComponentProps<typeof SiteThemeProvider>, "children"> & {
      children?: ReactNode;
    }
  >;

  it("starts with hasExplicitPreference=false on unpersisted load, keeps data-theme absent in dark-OS admin, and persists light on setPreference", () => {
    const adminShell = document.createElement("div");
    adminShell.setAttribute("data-admin-shell", "");
    document.body.appendChild(adminShell);

    const latest: {current: SiteThemeContextValue | null} = {current: null};
    function Probe() {
      latest.current = useSiteTheme();
      return null;
    }

    try {
      render(
        createElement(
          ThemeProvider,
          {initialPreference: "light"},
          createElement(Probe),
        ),
      );

      expect(latest.current?.hasExplicitPreference).toBe(false);
      expect(latest.current?.preference).toBe("light");
      expect(latest.current?.resolved).toBe("dark");
      expect(latest.current?.source).toBe("system");
      expect(document.documentElement.dataset.theme).toBeUndefined();

      act(() => {
        latest.current?.setPreference("light");
      });

      expect(latest.current?.hasExplicitPreference).toBe(true);
      expect(latest.current?.preference).toBe("light");
      expect(latest.current?.resolved).toBe("light");
      expect(latest.current?.source).toBe("manual");
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=light`);
      expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("light");
    } finally {
      adminShell.remove();
    }
  });

  it("recovers hasExplicitPreference=true from persisted rl_theme=light cookie or localStorage", () => {
    const latest: {current: SiteThemeContextValue | null} = {current: null};
    function Probe() {
      latest.current = useSiteTheme();
      return null;
    }

    document.cookie = `${SITE_THEME_COOKIE}=light; Path=/`;
    const first = render(
      createElement(
        ThemeProvider,
        {initialPreference: "light"},
        createElement(Probe),
      ),
    );
    expect(latest.current?.hasExplicitPreference).toBe(true);
    expect(latest.current?.preference).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    first.unmount();

    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    delete document.documentElement.dataset.theme;
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, "light");
    render(
      createElement(
        ThemeProvider,
        {initialPreference: "light"},
        createElement(Probe),
      ),
    );
    expect(latest.current?.hasExplicitPreference).toBe(true);
    expect(latest.current?.preference).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("keeps standalone useSiteTheme() fallback consistent for unpersisted and explicit light", () => {
    const latest: {current: SiteThemeContextValue | null} = {current: null};
    function StandaloneProbe() {
      latest.current = useSiteTheme();
      return null;
    }

    render(createElement(StandaloneProbe));
    expect(latest.current?.hasExplicitPreference).toBe(false);
    expect(latest.current?.preference).toBe("light");
    expect(document.documentElement.dataset.theme).toBeUndefined();

    act(() => {
      latest.current?.setPreference("light");
    });
    expect(latest.current?.hasExplicitPreference).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=light`);
  });
});
