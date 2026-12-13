import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
  DEFAULT_SITE_THEME,
  SITE_THEME_COOKIE,
  SITE_THEME_INIT_SCRIPT,
  SITE_THEME_SYNC_KEY,
  applySiteThemeToDocument,
  isNightHour,
  parseSiteThemeCookie,
  parseSiteThemePreference,
  persistSiteThemePreference,
  readSiteThemeFromDom,
  resolveEffectiveTheme,
  supportsSystemColorScheme,
} from "../siteTheme";

describe("siteTheme resolution & persistence", () => {
  beforeEach(() => {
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

    // Stock light stays light even at night
    const lightRes = applySiteThemeToDocument("light");
    expect(lightRes).toEqual({resolved: "light", source: "manual"});
    expect(document.documentElement.dataset.theme).toBeUndefined();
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

  it("writes cookie + attribute for dark/auto and clears cookie + attribute on stock light", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));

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

    persistSiteThemePreference("light");
    applySiteThemeToDocument("light");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(readSiteThemeFromDom()).toBe("light");
    expect(document.cookie).not.toContain(`${SITE_THEME_COOKIE}=`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("light");
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");
    expect(document.querySelector("meta[name=\"theme-color\"]")?.getAttribute("content")).toBe("#ffffff");
  });

  it("SITE_THEME_INIT_SCRIPT keeps stock light by default and applies dark/auto cookies synchronously without inserting head nodes", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    const headCountBefore = document.head.childElementCount;

    // 1. No cookie -> stock light even if dark OS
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

    // 5. Empty cookie + localStorage fallback ("dark" / "auto")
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

    // 6. Explicit rl_theme=light cookie overrides localStorage "dark" and clears data-theme
    delete document.documentElement.dataset.theme;
    document.cookie = `${SITE_THEME_COOKIE}=light; Path=/`;
    new Function(SITE_THEME_INIT_SCRIPT)();
    expect(document.documentElement.getAttribute("data-theme")).toBeNull();
    expect(document.querySelector("meta[name=\"color-scheme\"]")?.getAttribute("content")).toBe("light");

    expect(document.head.childElementCount).toBe(headCountBefore);
  });
});
