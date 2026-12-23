import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {NextIntlClientProvider} from "next-intl";
import WhiteThemeSwitch from "./WhiteThemeSwitch";
import {SiteThemeProvider} from "../../components/theme/SiteThemeProvider";
import {
  SITE_THEME_COOKIE,
  SITE_THEME_SYNC_KEY,
  type SiteThemePreference,
  type ThemeTransitionOrigin,
} from "../../lib/theme/siteTheme";
import ru from "../../messages/ru.json";

const {setPreferenceSpy} = vi.hoisted(() => ({
  setPreferenceSpy: vi.fn<
    (next: SiteThemePreference, origin?: ThemeTransitionOrigin) => void
  >(),
}));

vi.mock("../../components/theme/SiteThemeProvider", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../components/theme/SiteThemeProvider")
    >();
  return {
    ...actual,
    useSiteTheme: () => {
      const value = actual.useSiteTheme();
      return {
        ...value,
        setPreference: (
          next: SiteThemePreference,
          origin?: ThemeTransitionOrigin,
        ) => {
          setPreferenceSpy(next, origin);
          value.setPreference(next, origin);
        },
      };
    },
  };
});

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function mockRect(el: Element, rect: {left: number; top: number; width: number; height: number}) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  });
}

describe("WhiteThemeSwitch", () => {
  beforeEach(() => {
    setPreferenceSpy.mockClear();
    if (typeof window.localStorage?.clear !== "function") {
      vi.stubGlobal("localStorage", createMemoryStorage());
    }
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
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.head.querySelectorAll("meta[name=\"color-scheme\"], meta[name=\"theme-color\"]").forEach((el) => el.remove());
  });

  it("defaults to stock Light, uses sliding capsule radiogroup/radio (never switch), and syncs footer + account", async () => {
    const user = userEvent.setup();
    const {container} = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
          <WhiteThemeSwitch variant="account" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.getAllByRole("radiogroup")).toHaveLength(2);
    expect(screen.getAllByRole("radio", {name: "Светлая"})[0]).toHaveAttribute("aria-checked", "true");

    const thumbs = () => Array.from(container.querySelectorAll<HTMLElement>(".wv-theme-thumb"));
    expect(thumbs().every((el) => el.style.transform === "translateX(0%)")).toBe(true);

    // Click Dark in footer -> moves thumb to 200%, syncs account switch, sets cookie & data-theme
    const darkRadios = screen.getAllByRole("radio", {name: "Тёмная"});
    await user.click(darkRadios[0]!);

    expect(darkRadios[0]).toHaveAttribute("aria-checked", "true");
    expect(darkRadios[1]).toHaveAttribute("aria-checked", "true");
    expect(thumbs().every((el) => el.style.transform === "translateX(200%)")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=dark`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("dark");

    // Click Auto in account -> moves thumb to 100%, sets data-theme="auto"
    const autoRadios = screen.getAllByRole("radio", {name: "Авто"});
    await user.click(autoRadios[1]!);

    expect(autoRadios[0]).toHaveAttribute("aria-checked", "true");
    expect(autoRadios[1]).toHaveAttribute("aria-checked", "true");
    expect(thumbs().every((el) => el.style.transform === "translateX(100%)")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("auto");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=auto`);

    // Click Light back in footer -> clears cookie, removes data-theme, thumb returns to 0%
    const lightRadios = screen.getAllByRole("radio", {name: "Светлая"});
    await user.click(lightRadios[0]!);

    expect(lightRadios[0]).toHaveAttribute("aria-checked", "true");
    expect(lightRadios[1]).toHaveAttribute("aria-checked", "true");
    expect(thumbs().every((el) => el.style.transform === "translateX(0%)")).toBe(true);
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.cookie).not.toContain(`${SITE_THEME_COOKIE}=`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("light");
  });

  it("supports arrow-key, Home and End navigation across Light -> Auto -> Dark", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    const lightBtn = screen.getByRole("radio", {name: "Светлая"});
    const autoBtn = screen.getByRole("radio", {name: "Авто"});
    const darkBtn = screen.getByRole("radio", {name: "Тёмная"});

    lightBtn.focus();
    await user.keyboard("{ArrowRight}");
    expect(autoBtn).toHaveFocus();
    expect(autoBtn).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.dataset.theme).toBe("auto");

    await user.keyboard("{End}");
    expect(darkBtn).toHaveFocus();
    expect(document.documentElement.dataset.theme).toBe("dark");

    await user.keyboard("{Home}");
    expect(lightBtn).toHaveFocus();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("recovers saved dark/auto cookie and localStorage preference over SSG stock initialPreference=light", () => {
    // 1. Cookie rl_theme=dark recovers over initialPreference="light"
    document.cookie = `${SITE_THEME_COOKIE}=dark; Path=/`;
    const first = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("radio", {name: "Тёмная"})).toHaveAttribute("aria-checked", "true");
    expect(first.container.querySelector<HTMLElement>(".wv-theme-thumb")?.style.transform).toBe("translateX(200%)");
    expect(document.documentElement.dataset.theme).toBe("dark");
    first.unmount();

    // 2. Cookie rl_theme=auto recovers over initialPreference="light"
    document.cookie = `${SITE_THEME_COOKIE}=auto; Path=/`;
    delete document.documentElement.dataset.theme;
    const second = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="account" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("radio", {name: "Авто"})).toHaveAttribute("aria-checked", "true");
    expect(second.container.querySelector<HTMLElement>(".wv-theme-thumb")?.style.transform).toBe("translateX(100%)");
    expect(document.documentElement.dataset.theme).toBe("auto");
    second.unmount();

    // 3. Empty cookie + localStorage rl_theme_sync=dark fallback recovers cleanly
    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    delete document.documentElement.dataset.theme;
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, "dark");
    const third = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("radio", {name: "Тёмная"})).toHaveAttribute("aria-checked", "true");
    expect(third.container.querySelector<HTMLElement>(".wv-theme-thumb")?.style.transform).toBe("translateX(200%)");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("passes clicked button center coordinates from getBoundingClientRect in footer and account variants", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
          <WhiteThemeSwitch variant="account" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    const footerDarkBtn = screen.getAllByRole("radio", {name: "Тёмная"})[0]!;
    const accountAutoBtn = screen.getAllByRole("radio", {name: "Авто"})[1]!;

    mockRect(footerDarkBtn, {left: 100, top: 200, width: 44, height: 28});
    mockRect(accountAutoBtn, {left: 320, top: 410, width: 90, height: 40});

    await user.click(footerDarkBtn);
    expect(setPreferenceSpy).toHaveBeenLastCalledWith("dark", {x: 122, y: 214});

    await user.click(accountAutoBtn);
    expect(setPreferenceSpy).toHaveBeenLastCalledWith("auto", {x: 365, y: 430});
  });

  it("passes target button center coordinates on ArrowRight keyboard navigation", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    const lightBtn = screen.getByRole("radio", {name: "Светлая"});
    const autoBtn = screen.getByRole("radio", {name: "Авто"});
    mockRect(autoBtn, {left: 240, top: 500, width: 44, height: 28});

    lightBtn.focus();
    await user.keyboard("{ArrowRight}");

    expect(autoBtn).toHaveFocus();
    expect(setPreferenceSpy).toHaveBeenLastCalledWith("auto", {x: 262, y: 514});
  });

  it("omits custom origin when getBoundingClientRect is zero-sized", async () => {
    const user = userEvent.setup();
    render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    const darkBtn = screen.getByRole("radio", {name: "Тёмная"});
    mockRect(darkBtn, {left: 0, top: 0, width: 0, height: 0});

    await user.click(darkBtn);

    expect(setPreferenceSpy).toHaveBeenLastCalledWith("dark", undefined);
  });
});
