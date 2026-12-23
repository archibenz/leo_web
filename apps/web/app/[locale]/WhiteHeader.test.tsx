import type {AnchorHTMLAttributes, ReactNode} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import WhiteChrome from './WhiteChrome';
import WhiteHeader from './WhiteHeader';
import WhiteHeaderActions from './WhiteHeaderActions';
import {SITE_NOTICE_BANNER_ENABLED} from './siteNotice';
import {INK} from './wv-palette';
import ru from '../../messages/ru.json';

let path = '/ru';
let query = new URLSearchParams();
let reduced = true;

vi.mock('next/navigation', () => ({
  usePathname: () => path,
  useSearchParams: () => query,
}));

vi.mock('next/image', () => ({
  default: ({
    alt,
    src,
    className,
    width,
    height,
  }: {
    alt: string;
    src: string;
    className?: string;
    width?: number;
    height?: number;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element -- lightweight image mock for unit tests.
    <img src={src} alt={alt} className={className} width={width} height={height} />
  ),
}));

vi.mock('@/components/loading/LoadingLink', () => ({
  default: ({children, href, ...props}: AnchorHTMLAttributes<HTMLAnchorElement> & {href: string; children?: ReactNode}) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('../../components/editor/editCookie', () => ({
  readEditCookie: () => false,
}));

vi.mock('./AsciiChristmasTree', () => ({
  default: () => <div data-testid="tree" />,
}));

vi.mock('./WhiteMobileMenu', () => ({
  default: () => <button type="button" aria-label="Открыть меню" />,
}));

vi.mock('./WhiteFooter', () => ({
  default: () => <footer data-testid="white-footer" />,
}));

vi.mock('../../hooks/useWhiteBag', () => ({
  useWhiteBag: () => ({count: 0}),
}));

vi.mock('../../hooks/useWhiteFavourites', () => ({
  useWhiteFavourites: () => ({count: 0}),
}));

const mockSearchState = {
  open: false,
  drawerMounted: false,
  openSearch: vi.fn(),
  closeSearch: vi.fn(),
  toggleSearch: vi.fn(),
  seedSearchProducts: vi.fn(),
  isProviderMounted: false,
};

vi.mock('./WhiteSearchContext', () => ({
  WhiteSearchProvider: ({children}: {children: ReactNode}) => <>{children}</>,
  useWhiteSearch: () => mockSearchState,
}));

const store = new Map<string, string>();
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value);
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
  clear: () => store.clear(),
};

beforeEach(() => {
  path = '/ru';
  query = new URLSearchParams();
  reduced = true;
  mockSearchState.open = false;
  mockSearchState.drawerMounted = false;
  mockSearchState.isProviderMounted = false;
  mockSearchState.openSearch.mockClear();
  mockSearchState.closeSearch.mockClear();
  mockSearchState.toggleSearch.mockClear();
  mockSearchState.seedSearchProducts.mockClear();
  store.clear();
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return reduced;
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'scrollY', {value: 0, configurable: true});
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const messages = {
  white: {
    header: ru.white.header,
    giveaway: ru.white.giveaway,
  },
};

const renderHeader = (noticeBannerEnabled?: boolean) =>
  render(
    <NextIntlClientProvider locale="ru" messages={messages}>
      <WhiteHeader locale="ru" left={null} right={null} noticeBannerEnabled={noticeBannerEnabled} />
    </NextIntlClientProvider>,
  );

describe('WhiteHeader notice banner switch', () => {
  it('keeps the top notice banner disabled by default', () => {
    expect(SITE_NOTICE_BANNER_ENABLED).toBe(false);
  });

  it('hides the giveaway strip and dialog by default while rendering the storefront header', () => {
    const {container} = renderHeader();
    const header = container.querySelector('header[data-white-header]');
    expect(header).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'REINASLEO'})).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: /новогодний розыгрыш/i})).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem('wv-giveaway-holiday-2026-seen')).toBeNull();
  });

  it('mounts GiveawayBanner and pins the header while the modal is open when enabled', async () => {
    const {container} = renderHeader(true);
    const header = container.querySelector('header[data-white-header]') as HTMLElement;
    const dialog = await screen.findByRole('dialog');

    expect(header.style.position).toBe('fixed');
    expect(header.nextElementSibling).toHaveAttribute('aria-hidden', 'true');

    fireEvent.keyDown(dialog, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(screen.getByRole('button', {name: /новогодний розыгрыш/i})).toBeInTheDocument();
    expect(header.style.position).toBe('');
    expect(header.nextElementSibling).toBeNull();
  });

  it('reveals a hidden header when pathname changes and resets scroll baseline', async () => {
    const {container, rerender} = renderHeader(false);
    const header = container.querySelector('header[data-white-header]') as HTMLElement;
    expect(header).toHaveAttribute('data-header-hidden', 'false');

    Object.defineProperty(window, 'scrollY', {value: 220, configurable: true});
    fireEvent.scroll(window);
    await waitFor(() => expect(header).toHaveAttribute('data-header-hidden', 'true'));
    expect(header.style.transform).toBe('translateY(-100%)');

    path = '/ru/shop';
    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeader locale="ru" left={null} right={null} noticeBannerEnabled={false} />
      </NextIntlClientProvider>,
    );

    await waitFor(() => expect(header).toHaveAttribute('data-header-hidden', 'false'));
    expect(header.style.transform).toBe('translateY(0)');
  });

  it('stays visible, elevates z-index, and uses opaque background while search is open or closing', async () => {
    const {container, rerender} = renderHeader(false);
    const header = container.querySelector('header[data-white-header]') as HTMLElement;
    expect(header.className).toContain('z-50');
    expect(header.className).not.toContain('z-[1110]');
    expect(header.style.position).toBe('');
    expect(header.nextElementSibling).toBeNull();

    Object.defineProperty(window, 'scrollY', {value: 220, configurable: true});
    fireEvent.scroll(window);
    await waitFor(() => expect(header).toHaveAttribute('data-header-hidden', 'true'));

    mockSearchState.open = true;
    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeader locale="ru" left={null} right={null} noticeBannerEnabled={false} />
      </NextIntlClientProvider>,
    );

    await waitFor(() => expect(header).toHaveAttribute('data-header-hidden', 'false'));
    expect(header.className).toContain('z-[1110]');
    expect(header.style.background).toBe('var(--wv-bg, #ffffff)');
    expect(header.style.transform).toBe('translateY(0)');
    expect(header.style.position).toBe('fixed');
    expect(header.nextElementSibling).toHaveAttribute('aria-hidden', 'true');

    // Remains pinned and elevated during drawer exit animation (open=false, drawerMounted=true).
    mockSearchState.open = false;
    mockSearchState.drawerMounted = true;
    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeader locale="ru" left={null} right={null} noticeBannerEnabled={false} />
      </NextIntlClientProvider>,
    );

    Object.defineProperty(window, 'scrollY', {value: 420, configurable: true});
    fireEvent.scroll(window);
    expect(header).toHaveAttribute('data-header-hidden', 'false');
    expect(header.className).toContain('z-[1110]');
    expect(header.style.background).toBe('var(--wv-bg, #ffffff)');
    expect(header.style.position).toBe('fixed');
    expect(header.nextElementSibling).toHaveAttribute('aria-hidden', 'true');

    // Returns to normal stacking and translucent background once unmounted.
    mockSearchState.drawerMounted = false;
    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeader locale="ru" left={null} right={null} noticeBannerEnabled={false} />
      </NextIntlClientProvider>,
    );

    expect(header.className).toContain('z-50');
    expect(header.className).not.toContain('z-[1110]');
    expect(header.style.background).toBe('var(--wv-header-bg, rgba(255,255,255,0.78))');
    expect(header.style.position).toBe('');
    expect(header.nextElementSibling).toBeNull();
  });
});

