import {test, expect, type Page} from '@playwright/test';
import {openWhite, HYDRATION} from '../fixtures/white';

async function dismissCookieNoticeIfVisible(page: Page) {
  const cookieButton = page
    .getByRole('region', {name: /cookie|файл/i})
    .getByRole('button')
    .first();
  if (await cookieButton.waitFor({state: 'visible', timeout: HYDRATION}).then(() => true).catch(() => false)) {
    await cookieButton.click();
    await expect(cookieButton).toBeHidden();
  }
}

test.beforeEach(async ({page}) => {
  await page.route('**/api/auth/me', route => route.fulfill({status: 401, json: {}}));
});

test('desktop search opens global drawer via header/shortcut and filters catalogue cleanly', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await openWhite(page, '/ru/shop');
  await dismissCookieNoticeIfVisible(page);

  await expect(page.locator('#wv-shop-search')).toHaveCount(0);

  const sort = page.getByRole('combobox', {name: 'Сортировка'});
  await sort.focus();
  await expect(sort).toHaveCSS('border-bottom-color', 'rgb(28, 23, 20)');

  const headerSearch = page.locator('button[aria-label="Поиск по коллекции"]:visible').first();
  await headerSearch.click();

  const dialog = page.getByRole('dialog');
  const input = page.locator('#wv-global-search-input');
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();

  await input.fill('платье');
  await expect(dialog.locator('a[href*="/product/"]').first()).toBeVisible({timeout: HYDRATION});
  await input.press('Enter');

  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/ru\/shop\?q=/);
  await expect(page.getByText('Поиск: «платье»')).toBeVisible();

  const clearBtn = page.getByRole('button', {name: /Очистить поиск|Сбросить/}).first();
  await clearBtn.click();
  await expect(page).toHaveURL(/\/ru\/shop$/);
  await expect(page.getByText('Поиск: «платье»')).toBeHidden();
});

test('mobile header search trigger opens drawer with focus and deep-link focus=search works', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openWhite(page, '/ru/shop');
  await dismissCookieNoticeIfVisible(page);

  const trigger = page.locator('header button[aria-label="Поиск по коллекции"]:visible').first();
  await trigger.click();

  const dialog = page.getByRole('dialog');
  const input = page.locator('#wv-global-search-input');
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();

  const fontSize = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize).toBeGreaterThanOrEqual(16);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(input).toBeHidden();

  await openWhite(page, '/ru/shop?focus=search');
  await expect(dialog).toBeVisible({timeout: HYDRATION});
  await expect(input).toBeFocused({timeout: HYDRATION});
});

test('account tabs offer a single tab stop and Arrow/Home/End navigation', async ({page}) => {
  await openWhite(page, '/en/account');
  const signIn = page.getByRole('tab', {name: 'Sign in', exact: true});
  const signUp = page.getByRole('tab', {name: 'Sign up', exact: true});
  await signIn.focus();
  await page.keyboard.press('ArrowRight');
  await expect(signUp).toBeFocused();
  await expect(page.getByRole('tabpanel', {name: 'Sign up', exact: true})).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Email', {exact: true})).toBeFocused();
  await signUp.focus();
  await page.keyboard.press('Home');
  await expect(signIn).toBeFocused();
  await page.keyboard.press('End');
  await expect(signUp).toBeFocused();
});
