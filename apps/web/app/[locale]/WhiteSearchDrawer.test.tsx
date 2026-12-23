import type {AnchorHTMLAttributes, ReactNode, Ref} from 'react';
import {useEffect} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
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

    // Reopen and verify Escape stops propagation and restores focus to the trigger button.
    trigger.focus();
    fireEvent.click(trigger);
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
});
