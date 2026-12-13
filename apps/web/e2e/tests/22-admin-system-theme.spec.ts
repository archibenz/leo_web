import {test, expect, type Page} from "@playwright/test";

// Системная тёмная тема: админка следует `prefers-color-scheme: dark`,
// витрина в стоке остаётся светлой и следует за устройством при выборе «Авто».
const DARK_BG = "rgb(18, 18, 18)"; // 0 0% 7%
const DARK_POPOVER = /^rgb\((25, 25, 25|26, 26, 26)\)$/; // 10% rounds differently in WebKit.
const DARK_BORDER = "rgb(51, 51, 51)"; // 0 0% 20%
const WHITE = "rgb(255, 255, 255)";

async function asOwner(page: Page): Promise<void> {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify({id: "owner", role: "admin"})}),
  );
  await page.addInitScript(() => window.localStorage.setItem("reinasleo_token", "owner-token"));
  await page.context().addCookies([{name: "rl_session", value: "owner-session", domain: "localhost", path: "/"}]);
  const dashboard = {
    totalProducts: 4, totalCollections: 2, lowStockCount: 0, outOfStockCount: 0, totalAlerts: 0,
    totalUsers: 3, totalOrders: 0, totalRevenue: 0, newUsers7d: 0, newOrders7d: 0, revenue7d: 0,
    totalBotVisits: 0, botVisits7d: 0, uniqueBotUsers7d: 0,
  };
  await page.route("**/api/admin/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: route.request().url().includes("/api/admin/dashboard") ? JSON.stringify(dashboard) : "[]",
    }),
  );
}

async function openAdmin(page: Page): Promise<void> {
  await asOwner(page);
  await page.goto("/ru/admin/products");
  await expect(page.locator("[data-admin-shell] [data-slot=\"sidebar-inner\"], [data-admin-shell] [data-sidebar]").first())
    .toBeAttached();
  await expect(page.getByRole("button", {name: "Мой аккаунт"})).toBeVisible();
}

async function background(page: Page, selector: string): Promise<string> {
  return page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
}

test.describe("тёмная системная тема", () => {
  test.use({colorScheme: "dark"});

  test("админка тёмная целиком, и всплывающее меню тоже", async ({page}) => {
    await openAdmin(page);

    expect(await background(page, "body")).toBe(DARK_BG);
    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
    await expect(page.locator("header.sticky.border-b").first()).toHaveCSS("border-bottom-color", DARK_BORDER);

    await page.getByRole("button", {name: "Мой аккаунт"}).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(menu).toHaveCSS("background-color", DARK_POPOVER);
  });

  test("витрина в стоке светлая и темнеет при переключении на «Авто»", async ({page}) => {
    await page.goto("/ru");
    await expect(page.locator(".wv-root").first()).toBeAttached();
    await expect(page.locator("[data-admin-shell]")).toHaveCount(0);

    expect(await background(page, "body")).toBe(WHITE);
    await expect(page.locator("html")).toHaveCSS("color-scheme", "light");

    await page.locator("footer [data-theme-option=\"auto\"]").click();
    expect(await background(page, "body")).toBe(DARK_BG);
    await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  });
});

test.describe("светлая системная тема", () => {
  test.use({colorScheme: "light"});

  test("админка белая, как была", async ({page}) => {
    await openAdmin(page);

    expect(await background(page, "body")).toBe(WHITE);
  });
});
