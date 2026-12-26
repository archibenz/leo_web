import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import en from '../../../../messages/en.json';
import type {WhiteProduct} from '../../../../lib/catalogue/types';
import WhiteShopShowcase from './WhiteShopShowcase';

const searchCtx = vi.hoisted(() => ({
  openSearch: vi.fn(),
  closeSearch: vi.fn(),
  seedSearchProducts: vi.fn(),
}));

let mockSearchParams: URLSearchParams | null = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockSearchParams,
}));

vi.mock('../../WhiteSearchContext', () => ({
  useWhiteSearch: () => ({
    open: false,
    openSearch: searchCtx.openSearch,
    closeSearch: searchCtx.closeSearch,
    seedSearchProducts: searchCtx.seedSearchProducts,
    isProviderMounted: true,
  }),
}));

const cardPropsSpy = vi.hoisted(() => vi.fn());

vi.mock('../../WhiteProductCard', () => ({
  default: (props: {product: WhiteProduct; priority?: boolean; eager?: boolean; rise?: boolean}) => {
    cardPropsSpy(props);
    return <p data-testid="product-card">{props.product.en}</p>;
  },
}));

const fixtures: WhiteProduct[] = [
  {
    id: 'a',
    key: 1,
    slug: 'silk-midi-dress',
    en: 'Silk midi dress',
    ru: 'Шёлковое платье миди',
    cat: 'dresses',
    price: 9000,
    nm: 1,
    descEn: '',
    descRu: '',
    compositionEn: '',
    compositionRu: '',
    careEn: '',
    careRu: '',
    colors: [{id: 'a-black', key: 'black', hex: '#000', en: 'Black', ru: 'Чёрный'}],
    image: '/dress.jpg',
  },
  {
    id: 'b',
    key: 2,
    slug: 'wool-coat',
    en: 'Wool coat',
    ru: 'Шерстяное пальто',
    cat: 'outerwear',
    price: 15000,
    nm: 2,
    descEn: '',
    descRu: '',
    compositionEn: '',
    compositionRu: '',
    careEn: '',
    careRu: '',
    colors: [{id: 'b-camel', key: 'camel', hex: '#c19a6b', en: 'Camel', ru: 'Кэмел'}],
    image: '/coat.jpg',
  },
  {
    id: 'c',
    key: 3,
    slug: 'evening-skirt',
    en: 'Evening skirt',
    ru: 'Вечерняя юбка',
    cat: 'skirts',
    price: 12000,
    nm: 3,
    descEn: '',
    descRu: '',
    compositionEn: '',
    compositionRu: '',
    careEn: '',
    careRu: '',
    colors: [{id: 'c-emerald', key: 'emerald', hex: '#0f5c4d', en: 'Emerald', ru: 'Изумрудный'}],
    image: '/skirt.jpg',
  },
];

const searchMetaByKey: Record<number, string> = {
  1: 'шёлковое платье миди silk midi dress чёрный black шёлк',
  2: 'шерстяное пальто wool coat кэмел camel шерсть',
  3: 'вечерняя юбка evening skirt emerald изумрудный вискоза платье',
};

const renderShowcase = (props: Partial<Parameters<typeof WhiteShopShowcase>[0]> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={{common: en.common, white: {shop: en.white.shop}}}>
      <WhiteShopShowcase
        locale="en"
        products={fixtures}
        searchMetaByKey={searchMetaByKey}
        {...props}
      />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  searchCtx.openSearch.mockClear();
  searchCtx.closeSearch.mockClear();
  searchCtx.seedSearchProducts.mockClear();
  cardPropsSpy.mockClear();
  mockSearchParams = new URLSearchParams();
  window.history.replaceState(null, '', '/en/shop');
});

afterEach(cleanup);

