import {describe, it, expect, afterEach, beforeEach, vi} from 'vitest';
import {render, screen, cleanup, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {SidebarProvider} from '@/components/ui/sidebar';
import {
  buildSidebarNavGroups,
  dataEntryNavigationGroups,
  platformGroups,
  profileServiceItems,
  storeSummaryNavigationGroups,
  type SidebarNavGroup,
} from '../app-shared';
import {NavFooter, NavGroup} from '../nav-group';
import {setViewport} from '../../../editor/__tests__/viewport';

// Wave 2: паритет меню с аналитикой (верхний «Весь магазин», группы «Сайт» с
// `site-edit` в «Товары и поставки», split-chevron на «Витрина» без дубля
// «Главная», нижний «Ввод данных», вынесенное в NavUser «Служебное» и футер
// «На сайт»).

vi.mock('next/navigation', () => ({
  usePathname: () => '/ru/admin/products',
}));
vi.mock('next-intl', () => ({useTranslations: () => (key: string) => key}));
vi.mock('@/components/editor/useEditMode', () => ({
  useEditMode: () => ({isAdmin: true, on: false, toggle: vi.fn()}),
}));

beforeEach(() => setViewport(1280));
afterEach(cleanup);

function renderGroup(group: SidebarNavGroup, pathname: string, activeItemId?: string) {
  return render(
    <SidebarProvider>
      <NavGroup {...group} pathname={pathname} activeItemId={activeItemId} />
    </SidebarProvider>,
  );
}

const linkTo = (href: string) => document.querySelector(`a[href="${href}"]`);

describe('«Весь магазин» и «Ввод данных»', () => {
  it('«Весь магазин» не складывается, выделен и показывает summary-home и summary-figures', () => {
    const [summary] = storeSummaryNavigationGroups('ru');
    expect(summary).toBeDefined();
    renderGroup(summary, '/ru/admin/products');

    const group = document.querySelector('[data-section="summary"]');
    expect(group).toHaveAttribute('data-emphasis');
    expect(within(group as HTMLElement).getByText('Весь магазин')).toBeInTheDocument();
    expect(within(group as HTMLElement).getByRole('link', {name: 'Общий свод'})).toHaveAttribute(
      'href',
      '/analytics',
    );
    expect(within(group as HTMLElement).getByRole('link', {name: 'Общие цифры'})).toHaveAttribute(
      'href',
      '/analytics/figures',
    );
  });

  it('«Ввод данных» не складывается и показывает себестоимость и операционные расходы', () => {
    const [dataEntry] = dataEntryNavigationGroups('ru');
    expect(dataEntry).toBeDefined();
    renderGroup(dataEntry, '/ru/admin/products');

    const group = document.querySelector('[data-section="shared-data-entry"]');
    expect(group).not.toBeNull();
    expect(within(group as HTMLElement).getByText('Ввод данных')).toBeInTheDocument();
    expect(within(group as HTMLElement).getByRole('link', {name: 'Себестоимость'})).toHaveAttribute(
      'href',
      '/analytics/data-entry/costs',
    );
    expect(within(group as HTMLElement).getByRole('link', {name: 'Операционные расходы'})).toHaveAttribute(
      'href',
      '/analytics/data-entry/operating-expenses',
    );
  });
});

describe('группы площадки «Сайт»', () => {
  it('site-edit («Правка») находится внутри «Товары и поставки», группы «Финансы» нет', () => {
    const groups = platformGroups('site', 'ru');
    expect(groups.some((g) => g.label === 'Финансы')).toBe(false);

    const goods = groups.find((g) => g.label === 'Товары и поставки');
    expect(goods).toBeDefined();
    expect(goods!.items.some((item) => item.id === 'site-edit')).toBe(true);

    renderGroup(goods!, '/ru/admin/products', 'site-products');
    const sectionEl = document.querySelector('[data-section="site-Товары и поставки"]');
    expect(sectionEl).not.toBeNull();
    expect(within(sectionEl as HTMLElement).getByRole('switch')).toBeInTheDocument();
  });

  it('«Служебное» отсутствует в группах сайдбара и экспортируется для NavUser', () => {
    expect(buildSidebarNavGroups('ru').some((g) => g.id === 'service')).toBe(false);
    expect(platformGroups('site', 'ru').some((g) => g.id === 'service')).toBe(false);
    expect(profileServiceItems.map((i) => i.id)).toEqual(
      expect.arrayContaining(['service-checklist', 'service-experiments', 'service-frozen', 'analytics-settings']),
    );
  });
});

describe('split-chevron для «Витрины»', () => {
  const goodsGroup = () => {
    const g = platformGroups('site', 'ru').find((x) => x.label === 'Товары и поставки');
    if (!g) throw new Error('нет группы Товары и поставки');
    return g;
  };

  it('ссылка ведёт на /ru/admin/homepage; шеврон раскрывает [Уход, Тексты, Соцсети] без дубля «Главная»', async () => {
    const user = userEvent.setup();
    renderGroup(goodsGroup(), '/ru/admin/homepage', 'site-storefront');

    const storefrontLink = screen.getByRole('link', {name: 'Витрина'});
    expect(storefrontLink).toHaveAttribute('href', '/ru/admin/homepage');
    expect(storefrontLink).toHaveAttribute('data-active', 'true');
    expect(storefrontLink).toHaveAttribute('aria-current', 'page');

    expect(linkTo('/ru/admin/care')).toBeNull();

    const expandBtn = document.querySelector('button[data-sidebar-expand="site-storefront"]');
    expect(expandBtn).not.toBeNull();
    expect(expandBtn).toHaveClass('analytics-sidebar-expand');
    expect(expandBtn).toHaveAttribute('data-parent-active', 'true');
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    expect(expandBtn).toHaveAttribute('aria-label', 'Раскрыть вложенные вкладки «Витрина»');

    await user.click(expandBtn as HTMLButtonElement);

    expect(expandBtn).toHaveAttribute('aria-expanded', 'true');
    expect(expandBtn).toHaveAttribute('aria-label', 'Свернуть вложенные вкладки «Витрина»');

    const subMenu = document.querySelector('[data-sidebar="menu-sub"]');
    expect(subMenu).not.toBeNull();
    expect(within(subMenu as HTMLElement).getAllByRole('link').map((el) => el.textContent)).toEqual([
      'Уход',
      'Тексты',
      'Соцсети',
    ]);
    expect(within(subMenu as HTMLElement).queryByRole('link', {name: 'Главная'})).toBeNull();
  });

  it('автоматически раскрывает вложенные вкладки на /ru/admin/care и подсвечивает «Уход»', () => {
    renderGroup(goodsGroup(), '/ru/admin/care', 'site-care');

    const expandBtn = document.querySelector('button[data-sidebar-expand="site-storefront"]');
    expect(expandBtn).not.toBeNull();
    expect(expandBtn).toHaveClass('analytics-sidebar-expand');
    expect(expandBtn).toHaveAttribute('data-parent-active', 'false');

    const careLink = screen.getByRole('link', {name: 'Уход'});
    expect(careLink).toHaveAttribute('href', '/ru/admin/care');
    expect(careLink).toHaveAttribute('data-active', 'true');
    expect(careLink).toHaveAttribute('aria-current', 'page');
    expect(document.querySelector('[data-sidebar="menu-sub"]')).not.toBeNull();
    expect(
      within(document.querySelector('[data-sidebar="menu-sub"]') as HTMLElement).queryByRole('link', {
        name: 'Главная',
      }),
    ).toBeNull();
  });

  it('выставляет analytics-sidebar-expand и data-parent-active="false" на /ru/admin/products', () => {
    renderGroup(goodsGroup(), '/ru/admin/products', 'site-products');

    const expandBtn = document.querySelector('button[data-sidebar-expand="site-storefront"]');
    expect(expandBtn).not.toBeNull();
    expect(expandBtn).toHaveClass('analytics-sidebar-expand');
    expect(expandBtn).toHaveAttribute('data-parent-active', 'false');
  });
});

describe('складывающиеся разделы', () => {
  const foldableSite = (): SidebarNavGroup => {
    const goods = platformGroups('site', 'ru').find((x) => x.label === 'Товары и поставки');
    if (!goods) throw new Error('нет группы Товары и поставки');
    return {...goods, id: 'site', label: 'Сайт', fold: true};
  };

  it('раздел без текущей страницы свёрнут, раскрывается руками и следует за переходом', async () => {
    const user = userEvent.setup();
    const {rerender} = renderGroup(foldableSite(), '/ru/account');

    expect(screen.getByText('Сайт')).toBeInTheDocument();
    expect(linkTo('/ru/admin/products')).toBeNull();

    await user.click(screen.getByRole('button', {name: 'Сайт'}));
    expect(linkTo('/ru/admin/products')).not.toBeNull();

    // На другом разделе после ручного закрытия остаётся свёрнутым; при переходе внутрь — раскрывается.
    await user.click(screen.getByRole('button', {name: 'Сайт'}));
    expect(linkTo('/ru/admin/products')).toBeNull();

    rerender(
      <SidebarProvider>
        <NavGroup {...foldableSite()} pathname="/ru/admin/products" activeItemId="site-products" />
      </SidebarProvider>,
    );
    expect(linkTo('/ru/admin/products')).not.toBeNull();
  });
});

describe('кнопки внизу панели', () => {
  it('«На сайт» ведёт на витрину своей локали с data-testid="footer-to-site"', () => {
    render(
      <SidebarProvider>
        <NavFooter locale="ru" />
      </SidebarProvider>,
    );
    const toSite = screen.getByRole('link', {name: 'На сайт'});
    expect(toSite).toHaveAttribute('href', '/ru');
    expect(toSite).toHaveAttribute('data-testid', 'footer-to-site');
    expect(toSite).toHaveAttribute('data-footer', 'footer-to-site');
  });
});
