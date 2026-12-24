import {readFileSync} from "node:fs";
import {join} from "node:path";
import {renderToStaticMarkup} from "react-dom/server";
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

const {setPreferenceSpy, forceLensReady} = vi.hoisted(() => ({
  setPreferenceSpy: vi.fn<
    (next: SiteThemePreference, origin?: ThemeTransitionOrigin) => void
  >(),
  forceLensReady: {value: null as boolean | null},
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

vi.mock("@/lib/use-liquid-lens", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/use-liquid-lens")>();
  return {
    ...actual,
    useLiquidLens: <T extends string>(
      opts: Parameters<typeof actual.useLiquidLens<T>>[0],
    ) => {
      if (forceLensReady.value !== null) {
        return {
          trackRef: {current: null},
          thumbRef: {current: null},
          registerItem: () => () => {},
          isDragging: false,
          isLensReady: forceLensReady.value,
          trackHandlers: {
            onPointerDown: () => {},
            onClickCapture: () => {},
          },
        };
      }
      return actual.useLiquidLens(opts);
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

function mockRect(
  el: Element,
  rect: {left: number; top: number; width: number; height: number},
) {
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
    forceLensReady.value = null;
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
    forceLensReady.value = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.head
      .querySelectorAll('meta[name="color-scheme"], meta[name="theme-color"]')
      .forEach((el) => el.remove());
  });

  it("contains zero dark: modifiers and zero bare accent classes", () => {
    const src = readFileSync(join(__dirname, "WhiteThemeSwitch.tsx"), "utf8");
    expect(src).not.toMatch(/\bdark:[a-z[]/);
    expect(src).not.toMatch(/\b(?:bg|text|border)-accent(?!-foreground)\b/);
  });

  it("renders SSR fallback translateX on .analytics-theme-thumb before lens hydration across footer, account, and menu", () => {
    forceLensReady.value = false;
    for (const [pref, expectedShift, expectedIcon] of [
      ["light", "0%", "analytics-icon-sun"],
      ["auto", "100%", "analytics-icon-auto"],
      ["dark", "200%", "analytics-icon-moon"],
    ] as const) {
      const footerHtml = renderToStaticMarkup(
        <NextIntlClientProvider locale="ru" messages={ru as never}>
          <SiteThemeProvider initialPreference={pref} initialHasExplicitPreference={true}>
            <WhiteThemeSwitch variant="footer" />
          </SiteThemeProvider>
        </NextIntlClientProvider>,
      );
      expect(footerHtml).toContain("analytics-theme-thumb");
      expect(footerHtml).toContain('data-glass-rim="true"');
      expect(footerHtml).toContain("analytics-glass-rim");
      expect(footerHtml).toContain(`translateX(${expectedShift})`);
      expect(footerHtml).toContain(expectedIcon);
      expect(footerHtml).toContain("w-[132px]");
      expect(footerHtml).not.toContain("w-[124px]");
      expect(footerHtml).toContain("wv-theme-opt-hit");

      const menuHtml = renderToStaticMarkup(
        <SiteThemeProvider initialPreference={pref} initialHasExplicitPreference={true}>
          <WhiteThemeSwitch variant="menu" />
        </SiteThemeProvider>,
      );
      expect(menuHtml).toContain("analytics-theme-thumb");
      expect(menuHtml).toContain(`translateX(${expectedShift})`);
      expect(menuHtml).toContain(expectedIcon);
      expect(menuHtml).not.toContain("Оформление");
    }

    // Unpersisted admin SSR menu defaults visually to "auto" (100%)
    const unpersistedMenuHtml = renderToStaticMarkup(
      <SiteThemeProvider initialPreference="light" initialHasExplicitPreference={false}>
        <WhiteThemeSwitch variant="menu" />
      </SiteThemeProvider>,
    );
    expect(unpersistedMenuHtml).toContain("translateX(100%)");
    expect(unpersistedMenuHtml).toContain("analytics-icon-auto");
  });

  it("omits inline translateX style on .analytics-theme-thumb when useLiquidLens reports isLensReady: true", () => {
    forceLensReady.value = true;
    const {container} = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="dark" initialHasExplicitPreference={true}>
          <WhiteThemeSwitch variant="footer" />
          <WhiteThemeSwitch variant="account" />
          <WhiteThemeSwitch variant="menu" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    const thumbs = Array.from(
      container.querySelectorAll<HTMLElement>(".analytics-theme-thumb"),
    );
    expect(thumbs).toHaveLength(3);
    for (const thumb of thumbs) {
      expect(thumb.getAttribute("style")).toBeNull();
      expect(
        thumb.querySelector('[data-glass-rim="true"].analytics-glass-rim'),
      ).not.toBeNull();
    }
  });

  it("defaults to stock Light with Crystal Liquid Glass thumb, footer 132px guard, account card, and explicit rl_theme=light persistence", async () => {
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
    expect(screen.getAllByRole("radio", {name: "Светлая"})[0]).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Footer touch-target guard: exact h-7 w-[132px] (44px per button) + wv-theme-opt-hit
    const footerGroup = screen.getByRole("radiogroup", {
      name: "Тема оформления",
    });
    const footerTrack = footerGroup.querySelector(".w-\\[132px\\]");
    expect(footerTrack).not.toBeNull();
    expect(footerTrack?.className).toContain("h-7");
    expect(footerTrack?.className).not.toContain("w-[124px]");
    expect(footerTrack).toHaveAttribute("data-glass-hydrated", "true");
    const footerButtons = Array.from(
      footerGroup.querySelectorAll<HTMLButtonElement>('button[role="radio"]'),
    );
    expect(footerButtons).toHaveLength(3);
    for (const btn of footerButtons) {
      expect(btn.className).toContain("wv-theme-opt-hit");
      expect(btn.className).toContain("font-medium");
      expect(btn.dataset.glassKey).toBe(btn.dataset.themeOption);
    }

    // Account editorial wrapper + heading + Crystal Liquid Glass thumb
    expect(screen.getByText("Оформление")).toBeInTheDocument();

    const thumbs = () =>
      Array.from(container.querySelectorAll<HTMLElement>(".analytics-theme-thumb"));
    expect(thumbs()).toHaveLength(2);
    for (const thumb of thumbs()) {
      expect(thumb.className).toContain("z-20");
      expect(thumb).toHaveAttribute("data-lens-managed", "true");
      expect(thumb.querySelector('[data-glass-rim="true"].analytics-glass-rim')).not.toBeNull();
      expect(thumb.style.transform).not.toContain("translateX(");
    }
    expect(container.querySelectorAll(".analytics-icon-sun")).toHaveLength(2);

    // Click Dark in footer -> syncs account switch, sets cookie & data-theme
    const darkRadios = screen.getAllByRole("radio", {name: "Тёмная"});
    await user.click(darkRadios[0]!);

    expect(darkRadios[0]).toHaveAttribute("aria-checked", "true");
    expect(darkRadios[1]).toHaveAttribute("aria-checked", "true");
    expect(container.querySelectorAll(".analytics-icon-moon")).toHaveLength(2);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=dark`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("dark");

    // Click Auto in account -> sets data-theme="auto"
    const autoRadios = screen.getAllByRole("radio", {name: "Авто"});
    await user.click(autoRadios[1]!);

    expect(autoRadios[0]).toHaveAttribute("aria-checked", "true");
    expect(autoRadios[1]).toHaveAttribute("aria-checked", "true");
    expect(container.querySelectorAll(".analytics-icon-auto")).toHaveLength(2);
    expect(document.documentElement.dataset.theme).toBe("auto");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=auto`);

    // Click Light back in footer -> persists explicit rl_theme=light & data-theme="light"
    const lightRadios = screen.getAllByRole("radio", {name: "Светлая"});
    await user.click(lightRadios[0]!);

    expect(lightRadios[0]).toHaveAttribute("aria-checked", "true");
    expect(lightRadios[1]).toHaveAttribute("aria-checked", "true");
    expect(container.querySelectorAll(".analytics-icon-sun")).toHaveLength(2);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=light`);
    expect(window.localStorage.getItem(SITE_THEME_SYNC_KEY)).toBe("light");
  });

  it("variant=menu works without NextIntlClientProvider and highlights auto when hasExplicitPreference is false", async () => {
    const user = userEvent.setup();
    const {container} = render(
      <SiteThemeProvider initialPreference="light" initialHasExplicitPreference={false}>
        <WhiteThemeSwitch variant="menu" />
      </SiteThemeProvider>,
    );

    const group = screen.getByRole("radiogroup", {name: "Тема оформления"});
    expect(group).toBeInTheDocument();
    expect(screen.queryByText("Оформление")).not.toBeInTheDocument();

    const lightBtn = screen.getByRole("radio", {name: "Светлая"});
    const autoBtn = screen.getByRole("radio", {name: "Авто"});
    const darkBtn = screen.getByRole("radio", {name: "Тёмная"});

    // Unpersisted admin load is OS-driven -> visually highlights "auto"
    expect(autoBtn).toHaveAttribute("aria-checked", "true");
    expect(autoBtn).toHaveAttribute("tabindex", "0");
    expect(lightBtn).toHaveAttribute("aria-checked", "false");
    expect(darkBtn).toHaveAttribute("aria-checked", "false");
    expect(container.querySelector(".analytics-icon-auto")).not.toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();

    // Clicking manual Light persists rl_theme=light & data-theme="light", switching menu highlight to Light
    mockRect(lightBtn, {left: 10, top: 20, width: 80, height: 34});
    await user.click(lightBtn);

    expect(setPreferenceSpy).toHaveBeenLastCalledWith("light", {x: 50, y: 37});
    expect(lightBtn).toHaveAttribute("aria-checked", "true");
    expect(autoBtn).toHaveAttribute("aria-checked", "false");
    expect(container.querySelector(".analytics-icon-sun")).not.toBeNull();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=light`);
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
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain(`${SITE_THEME_COOKIE}=light`);
  });

  it("supports keyboard navigation in variant=menu starting from unpersisted auto", async () => {
    const user = userEvent.setup();
    render(
      <SiteThemeProvider initialPreference="light" initialHasExplicitPreference={false}>
        <WhiteThemeSwitch variant="menu" />
      </SiteThemeProvider>,
    );

    const lightBtn = screen.getByRole("radio", {name: "Светлая"});
    const autoBtn = screen.getByRole("radio", {name: "Авто"});
    const darkBtn = screen.getByRole("radio", {name: "Тёмная"});
    mockRect(darkBtn, {left: 160, top: 40, width: 80, height: 34});
    mockRect(lightBtn, {left: 0, top: 40, width: 80, height: 34});

    autoBtn.focus();
    await user.keyboard("{ArrowRight}");
    expect(darkBtn).toHaveFocus();
    expect(darkBtn).toHaveAttribute("aria-checked", "true");
    expect(setPreferenceSpy).toHaveBeenLastCalledWith("dark", {x: 200, y: 57});

    await user.keyboard("{Home}");
    expect(lightBtn).toHaveFocus();
    expect(lightBtn).toHaveAttribute("aria-checked", "true");
    expect(setPreferenceSpy).toHaveBeenLastCalledWith("light", {x: 40, y: 57});
  });

  it("recovers saved dark/auto/light cookie and localStorage preference over SSG stock initialPreference=light", () => {
    forceLensReady.value = false;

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
    expect(
      first.container.querySelector<HTMLElement>(".analytics-theme-thumb")?.style.transform,
    ).toBe("translateX(200%)");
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
    expect(
      second.container.querySelector<HTMLElement>(".analytics-theme-thumb")?.style.transform,
    ).toBe("translateX(100%)");
    expect(document.documentElement.dataset.theme).toBe("auto");
    second.unmount();

    // 3. Cookie rl_theme=light sets hasExplicitPreference=true so variant=menu shows Light
    document.cookie = `${SITE_THEME_COOKIE}=light; Path=/`;
    delete document.documentElement.dataset.theme;
    const third = render(
      <SiteThemeProvider initialPreference="light">
        <WhiteThemeSwitch variant="menu" />
      </SiteThemeProvider>,
    );
    expect(screen.getByRole("radio", {name: "Светлая"})).toHaveAttribute("aria-checked", "true");
    expect(
      third.container.querySelector<HTMLElement>(".analytics-theme-thumb")?.style.transform,
    ).toBe("translateX(0%)");
    expect(document.documentElement.dataset.theme).toBe("light");
    third.unmount();

    // 4. Empty cookie + localStorage rl_theme_sync=dark fallback recovers cleanly
    document.cookie = `${SITE_THEME_COOKIE}=; Path=/; Max-Age=0`;
    delete document.documentElement.dataset.theme;
    window.localStorage.setItem(SITE_THEME_SYNC_KEY, "dark");
    const fourth = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light">
          <WhiteThemeSwitch variant="footer" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("radio", {name: "Тёмная"})).toHaveAttribute("aria-checked", "true");
    expect(
      fourth.container.querySelector<HTMLElement>(".analytics-theme-thumb")?.style.transform,
    ).toBe("translateX(200%)");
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

  it("renders Solar Linear data-icon attributes across footer, account, and menu variants", () => {
    const {container} = render(
      <NextIntlClientProvider locale="ru" messages={ru as never}>
        <SiteThemeProvider initialPreference="light" initialHasExplicitPreference={true}>
          <WhiteThemeSwitch variant="footer" />
          <WhiteThemeSwitch variant="account" />
          <WhiteThemeSwitch variant="menu" />
        </SiteThemeProvider>
      </NextIntlClientProvider>,
    );

    const expectedIcons: ReadonlyArray<readonly [SiteThemePreference, string]> = [
      ["light", "sun-linear"],
      ["auto", "cloud-sun-2-linear"],
      ["dark", "moon-linear"],
    ];

    for (const [option, iconName] of expectedIcons) {
      const svgs = Array.from(
        container.querySelectorAll<SVGElement>(
          `button[data-theme-option="${option}"] svg`,
        ),
      );
      expect(svgs).toHaveLength(3);
      for (const svg of svgs) {
        expect(svg).toHaveAttribute("data-icon", iconName);
        expect(svg.querySelector('[stroke-width="1.5"]')).not.toBeNull();
      }
    }
  });
});