it('removes the inline #wv-shop-search input and wires seeding plus desktop trigger', () => {
  renderShowcase({initialQuery: 'dress'});
  expect(document.querySelector('#wv-shop-search')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(searchCtx.seedSearchProducts).toHaveBeenCalledWith(fixtures, searchMetaByKey);

  const trigger = screen.getByTestId('shop-search-trigger');
  expect(trigger.textContent).not.toContain('⌘K');
  expect(trigger.querySelector('kbd')).toBeNull();
  expect(trigger).toHaveClass('wv-link');
  expect(trigger.querySelector('.wv-link-ink')).not.toBeNull();

  fireEvent.click(trigger);
  expect(searchCtx.openSearch).toHaveBeenCalledTimes(1);
  expect(searchCtx.openSearch).toHaveBeenCalledWith('dress');
});

it('honours a deep-link focusSearch intent on mount and false -> true transitions and strips ?focus', () => {
  window.history.replaceState(null, '', '/en/shop?q=dress&focus=search');
  const page = (focusSearch: boolean, initialCat: 'all' | 'dresses' = 'all') => (
    <NextIntlClientProvider locale="en" messages={{common: en.common, white: {shop: en.white.shop}}}>
      <WhiteShopShowcase
        locale="en"
        products={fixtures}
        searchMetaByKey={searchMetaByKey}
        initialQuery="dress"
        initialCat={initialCat}
        focusSearch={focusSearch}
      />
    </NextIntlClientProvider>
  );

  const {rerender, unmount} = render(page(false));
  expect(searchCtx.openSearch).not.toHaveBeenCalled();

  rerender(page(true));
  expect(searchCtx.openSearch).toHaveBeenCalledTimes(1);
  expect(searchCtx.openSearch).toHaveBeenCalledWith('dress');
  expect(new URL(window.location.href).searchParams.get('focus')).toBeNull();

  // Unrelated rerenders while focusSearch stays true must not re-open the drawer.
  rerender(page(true, 'dresses'));
  expect(searchCtx.openSearch).toHaveBeenCalledTimes(1);
  unmount();

  window.history.replaceState(null, '', '/en/shop?focus=search');
  searchCtx.openSearch.mockClear();
  renderShowcase({focusSearch: true, initialQuery: 'coat'});
  expect(searchCtx.openSearch).toHaveBeenCalledTimes(1);
  expect(searchCtx.openSearch).toHaveBeenCalledWith('coat');
  expect(new URL(window.location.href).searchParams.get('focus')).toBeNull();
});

it('filters via searchMetaByKey, orders by relevance, corrects keyboard layout, and clears ?q', () => {
  window.history.replaceState(null, '', '/en/shop?q=emerald');
  const {unmount} = renderShowcase({initialQuery: 'emerald'});
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual(['Evening skirt']);
  expect(screen.getByText(en.white.shop.activeSearch.replace('{query}', 'emerald'))).toBeVisible();
  expect(screen.getByRole('option', {name: en.white.shop.sortRelevant})).toBeInTheDocument();

  const editSummaryButton = screen.getByRole('button', {name: en.white.shop.editSearch});
  expect(editSummaryButton).toHaveClass('wv-link');
  expect(editSummaryButton.querySelector('.wv-link-ink')).not.toBeNull();

  const clearButton = screen.getByRole('button', {name: en.white.shop.clearSearch});
  expect(clearButton).toHaveClass('wv-tap-sm', 'wv-search-dismiss');
  const clearIconWrap = clearButton.querySelector('.wv-search-dismiss-icon');
  expect(clearIconWrap).not.toBeNull();
  expect(clearIconWrap).not.toHaveTextContent('×');
  const clearIconSvg = clearIconWrap?.querySelector('svg');
  expect(clearIconSvg).not.toBeNull();
  expect(clearIconSvg).toHaveAttribute('viewBox', '0 0 16 16');
  expect(clearIconSvg?.querySelectorAll('path')).toHaveLength(2);

  fireEvent.click(clearButton);
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual([
    'Silk midi dress',
    'Wool coat',
    'Evening skirt',
  ]);
  expect(new URL(window.location.href).searchParams.get('q')).toBeNull();
  expect(screen.getByRole('option', {name: en.white.shop.sortNewest})).toBeInTheDocument();
  unmount();

  // Relevance ordering: title match ("платье") ranks ahead of meta-only match.
  const {unmount: unmountRel} = renderShowcase({initialQuery: 'платье'});
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual([
    'Silk midi dress',
    'Evening skirt',
  ]);
  unmountRel();

  // Keyboard layout correction: "gkfnmt" (EN layout) -> "платье" (RU).
  renderShowcase({initialQuery: 'gkfnmt'});
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual([
    'Silk midi dress',
    'Evening skirt',
  ]);
  expect(screen.getByText(/Showing.*платье/i)).toBeVisible();
});

it('offers editSearch and clearFilters in the empty state', () => {
  window.history.replaceState(null, '', '/en/shop?q=nonexistent');
  renderShowcase({initialQuery: 'nonexistent'});
  expect(screen.getByText(en.white.shop.nothingFound.replace('{query}', 'nonexistent'))).toBeVisible();

  const editButtons = screen.getAllByRole('button', {name: en.white.shop.editSearch});
  fireEvent.click(editButtons[editButtons.length - 1]!);
  expect(searchCtx.openSearch).toHaveBeenCalledWith('nonexistent');

  fireEvent.click(screen.getByRole('button', {name: en.white.shop.clearFilters}));
  expect(new URL(window.location.href).pathname).toBe('/en/shop');
  expect(new URL(window.location.href).search).toBe('');
});

it('re-syncs cat, query and sort when searchParams changes after history.replaceState', () => {
  mockSearchParams = new URLSearchParams('cat=dresses');
  window.history.replaceState(null, '', '/en/shop?cat=dresses');
  const tree = () => (
    <NextIntlClientProvider locale="en" messages={{common: en.common, white: {shop: en.white.shop}}}>
      <WhiteShopShowcase
        locale="en"
        products={fixtures}
        searchMetaByKey={searchMetaByKey}
        initialCat="dresses"
      />
    </NextIntlClientProvider>
  );

  const {rerender} = render(tree());
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual(['Silk midi dress']);

  // Simulate user clicking "All" (replaceState clears ?cat while initialCat prop stays 'dresses').
  fireEvent.click(screen.getByRole('button', {name: en.white.shop.all}));
  expect(new URL(window.location.href).search).toBe('');
  mockSearchParams = new URLSearchParams('');
  rerender(tree());
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual([
    'Silk midi dress',
    'Wool coat',
    'Evening skirt',
  ]);

  // Simulate client navigation / popstate changing searchParams to ?q=emerald&sort=desc.
  mockSearchParams = new URLSearchParams('q=emerald&sort=desc');
  rerender(tree());
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual(['Evening skirt']);
  expect(screen.getByRole('combobox')).toHaveValue('desc');

  // Simulate Back navigation to /en/shop?cat=dresses (even though initialCat prop never changed).
  mockSearchParams = new URLSearchParams('cat=dresses');
  rerender(tree());
  expect(screen.getAllByTestId('product-card').map((n) => n.textContent)).toEqual(['Silk midi dress']);
  expect(screen.getByRole('combobox')).toHaveValue('new');
  expect(screen.getByRole('button', {name: 'Dresses'})).toHaveAttribute('aria-pressed', 'true');
});

it('passes priority={i < 4}, eager={i < 6}, and rise={false} to product cards', () => {
  const sevenProducts: WhiteProduct[] = Array.from({length: 7}, (_, idx) => ({
    ...fixtures[idx % fixtures.length]!,
    id: `item-${idx}`,
    key: idx + 1,
    slug: `item-${idx}`,
    en: `Item ${idx + 1}`,
  }));

  renderShowcase({products: sevenProducts});

  const calls = cardPropsSpy.mock.calls.map(([props]) => ({
    key: props.product.key,
    priority: props.priority,
    eager: props.eager,
    rise: props.rise,
  }));
  expect(calls).toEqual([
    {key: 1, priority: true, eager: true, rise: false},
    {key: 2, priority: true, eager: true, rise: false},
    {key: 3, priority: true, eager: true, rise: false},
    {key: 4, priority: true, eager: true, rise: false},
    {key: 5, priority: false, eager: true, rise: false},
    {key: 6, priority: false, eager: true, rise: false},
    {key: 7, priority: false, eager: false, rise: false},
  ]);
});
