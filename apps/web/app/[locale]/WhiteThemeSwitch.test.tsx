import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {NextIntlClientProvider} from "next-intl";
import WhiteThemeSwitch from "./WhiteThemeSwitch";
import {SiteThemeProvider} from "../../components/theme/SiteThemeProvider";
import {SITE_THEME_COOKIE, SITE_THEME_SYNC_KEY} from "../../lib/theme/siteTheme";
import ru from "../../messages/ru.json";

describe("WhiteThemeSwitch", () => {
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
    cleanup();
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
});
