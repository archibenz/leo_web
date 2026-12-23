import type {AnchorHTMLAttributes, ReactNode, Ref} from 'react';
import {useEffect} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import {
  QUICK_SEARCH_SUGGESTIONS,
  type WhiteSearchItem,
} from '../../lib/catalogue/search';
import type {WhiteProduct} from '../../lib/catalogue/types';
import {
  WhiteSearchProvider,
  __resetSearchIndexCacheForTests,
  useWhiteSearch,
} from './WhiteSearchContext';
import WhiteHeaderActions from './WhiteHeaderActions';
import ru from '../../messages/ru.json';

let mockPathname = '/ru';
const mockPush = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({push: mockPush}),
}));

vi.mock('next/image', () => ({
  default: ({
    alt,
    src,
    className,
  }: {
    alt: string;
    src: string;
    className?: string;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element -- lightweight image mock for unit tests.
    <img src={src} alt={alt} className={className} />
  ),
}));

vi.mock('@/components/loading/LoadingLink', () => ({
  default: ({
    children,
    href,
    ref,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    children?: ReactNode;
    ref?: Ref<HTMLAnchorElement>;
  }) => (
    <a ref={ref} href={href} {...props}>
      {children}
    </a>
  ),
}));

const FIXTURE_ITEMS: WhiteSearchItem[] = [
  {
    key: 1,
    slug: 'plate-bordovoe',
    cat: 'dresses',
    en: 'Burgundy Dress',
    ru: 'Платье бордовое',
    price: 12900,
    image: '/images/dress.jpg',
    colors: [
      {en: 'Black', ru: 'Чёрный', hex: '#1c1714'},
      {en: 'Burgundy', ru: 'Бордовый', hex: '#6d1b24', price: 11900},
    ],
    searchText: 'вечернее платье гипюр',
  },
  {
    key: 2,
    slug: 'svitshot-chernyj',
    cat: 'knitwear',
    en: 'Black Sweatshirt',
    ru: 'Свитшот чёрный',
    price: 6900,
    image: '/images/sweatshirt.jpg',
    colors: [{en: 'Black', ru: 'Чёрный', hex: '#1c1714'}],
    searchText: 'хлопок трикотаж',
  },
  {
    key: 3,
    slug: 'palto-sherst',
    cat: 'outerwear',
    en: 'Wool Coat',
    ru: 'Пальто шерстяное',
    price: 24900,
    image: '/images/coat.jpg',
    colors: [{en: 'Camel', ru: 'Бежевый', hex: '#c8a986'}],
    searchText: 'шерсть верхняя одежда',
  },
  {
    key: 4,
    slug: 'yubka-karandash',
    cat: 'skirts',
    en: 'Pencil Skirt',
    ru: 'Юбка карандаш',
    price: 8900,
    image: '/images/skirt.jpg',
    colors: [{en: 'Black', ru: 'Чёрный', hex: '#1c1714'}],
    searchText: 'кружево',
  },
  {
    key: 5,
    slug: 'zhilet-baska',
    cat: 'tailoring',
    en: 'Peplum Waistcoat',
    ru: 'Жилет с баской',
    price: 14500,
    image: '/images/vest.jpg',
    colors: [{en: 'Ivory', ru: 'Айвори', hex: '#f4efe6'}],
    searchText: 'костюмный',
  },
];

const FIXTURE_PRODUCTS: WhiteProduct[] = [
  {
    id: 'm-1',
    key: 101,
    slug: 'plate-shifon',
    en: 'Chiffon Dress',
    ru: 'Платье шифоновое',
    cat: 'dresses',
    price: 15900,
    descEn: '',
    descRu: '',
    compositionEn: '',
    compositionRu: '',
    careEn: '',
    careRu: '',
    image: '/images/chiffon.jpg',
    colors: [{id: 'c-1', key: 'black', hex: '#111111', en: 'Black', ru: 'Чёрный'}],
  },
];

const messages = {
  white: {
    search: ru.white.search,
    shop: ru.white.shop,
    header: ru.white.header,
    card: ru.white.card,
  },
};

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

function renderWithProvider(ui?: ReactNode) {
  return render(
    <NextIntlClientProvider locale="ru" messages={messages}>
      <WhiteSearchProvider locale="ru">
        {ui ?? <WhiteHeaderActions locale="ru" favCount={0} count={0} search />}
      </WhiteSearchProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mockPathname = '/ru';
  mockPush.mockClear();
  store.clear();
  __resetSearchIndexCacheForTests();
  delete document.documentElement.dataset.drawerOpen;
  delete document.documentElement.dataset.searchOpen;
  vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.drawerOpen;
  delete document.documentElement.dataset.searchOpen;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('WhiteSearchDrawer', () => {
  it('lazily fetches /search-index on first open and caches across reopens', async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProvider();
    expect(fetchMock).not.toHaveBeenCalled();

    const trigger = screen.getByRole('button', {name: ru.white.header.searchCollection});
    fireEvent.click(trigger);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/search-index');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    resolveFetch(
      new Response(JSON.stringify({items: FIXTURE_ITEMS}), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      }),
    );

    expect(await screen.findByText('Платье бордовое')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: ru.white.search.close}));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(trigger);
    expect(await screen.findByText('Платье бордовое')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('toggles on Cmd/Ctrl+K and respects editable and drawer guards for "/"', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200}),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProvider(<input aria-label="Внешнее поле" />);
    const outsideInput = screen.getByLabelText('Внешнее поле');

    outsideInput.focus();
    fireEvent.keyDown(outsideInput, {key: '/'});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    outsideInput.blur();
    document.documentElement.dataset.drawerOpen = '1';
    fireEvent.keyDown(document, {key: '/'});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    delete document.documentElement.dataset.drawerOpen;
    fireEvent.keyDown(document, {key: '/'});
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, {key: 'k', metaKey: true});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.keyDown(document, {key: 'K', ctrlKey: true});
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('shows error state and retries fetching /search-index', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('fail', {status: 500}))
      .mockResolvedValueOnce(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200}));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProvider();
    fireEvent.click(screen.getByRole('button', {name: ru.white.header.searchCollection}));

    expect(await screen.findByRole('alert')).toHaveTextContent(ru.white.search.loadError);
    fireEvent.click(screen.getByRole('button', {name: ru.white.search.retry}));

    expect(await screen.findByText('Платье бордовое')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renders empty state with recent CRUD, popular tags and 4 featured cards', async () => {
    localStorage.setItem('wv-recent-searches', JSON.stringify(['Платье', 'Свитшот']));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    renderWithProvider();
    fireEvent.click(screen.getByRole('button', {name: ru.white.header.searchCollection}));

    expect(await screen.findByText('Платье бордовое')).toBeInTheDocument();
    expect(screen.getByText('Юбка карандаш')).toBeInTheDocument();
    expect(screen.queryByText('Жилет с баской')).not.toBeInTheDocument();

    const removeBtn = screen.getByRole('button', {
      name: ru.white.search.removeRecent.replace('{query}', 'Платье'),
    });
    expect(removeBtn).toHaveClass('wv-tap-sm', 'wv-search-dismiss');
    const removeIconWrap = removeBtn.querySelector('.wv-search-dismiss-icon');
    expect(removeIconWrap).not.toBeNull();
    expect(removeIconWrap).not.toHaveTextContent('×');
    const removeIconSvg = removeIconWrap?.querySelector('svg');
    expect(removeIconSvg).not.toBeNull();
    expect(removeIconSvg).toHaveAttribute('viewBox', '0 0 16 16');
    expect(removeIconSvg?.querySelectorAll('path')).toHaveLength(2);
    fireEvent.click(removeBtn);
    expect(JSON.parse(localStorage.getItem('wv-recent-searches') ?? '[]')).toEqual(['Свитшот']);

    fireEvent.click(screen.getByRole('button', {name: ru.white.search.clearRecent}));
    expect(localStorage.getItem('wv-recent-searches')).toBeNull();

    const popularTag = QUICK_SEARCH_SUGGESTIONS.ru[0]!;
    fireEvent.click(screen.getByRole('button', {name: popularTag}));
    expect(screen.getByRole('searchbox')).toHaveValue(popularTag);
    expect(JSON.parse(localStorage.getItem('wv-recent-searches') ?? '[]')).toEqual([popularTag]);
  });

  it('highlights matches, supports ArrowDown+Enter navigation, and returns focus on Escape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    renderWithProvider();
    const trigger = screen.getByRole('button', {name: ru.white.header.searchCollection});
    trigger.focus();
    fireEvent.click(trigger);

    const input = await screen.findByRole('searchbox');
    await screen.findByText('Платье бордовое');

    fireEvent.change(input, {target: {value: 'бордов'}});

    const marks = document.querySelectorAll('mark.wv-search-mark');
    expect(marks.length).toBeGreaterThan(0);
    expect(marks[0]).toHaveTextContent(/бордов/i);

    // Matched burgundy color swatch carries an inked ring boxShadow.
    const matchedSwatch = document.querySelector('span[style*="rgb(109, 27, 36)"], span[style*="#6d1b24"]') as HTMLElement | null;
    expect(matchedSwatch).not.toBeNull();
    expect(matchedSwatch?.style.boxShadow).toContain('1.5px');

    fireEvent.keyDown(input, {key: 'ArrowDown'});
    const firstCard = document.querySelector('a[href="/ru/product/plate-bordovoe"]') as HTMLAnchorElement;
    expect(firstCard).toHaveAttribute('data-active', 'true');
    expect(firstCard.style.outline).toContain('1px solid');

    // ArrowLeft/ArrowRight must NOT be intercepted so text caret navigation works.
    const leftEvent = new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true, cancelable: true});
    input.dispatchEvent(leftEvent);
    expect(leftEvent.defaultPrevented).toBe(false);
    const rightEvent = new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true});
    input.dispatchEvent(rightEvent);
    expect(rightEvent.defaultPrevented).toBe(false);

    fireEvent.submit(input.closest('form')!);
    expect(mockPush).toHaveBeenCalledWith('/ru/product/plate-bordovoe');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Reopen via keyboard (⌘K) and verify Escape stops propagation and restores focus to the trigger button.
    trigger.focus();
    fireEvent.keyDown(document, {key: 'k', metaKey: true});
    await screen.findByRole('searchbox');
    const windowKeySpy = vi.fn();
    window.addEventListener('keydown', windowKeySpy);
    try {
      fireEvent.keyDown(document, {key: 'Escape'});
      expect(windowKeySpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeySpy);
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);
  });

  it('guards Cmd/Ctrl+K against other open modals while still allowing closing itself', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    renderWithProvider();

    document.documentElement.dataset.drawerOpen = '1';
    const drawerEvent = new KeyboardEvent('keydown', {key: 'k', metaKey: true, bubbles: true, cancelable: true});
    document.dispatchEvent(drawerEvent);
    expect(drawerEvent.defaultPrevented).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    delete document.documentElement.dataset.drawerOpen;

    const otherModal = document.createElement('div');
    otherModal.setAttribute('role', 'dialog');
    otherModal.setAttribute('aria-modal', 'true');
    document.body.appendChild(otherModal);
    try {
      const modalEvent = new KeyboardEvent('keydown', {key: 'k', ctrlKey: true, bubbles: true, cancelable: true});
      document.dispatchEvent(modalEvent);
      expect(modalEvent.defaultPrevented).toBe(false);
      expect(screen.queryByRole('dialog')).toHaveAttribute('aria-modal', 'true');
      expect(document.querySelector('[data-search-dialog="1"]')).toBeNull();
    } finally {
      otherModal.remove();
    }

    fireEvent.keyDown(document, {key: 'k', metaKey: true});
    expect(await screen.findByRole('dialog')).toHaveAttribute('data-search-dialog', '1');

    // Even if another modal marker appears, Cmd/Ctrl+K still toggles Search closed.
    document.documentElement.dataset.drawerOpen = '1';
    fireEvent.keyDown(document, {key: 'k', metaKey: true});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('returns focus on keyboard close button activation and omits transparent outline on inactive cards', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    renderWithProvider();
    const trigger = screen.getByRole('button', {name: ru.white.header.searchCollection});
    trigger.focus();
    fireEvent.click(trigger);

    await screen.findByText('Платье бордовое');
    const card = document.querySelector('a[href="/ru/product/plate-bordovoe"]') as HTMLAnchorElement;
    expect(card).toHaveAttribute('data-active', 'false');
    expect(card.style.outline).toBe('');
    expect(card.style.outlineOffset).toBe('');

    // Keyboard activation of Close (detail: 0) restores focus to opener.
    fireEvent.click(screen.getByRole('button', {name: ru.white.search.close}), {detail: 0});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);

    // Pointer activation (detail: 1) does not steal focus back to opener.
    trigger.focus();
    fireEvent.click(trigger);
    const closeBtn = await screen.findByRole('button', {name: ru.white.search.close});
    closeBtn.focus();
    fireEvent.click(closeBtn, {detail: 1});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).not.toBe(trigger);
  });

  it('protects an already-loaded full /search-index from being overwritten by seedSearchProducts', async () => {
    const fullItems: WhiteSearchItem[] = [
      {
        ...FIXTURE_ITEMS[0]!,
        colors: [
          {en: 'Black', ru: 'Чёрный', hex: '#1c1714', nm: 111111},
          {en: 'Burgundy', ru: 'Бордовый', hex: '#6d1b24', nm: 222222},
        ],
      },
    ];
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({items: fullItems}), {status: 200}),
    );
    vi.stubGlobal('fetch', fetchMock);

    function Harness() {
      const {openSearch, seedSearchProducts} = useWhiteSearch();
      return (
        <>
          <button type="button" onClick={() => openSearch()}>
            Открыть
          </button>
          <button
            type="button"
            onClick={() => seedSearchProducts(FIXTURE_PRODUCTS)}
          >
            Засеять
          </button>
        </>
      );
    }

    renderWithProvider(<Harness />);
    fireEvent.click(screen.getByRole('button', {name: 'Открыть'}));
    expect(await screen.findByText('Платье бордовое')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', {name: 'Засеять'}));
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, {target: {value: '222222'}});
    expect(document.querySelector('a[href="/ru/product/plate-bordovoe"]')).not.toBeNull();
    expect(screen.queryByText('Платье шифоновое')).not.toBeInTheDocument();
  });

  it('shows layout correction banner and calm empty fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    renderWithProvider();
    fireEvent.click(screen.getByRole('button', {name: ru.white.header.searchCollection}));

    const input = await screen.findByRole('searchbox');
    await screen.findByText('Платье бордовое');

    fireEvent.change(input, {target: {value: 'gkfnmt'}});
    expect(
      screen.getByText(ru.white.search.correctedFrom.replace('{query}', 'платье')),
    ).toBeInTheDocument();
    expect(document.querySelector('mark.wv-search-mark')).toHaveTextContent(/платье/i);

    fireEvent.change(input, {target: {value: 'zzzznonexistent'}});
    expect(
      screen.getByText(ru.white.search.emptyTitle.replace('{query}', 'zzzznonexistent')),
    ).toBeInTheDocument();
    expect(screen.getByText(ru.white.search.mayLike)).toBeInTheDocument();
  });

  it('uses seeded products without fetching /search-index', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    function Seeder() {
      const {seedSearchProducts, openSearch} = useWhiteSearch();
      useEffect(() => {
        seedSearchProducts(FIXTURE_PRODUCTS, {101: 'нежный шифон кружево'});
      }, [seedSearchProducts]);
      return (
        <button type="button" onClick={() => openSearch()}>
          Открыть
        </button>
      );
    }

    renderWithProvider(<Seeder />);
    fireEvent.click(screen.getByRole('button', {name: 'Открыть'}));

    const input = await screen.findByRole('searchbox');
    expect(screen.getByText('Платье шифоновое')).toBeInTheDocument();
    fireEvent.change(input, {target: {value: 'шифон кружево'}});
    const resultCard = document.querySelector('a[href="/ru/product/plate-shifon"]');
    expect(resultCard).not.toBeNull();
    expect(document.querySelector('mark.wv-search-mark')).toHaveTextContent(/шифон/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('positions scrim and clip container below header[data-white-header] and slides panel at z-[1101]', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    const header = document.createElement('header');
    header.setAttribute('data-white-header', '');
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1280,
      bottom: 56,
      width: 1280,
      height: 56,
      toJSON: () => ({}),
    });
    document.body.appendChild(header);

    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    try {
      renderWithProvider();
      fireEvent.click(screen.getByRole('button', {name: ru.white.header.searchCollection}));

      const dialog = await screen.findByRole('dialog');
      const clipWrapper = dialog.parentElement as HTMLElement;
      const scrim = clipWrapper.previousElementSibling as HTMLElement;

      expect(scrim.style.top).toBe('0px');
      expect(scrim.className).toContain('z-[1100]');
      expect(clipWrapper.style.top).toBe('56px');
      expect(clipWrapper.className).toContain('z-[1101]');
      expect(clipWrapper.className).toContain('overflow-hidden');
      expect(dialog.className).toContain('wv-search-panel');
      expect(dialog.className).toContain('-translate-y-full');
      expect(dialog.className).not.toContain('motion-reduce:transform-none');
      expect(dialog.className).toContain('motion-reduce:transition-none');
      expect(dialog.style.getPropertyValue('--wv-search-header-h')).toBe('56px');
      expect(dialog.style.maxHeight).toBe(
        'min(calc(100dvh - var(--wv-search-header-h, 0px) - 48px), 760px)',
      );

      // Flush both rAFs used by useMountTransition to flip `entered` to true.
      const flushRafs = async () => {
        await act(async () => {
          const pending = rafCallbacks.splice(0);
          pending.forEach((cb) => cb(performance.now()));
          await Promise.resolve();
        });
      };
      await flushRafs();
      await flushRafs();

      await waitFor(() => expect(dialog.className).toContain('translate-y-0'));
    } finally {
      header.remove();
    }
  });

  it('toggles search open and closed when toggleSearch is called repeatedly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    function ToggleHarness() {
      const {open, drawerMounted, toggleSearch} = useWhiteSearch();
      return (
        <button
          type="button"
          data-open={String(open)}
          data-mounted={String(drawerMounted)}
          onClick={(e) => toggleSearch({byKeyboard: e.detail === 0})}
        >
          Переключить поиск
        </button>
      );
    }

    renderWithProvider(<ToggleHarness />);
    const btn = screen.getByRole('button', {name: 'Переключить поиск'});
    expect(btn).toHaveAttribute('data-open', 'false');
    expect(btn).toHaveAttribute('data-mounted', 'false');

    fireEvent.click(btn, {detail: 1});
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await screen.findByText('Платье бордовое');
    expect(btn).toHaveAttribute('data-open', 'true');
    expect(btn).toHaveAttribute('data-mounted', 'true');

    fireEvent.click(btn, {detail: 1});
    expect(btn).toHaveAttribute('data-open', 'false');
    // Still mounted in the DOM while the 460ms exit transition runs.
    expect(btn).toHaveAttribute('data-mounted', 'true');
    expect(document.querySelector('[data-search-dialog="1"]')).not.toBeNull();
    await waitFor(() => expect(btn).toHaveAttribute('data-mounted', 'false'));
    expect(document.querySelector('[data-search-dialog="1"]')).toBeNull();

    fireEvent.click(btn, {detail: 0});
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(btn).toHaveAttribute('data-open', 'true');
    expect(btn).toHaveAttribute('data-mounted', 'true');
  });

  it('only restores focus on Escape for keyboard-opened drawers, and always for keyboard Close button', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    function FocusHarness() {
      const {openSearch} = useWhiteSearch();
      return (
        <button
          type="button"
          onClick={(e) => openSearch(undefined, {byKeyboard: e.detail === 0})}
        >
          Открыть поиск
        </button>
      );
    }

    renderWithProvider(<FocusHarness />);
    const trigger = screen.getByRole('button', {name: 'Открыть поиск'});

    // 1. Pointer open (detail: 1) + Escape -> closes WITHOUT returning focus to opener.
    trigger.focus();
    fireEvent.click(trigger, {detail: 1});
    await screen.findByRole('searchbox');
    fireEvent.keyDown(document, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).not.toBe(trigger);

    // 2. Keyboard open (detail: 0) + Escape -> DOES return focus to opener.
    trigger.focus();
    fireEvent.click(trigger, {detail: 0});
    await screen.findByRole('searchbox');
    fireEvent.keyDown(document, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);

    // 3. Keyboard open (⌘K) + Escape -> DOES return focus to opener.
    trigger.focus();
    fireEvent.keyDown(document, {key: 'k', metaKey: true});
    await screen.findByRole('searchbox');
    fireEvent.keyDown(document, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);

    // 4. Pointer open (detail: 1) + keyboard Close × (detail: 0) -> DOES return focus to opener.
    trigger.focus();
    fireEvent.click(trigger, {detail: 1});
    const closeBtn = await screen.findByRole('button', {name: ru.white.search.close});
    fireEvent.click(closeBtn, {detail: 0});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);
  });

  it('omits shortcut hint, uses a single dynamic × button, and applies editorial silk classes', async () => {
    localStorage.setItem('wv-recent-searches', JSON.stringify(['Бархат']));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({items: FIXTURE_ITEMS}), {status: 200})),
    );

    function StateHarness() {
      const {open, openSearch} = useWhiteSearch();
      return (
        <button type="button" data-open={String(open)} onClick={() => openSearch()}>
          Открыть
        </button>
      );
    }

    renderWithProvider(<StateHarness />);
    const trigger = screen.getByRole('button', {name: 'Открыть'});
    fireEvent.click(trigger);

    const dialog = await screen.findByRole('dialog');
    await screen.findByText('Платье бордовое');

    // No ⌘K / shortcutHint UI text anywhere in the drawer.
    expect(dialog).not.toHaveTextContent(ru.white.search.shortcutHint);
    expect(dialog).not.toHaveTextContent('⌘K');

    // Panel, compact search form, field row, and typography.
    expect(dialog).toHaveClass('wv-search-panel');
    const form = dialog.querySelector('form[role="search"]') as HTMLFormElement;
    expect(form.className).toContain('max-w-[540px]');
    const fieldRow = form.querySelector('.wv-search-field') as HTMLElement;
    expect(fieldRow).not.toBeNull();
    const input = screen.getByRole('searchbox');
    expect(input.className).toContain('text-[16px]');
    expect(input.className).toContain('sm:text-[17px]');

    // Deduplicated popular chips, recent query button, category links, staggered featured cards.
    const chips = Array.from(dialog.querySelectorAll('.wv-search-chip'));
    expect(chips.map((el) => el.textContent)).toEqual([
      'Свитшот',
      'Бархат',
      'Гипюр',
      'Бомбер',
      'Чёрный',
      'Бордовый',
    ]);
    expect(dialog.querySelector('.wv-search-recent')).toHaveTextContent('Бархат');
    expect(dialog.querySelectorAll('.wv-link .wv-link-ink').length).toBeGreaterThan(0);

    const featuredCards = Array.from(dialog.querySelectorAll('a.wv-search-card')) as HTMLAnchorElement[];
    expect(featuredCards).toHaveLength(4);
    expect(featuredCards.map((card) => card.style.getPropertyValue('--wv-search-card-i'))).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
    expect(featuredCards[0]?.querySelector('.wv-zoom')).not.toBeNull();

    // Exactly ONE × button inside the search form bar.
    const formButtons = form.querySelectorAll('button');
    expect(formButtons).toHaveLength(1);
    const dismissBtn = formButtons[0]!;
    expect(dismissBtn).toHaveClass('wv-tap-sm', 'wv-search-dismiss');
    const dismissIconWrap = dismissBtn.querySelector('.wv-search-dismiss-icon');
    expect(dismissIconWrap).not.toBeNull();
    expect(dismissIconWrap).not.toHaveTextContent('×');
    const dismissIconSvg = dismissIconWrap?.querySelector('svg');
    expect(dismissIconSvg).not.toBeNull();
    expect(dismissIconSvg).toHaveAttribute('viewBox', '0 0 16 16');
    expect(dismissIconSvg?.querySelectorAll('path')).toHaveLength(2);
    expect(dismissBtn).toHaveAttribute('data-action', 'close');
    expect(dismissBtn).toHaveAttribute('aria-label', ru.white.search.close);

    // Non-empty query switches the same button to Clear, renders arrow-link & CTA, and does NOT close on click.
    fireEvent.change(input, {target: {value: 'бордов'}});
    expect(form.querySelectorAll('button')).toHaveLength(1);
    expect(dismissBtn).toHaveAttribute('data-action', 'clear');
    expect(dismissBtn).toHaveAttribute('aria-label', ru.white.search.clear);

    const showAllLink = dialog.querySelector('a.wv-arrow-link') as HTMLAnchorElement;
    expect(showAllLink).not.toBeNull();
    expect(showAllLink.querySelector('svg.wv-arrow')).not.toBeNull();
    expect(dialog.querySelector('a.wv-btn')).not.toBeNull();

    fireEvent.click(dismissBtn);
    expect(trigger).toHaveAttribute('data-open', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(document.activeElement).toBe(input);
    expect(dismissBtn).toHaveAttribute('data-action', 'close');
    expect(dismissBtn).toHaveAttribute('aria-label', ru.white.search.close);

    // Clicking the single button again while empty closes the drawer.
    fireEvent.click(dismissBtn);
    expect(trigger).toHaveAttribute('data-open', 'false');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