describe('WhiteHeaderActions active indicator', () => {
  it('renders aria-current="page" and .wv-nav-active-bar for the active action', () => {
    const {container, rerender} = render(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeaderActions locale="ru" favCount={2} count={3} current="bag" />
      </NextIntlClientProvider>,
    );

    const activeBag = container.querySelector('[aria-current="page"]');
    expect(activeBag).not.toBeNull();
    expect(activeBag?.querySelector('.wv-nav-active-bar')).toHaveAttribute('aria-hidden', 'true');
    const favLink = container.querySelector('a[href="/ru/favourites"]');
    expect(favLink).not.toBeNull();
    expect(favLink?.className).toContain('transition-[color,transform]');
    expect(favLink?.className).toContain('duration-300');
    expect(favLink?.querySelector('.wv-nav-active-bar')).toBeNull();

    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeaderActions locale="ru" favCount={2} count={3} current="favourites" />
      </NextIntlClientProvider>,
    );

    const activeFav = container.querySelector('[aria-current="page"]');
    expect(activeFav).not.toBeNull();
    expect(activeFav?.querySelector('.wv-nav-active-bar')).toHaveAttribute('aria-hidden', 'true');
    const bagLink = container.querySelector('a[href="/ru/bag"]');
    expect(bagLink).not.toBeNull();
    expect(bagLink?.querySelector('.wv-nav-active-bar')).toBeNull();
  });

  it('renders mobileLeft slot inside a md:hidden wrapper after the menu button', () => {
    render(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeader
          locale="ru"
          left={null}
          mobileLeft={<button type="button" aria-label="Мобильный поиск" />}
          right={null}
          noticeBannerEnabled={false}
        />
      </NextIntlClientProvider>,
    );

    const menuButton = screen.getByRole('button', {name: 'Открыть меню'});
    const mobileSearch = screen.getByRole('button', {name: 'Мобильный поиск'});
    const wrapper = mobileSearch.parentElement as HTMLElement;
    expect(wrapper.className).toContain('md:hidden');
    expect(menuButton.nextElementSibling).toBe(wrapper);
  });

  it('renders search trigger button with dialog attributes, active bar, and calls onSearchClick', () => {
    const onSearchClick = vi.fn();
    const {rerender} = render(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeaderActions
          locale="ru"
          favCount={0}
          count={0}
          search
          searchOpen={true}
          onSearchClick={onSearchClick}
        />
      </NextIntlClientProvider>,
    );

    const searchButton = screen.getByRole('button', {name: ru.white.header.searchCollection});
    expect(searchButton).toHaveAttribute('aria-haspopup', 'dialog');
    expect(searchButton).toHaveAttribute('aria-expanded', 'true');
    expect(searchButton.className).toContain('wv-header-icon-btn');
    expect(searchButton.className).toContain('md:flex');
    expect(searchButton.querySelector('.wv-nav-active-bar')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(searchButton);
    expect(onSearchClick).toHaveBeenCalledTimes(1);

    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeaderActions
          locale="ru"
          favCount={0}
          count={0}
          search
          searchOpen={false}
          onSearchClick={onSearchClick}
        />
      </NextIntlClientProvider>,
    );

    expect(searchButton).toHaveAttribute('aria-expanded', 'false');
    expect(searchButton.querySelector('.wv-nav-active-bar')).toBeNull();
  });

  it('toggles WhiteSearchContext with keyboard detection when no onSearchClick override is provided', () => {
    mockSearchState.isProviderMounted = true;
    render(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteHeaderActions locale="ru" favCount={0} count={0} search />
      </NextIntlClientProvider>,
    );

    const searchButton = screen.getByRole('button', {name: ru.white.header.searchCollection});
    fireEvent.click(searchButton, {detail: 1});
    expect(mockSearchState.toggleSearch).toHaveBeenCalledWith({byKeyboard: false});
    fireEvent.click(searchButton, {detail: 0});
    expect(mockSearchState.toggleSearch).toHaveBeenLastCalledWith({byKeyboard: true});
  });

  it('styles WhiteChrome mobile search trigger via class so focus-visible overrides resting muted color', () => {
    const {rerender} = render(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteChrome locale="ru" socials={[]}>
          <main />
        </WhiteChrome>
      </NextIntlClientProvider>,
    );

    const getMobileSearchButton = () =>
      screen
        .getAllByRole('button', {name: ru.white.header.searchCollection})
        .find((button) => button.parentElement?.className.includes('md:hidden'));

    const closedButton = getMobileSearchButton() as HTMLButtonElement;
    expect(closedButton).toBeDefined();
    expect(closedButton.className).toContain('wv-tap-sm');
    expect(closedButton.className).toContain('wv-header-icon-btn');
    expect(closedButton.className).toContain('text-[var(--wv-muted)]');
    expect(closedButton.style.color).toBe('');
    expect(closedButton).toHaveAttribute('aria-expanded', 'false');

    mockSearchState.open = true;
    rerender(
      <NextIntlClientProvider locale="ru" messages={messages}>
        <WhiteChrome locale="ru" socials={[]}>
          <main />
        </WhiteChrome>
      </NextIntlClientProvider>,
    );

    const openButton = getMobileSearchButton() as HTMLButtonElement;
    expect(openButton.style.color).toBe(INK);
    expect(openButton).toHaveAttribute('aria-expanded', 'true');
  });
});
