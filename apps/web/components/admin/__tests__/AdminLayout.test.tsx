import {render, screen, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, it, expect, vi, beforeEach} from 'vitest';
import {setViewport as setMediaViewport} from '../../editor/__tests__/viewport';
import AdminLayout from '../AdminLayout';

// Владелец жаловался: на телефоне меню занимает весь первый экран. Требование
// из этого выросло такое — первым виден РАЗДЕЛ, а не список разделов.
// На десктопе панель соответствует Wave 2 Analytics-паритету:
// «Весь магазин» -> переключатель Ozon | WB | Сайт -> группы «Сайт»
// (`site-edit` в «Товары и поставки», `site-storefront` со split-chevron)
// -> прижатый вниз «Ввод данных» -> «На сайт». «Служебное» перенесено в NavUser.

vi.mock('next/navigation', () => ({
  usePathname: () => '/ru/admin/products',
  useRouter: () => ({push: vi.fn(), refresh: vi.fn()}),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@/components/editor/useEditMode', () => ({
  useEditMode: () => ({isAdmin: true, on: false, toggle: vi.fn()}),
}));

// Один источник правды о пользователе на всю админку: этим же контекстом
// пользуется и меню в шапке (shell/nav-user.tsx).
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    isAdmin: true,
    user: {id: 1, email: 'a@b.c', name: 'Александр'},
    logout: vi.fn(),
  }),
}));

// Панель спрашивает ширину экрана через matchMedia (min-width / max-width),
// которого в jsdom нет. Используем общий хелпер editor/__tests__/viewport.
function setViewport(width: number) {
  Object.defineProperty(window, 'innerWidth', {value: width, configurable: true, writable: true});
  setMediaViewport(width);
}

const PHONE = 390;
const DESKTOP = 1440;

const link = (href: string) => document.querySelector(`a[href="${href}"]`);
const menuLink = (href: string) => document.querySelector(`a[data-sidebar="menu-button"][href="${href}"]`);

beforeEach(() => {
  document.cookie = 'sidebar_state=; Path=/; Max-Age=0';
});

describe('оболочка админки на телефоне — первым виден раздел', () => {
  it('содержимое раздела видно сразу', () => {
    setViewport(PHONE);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    expect(screen.getByText('содержимое раздела')).toBeVisible();
  });

  it('списка разделов нет в разметке, пока его не позвали', () => {
    setViewport(PHONE);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    expect(menuLink('/ru/admin/products')).toBeNull();
    expect(link('/ru/admin/inventory')).toBeNull();
    expect(screen.queryByText('Витрина')).toBeNull();
    expect(screen.queryByRole('navigation', {name: 'Выбор площадки'})).toBeNull();
  });

  it('нажатие на кнопку выводит разделы и переключатель площадок', async () => {
    setViewport(PHONE);
    const user = userEvent.setup();
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    await user.click(screen.getByRole('button', {name: 'toggleNav'}));

    expect(await screen.findByText('Витрина')).toBeInTheDocument();
    expect(menuLink('/ru/admin/products')).not.toBeNull();
    expect(screen.getByRole('navigation', {name: 'Выбор площадки'})).toBeInTheDocument();
  });
});

