import {test, expect, type Page} from '@playwright/test';

async function mockAdminApis(page: Page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({json: {id: 'owner', role: 'admin', name: 'Владелец', email: 'owner@reinasleo.ru'}}),
  );
  await page.route('**/api/admin/**', (route) => {
    const url = route.request().url();
    if (url.includes('/api/admin/config')) {
      return route.fulfill({json: {}});
    }
    return route.fulfill({json: []});
  });
}

async function openProducts(page: Page) {
  await page.setViewportSize({width: 1440, height: 900});
  await mockAdminApis(page);
  await page.addInitScript(() => localStorage.setItem('reinasleo_token', 'owner-token'));
  await page
    .context()
    .addCookies([{name: 'rl_session', value: 'owner-session', domain: 'localhost', path: '/'}]);
  await page.goto('/ru/admin/products', {waitUntil: 'domcontentloaded'});
  await expect(page.getByRole('heading', {level: 1, name: 'Товары'})).toBeVisible();
}

test('на десктопе сайдбар следует Wave 2 Analytics-паритету', async ({page}) => {
  await openProducts(page);

  // Верхний блок «Весь магазин»
  const summary = page.locator('[data-section="summary"]');
  await expect(summary).toBeVisible();
  await expect(summary).toHaveAttribute('data-emphasis', '');
  await expect(summary.getByRole('link', {name: 'Общий свод'})).toHaveAttribute('href', '/analytics');
  await expect(summary.getByRole('link', {name: 'Общие цифры'})).toHaveAttribute(
    'href',
    '/analytics/figures',
  );

  // Переключатель площадок Ozon | WB | Сайт
  const switcher = page.getByRole('navigation', {name: 'Выбор площадки'});
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('a[data-glass-key="ozon"]')).toHaveAttribute('href', '/analytics/ozon');
  await expect(switcher.locator('a[data-glass-key="wb"]')).toHaveAttribute('href', '/analytics/wb');
  await expect(switcher.locator('a[data-glass-key="site"]')).toHaveAttribute('aria-current', 'page');

  // Постоянная колонка «Товары и поставки» + site-edit (не в «Финансах»)
  const goods = page.locator('[data-section="site-Товары и поставки"]');
  await expect(goods).toBeVisible();
  await expect(goods.locator('a[data-sidebar="menu-button"][href="/ru/admin/products"]')).toBeVisible();
  await expect(goods.locator('a[href="/ru/admin/inventory"]')).toBeVisible();
  await expect(goods.getByRole('switch')).toBeVisible();
  await expect(page.locator('[data-section="site-Финансы"]')).toHaveCount(0);
  await expect(page.getByRole('link', {name: 'Админка сайта', exact: true})).toHaveCount(0);

  // Прижатый вниз «Ввод данных» над кнопкой «На сайт»; «Служебное» вне сайдбара
  await expect(page.locator('[data-section="shared-data-entry"]')).toBeVisible();
  await expect(page.getByTestId('footer-to-site')).toHaveAttribute('href', '/ru');
  await expect(page.locator('[data-section="service"]')).toHaveCount(0);
});

test('split-chevron на «Витрине» раскрывает дочерние разделы и SectionSubnav переключает вкладки', async ({
  page,
}) => {
  await openProducts(page);

  const expandBtn = page.locator('button[data-sidebar-expand="site-storefront"]');
  await expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
  await expandBtn.click();
  await expect(expandBtn).toHaveAttribute('aria-expanded', 'true');

  const subMenu = page.locator('[data-sidebar="menu-sub"]');
  await expect(subMenu.getByRole('link', {name: 'Уход', exact: true})).toHaveAttribute(
    'href',
    '/ru/admin/care',
  );
  await expect(subMenu.getByRole('link', {name: 'Тексты', exact: true})).toHaveAttribute(
    'href',
    '/ru/admin/texts',
  );
  await expect(subMenu.getByRole('link', {name: 'Соцсети', exact: true})).toHaveAttribute(
    'href',
    '/ru/admin/socials',
  );
  await expect(subMenu.getByRole('link', {name: 'Главная', exact: true})).toHaveCount(0);

  // Переход по строке «Витрина» открывает /ru/admin/homepage с вкладками SectionSubnav
  await page.locator('a[data-sidebar="menu-button"][href="/ru/admin/homepage"]').click();
  await expect(page).toHaveURL(/\/ru\/admin\/homepage$/);

  const subnav = page.getByRole('navigation', {name: 'Разделы витрины'});
  await expect(subnav).toBeVisible();
  await expect(subnav.getByRole('link', {name: 'Главная', exact: true})).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(subnav.getByRole('link', {name: 'Уход', exact: true})).not.toHaveAttribute(
    'aria-current',
    'page',
  );

  await subnav.getByRole('link', {name: 'Уход', exact: true}).click();
  await expect(page).toHaveURL(/\/ru\/admin\/care$/);
  await expect(subnav.getByRole('link', {name: 'Уход', exact: true})).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('оболочка управления сайтом не использует золото прежней градиентной темы', async ({page}) => {
  await openProducts(page);
  const paintedGold = await page.evaluate(() =>
    Array.from(document.querySelectorAll('body *')).some((element) => {
      const style = getComputedStyle(element);
      return [style.color, style.backgroundColor, style.borderColor].includes('rgb(212, 165, 116)');
    }),
  );
  expect(paintedGold).toBe(false);
});

test('раздел управления сайтом остаётся на белой подложке', async ({page}) => {
  await openProducts(page);
  const background = await page
    .getByRole('heading', {level: 1, name: 'Товары'})
    .evaluate((element) => {
      let node: Element | null = element;
      while (node) {
        const color = getComputedStyle(node).backgroundColor;
        if (color && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') return color;
        node = node.parentElement;
      }
      return null;
    });
  expect(background).toBe('rgb(255, 255, 255)');
});