describe('оболочка админки на мониторе — Wave 2 Analytics-паритет', () => {
  it('показывает «Весь магазин», разделы «Сайт», прижатый «Ввод данных» и «На сайт» без «Служебного»', () => {
    setViewport(DESKTOP);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    // Верхний блок «Весь магазин»
    const summaryGroup = document.querySelector('[data-section="summary"]');
    expect(summaryGroup).not.toBeNull();
    expect(summaryGroup).toHaveAttribute('data-emphasis');
    expect(within(summaryGroup as HTMLElement).getByRole('link', {name: 'Общий свод'})).toHaveAttribute(
      'href',
      '/analytics',
    );
    expect(within(summaryGroup as HTMLElement).getByRole('link', {name: 'Общие цифры'})).toHaveAttribute(
      'href',
      '/analytics/figures',
    );

    // Пункты сайта видны сразу
    expect(menuLink('/ru/admin/products')).not.toBeNull();
    expect(link('/ru/admin/inventory')).not.toBeNull();
    // «Коллекций» в меню нет (24.09): сайт их не читает, ими управляет бот.
    expect(link('/ru/admin/collections')).toBeNull();

    // Нижний блок «Ввод данных» прижат (mt-auto) прямо над футером «На сайт»
    const dataEntryGroup = document.querySelector('[data-section="shared-data-entry"]');
    expect(dataEntryGroup).not.toBeNull();
    expect(dataEntryGroup?.parentElement?.className).toMatch(/\bmt-auto\b/);
    expect(within(dataEntryGroup as HTMLElement).getByRole('link', {name: 'Себестоимость'})).toHaveAttribute(
      'href',
      '/analytics/data-entry/costs',
    );
    expect(within(dataEntryGroup as HTMLElement).getByRole('link', {name: 'Операционные расходы'})).toHaveAttribute(
      'href',
      '/analytics/data-entry/operating-expenses',
    );
    expect(screen.getByTestId('footer-to-site')).toHaveAttribute('href', '/ru');

    // «Служебное» ушло в меню профиля NavUser
    expect(document.querySelector('[data-section="service"]')).toBeNull();
    expect(screen.queryByText('Служебное')).toBeNull();
    expect(link('/analytics/finance/checklist')).toBeNull();
  });

  it('переключатель Ozon | WB | Сайт ведёт в /analytics/ozon, /analytics/wb и держит «Сайт» активным', () => {
    setViewport(DESKTOP);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    const switcher = screen.getByRole('navigation', {name: 'Выбор площадки'});
    expect(switcher.querySelector('a[data-glass-key="ozon"]')).toHaveAttribute('href', '/analytics/ozon');
    expect(switcher.querySelector('a[data-glass-key="wb"]')).toHaveAttribute('href', '/analytics/wb');

    const siteTab = switcher.querySelector('a[data-glass-key="site"]');
    expect(siteTab).toHaveAttribute('href', '/ru/admin/products');
    expect(siteTab).toHaveAttribute('aria-current', 'page');
  });

  it('кладет «Правку» (site-edit) в «Товары и поставки», а не в «Финансы»', () => {
    setViewport(DESKTOP);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    const goodsGroup = document.querySelector('[data-section="site-Товары и поставки"]');
    expect(goodsGroup).not.toBeNull();
    expect(within(goodsGroup as HTMLElement).getByRole('switch')).toBeInTheDocument();
    expect(document.querySelector('[data-section="site-Финансы"]')).toBeNull();
  });

  it('«Витрина» работает со split-chevron: ссылка ведёт на /ru/admin/homepage, кнопка раскрывает [Уход, Тексты, Соцсети] без дубля «Главная»', async () => {
    setViewport(DESKTOP);
    const user = userEvent.setup();
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    expect(menuLink('/ru/admin/homepage')).toHaveTextContent('Витрина');
    expect(link('/ru/admin/care')).toBeNull();

    const expandBtn = document.querySelector('button[data-sidebar-expand="site-storefront"]');
    expect(expandBtn).not.toBeNull();
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(expandBtn as HTMLButtonElement);

    expect(expandBtn).toHaveAttribute('aria-expanded', 'true');
    const subMenu = document.querySelector('[data-sidebar="menu-sub"]');
    expect(subMenu).not.toBeNull();
    expect(within(subMenu as HTMLElement).getByRole('link', {name: 'Уход'})).toHaveAttribute(
      'href',
      '/ru/admin/care',
    );
    expect(within(subMenu as HTMLElement).getByRole('link', {name: 'Тексты'})).toHaveAttribute(
      'href',
      '/ru/admin/texts',
    );
    expect(within(subMenu as HTMLElement).getByRole('link', {name: 'Соцсети'})).toHaveAttribute(
      'href',
      '/ru/admin/socials',
    );
    expect(within(subMenu as HTMLElement).queryByRole('link', {name: 'Главная'})).toBeNull();
  });

  it('выделяет товары в меню, сохраняя раздельные входы в аналитику', () => {
    setViewport(DESKTOP);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    expect(menuLink('/ru/admin/products')).toHaveAttribute('data-active', 'true');
    expect(screen.queryByRole('link', {name: 'Админка сайта'})).toBeNull();
    expect(screen.queryByRole('link', {name: 'toAnalytics'})).toBeNull();
    expect(screen.getByRole('link', {name: 'Общий свод'})).not.toHaveAttribute('data-active', 'true');
    // «Посещения» с 30.09 — экран аналитики, а не главная админки (#236).
    expect(screen.getByRole('link', {name: 'Посещения'})).not.toHaveAttribute('data-active', 'true');
  });
});

describe('телефон владельца — кнопка навигации', () => {
  it('подписана: на телефоне это единственный переход между разделами', () => {
    setViewport(PHONE);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    expect(screen.getByRole('button', {name: 'toggleNav'})).toBeInTheDocument();
  });

  it('зона нажатия 44px, а не 28 из коробки shadcn', () => {
    setViewport(PHONE);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    const trigger = screen.getByRole('button', {name: 'toggleNav'});
    // size-11 = 2.75rem = 44px. У примитива по умолчанию h-7 w-7 (28px) —
    // ниже нашего порога, поэтому размер переопределён на месте вызова.
    expect(trigger.className).toMatch(/\bsize-11\b/);
    expect(trigger.className).not.toMatch(/\bh-7\b/);
  });

  it('использует Variant B depth surface (analytics-depth-btn-surface), rounded-xl и size-11', () => {
    setViewport(PHONE);
    render(
      <AdminLayout>
        <h1>содержимое раздела</h1>
      </AdminLayout>,
    );

    const trigger = screen.getByRole('button', {name: 'toggleNav'});
    expect(trigger).toHaveClass(
      'analytics-depth-btn',
      'analytics-depth-btn-surface',
      'rounded-xl',
      'size-11',
    );
  });
});
