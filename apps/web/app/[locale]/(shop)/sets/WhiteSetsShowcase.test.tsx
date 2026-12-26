import {afterEach, beforeEach, describe, it, expect, vi} from 'vitest';
import {render, screen, cleanup} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {NextIntlClientProvider} from 'next-intl';
import enMessages from '../../../../messages/en.json';
import ruMessages from '../../../../messages/ru.json';
import {STOREFRONT_FIXTURE} from '../../../../lib/catalogue/fixture';
import type {WhiteProduct, WhiteSet} from '../../../../lib/catalogue/types';

let siteStock = false;
vi.mock('../../../../lib/catalogue/select', async () => {
  const actual = await vi.importActual<typeof import('../../../../lib/catalogue/select')>('../../../../lib/catalogue/select');
  return {...actual, whiteInStock: () => siteStock};
});

import WhiteSetsShowcase from './WhiteSetsShowcase';
import {findProductByKey, setColour} from '../../../../lib/catalogue/select';

// The footer's locale switch reads the router — give jsdom a stub.
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/sets',
  useSearchParams: () => new URLSearchParams(),
}));

// jsdom has no localStorage; the White bag/favourites hooks read it on mount.
const lsStore = new Map<string, string>();
const mockLocalStorage = {
  clear: () => lsStore.clear(),
  getItem: (k: string) => (lsStore.has(k) ? lsStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    lsStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    lsStore.delete(k);
  },
  key: (i: number) => Array.from(lsStore.keys())[i] ?? null,
  get length() {
    return lsStore.size;
  },
};
Object.defineProperty(globalThis, 'localStorage', {value: mockLocalStorage, configurable: true, writable: true});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {value: mockLocalStorage, configurable: true, writable: true});
}
class MockIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}
Object.defineProperty(globalThis, 'IntersectionObserver', {value: MockIntersectionObserver, configurable: true, writable: true});
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

beforeEach(() => {
  siteStock = false;
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const readBag = () => JSON.parse(localStorage.getItem('wv-bag') ?? '[]') as {key: number; size: string; colorEn: string; productId?: string; slug?: string; price: number}[];

const SF = STOREFRONT_FIXTURE;

function renderSets(locale: 'en' | 'ru' = 'en', sets: WhiteSet[] = SF.sets, products: WhiteProduct[] = SF.products) {
  const messages = locale === 'ru' ? ruMessages : enMessages;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages as never}>
      <WhiteSetsShowcase locale={locale} sets={sets} products={products} />
    </NextIntlClientProvider>,
  );
}

describe('WhiteSetsShowcase', () => {
  it('renders every set with its pieces and hides add-all while site stock is unavailable', async () => {
    renderSets();
    expect(await screen.findByRole('heading', {level: 1, name: /ready looks/i})).toBeInTheDocument();
    for (const set of SF.sets) {
      expect(screen.getByRole('heading', {level: 2, name: set.en})).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', {name: /add the whole look/i})).toBeNull();
  });

  it('shows localized On request / По запросу instead of 0 ₽ and handles null prices honestly', () => {
    const nullPricedProduct = SF.products.find((p) => p.key === 21)!;
    const coat = SF.products[0]!;
    const mixedSet: WhiteSet = {
      key: 'mixed',
      en: 'Mixed Look',
      ru: 'Смешанный образ',
      descEn: 'Test mixed pricing.',
      descRu: 'Тест цен.',
      image: '/images/white/sets/everyday-v11.jpg',
      items: [
        {productId: coat.colors[0]!.id, productKey: coat.key, colourKey: coat.colors[0]!.key},
        {productId: nullPricedProduct.colors[0]!.id, productKey: nullPricedProduct.key, colourKey: nullPricedProduct.colors[0]!.key},
      ],
    };
    const {unmount} = renderSets('en', [mixedSet], [coat, nullPricedProduct]);
    expect(screen.getByText('On request')).toBeInTheDocument();
    expect(screen.queryByText(/^0\s*₽$/)).toBeNull();
    expect(screen.getByText(/from 23[\s\u00a0]000\s*₽/)).toBeInTheDocument();
    unmount();

    const allNullSet: WhiteSet = {
      ...mixedSet,
      key: 'all-null',
      items: [{productId: nullPricedProduct.colors[0]!.id, productKey: nullPricedProduct.key, colourKey: nullPricedProduct.colors[0]!.key}],
    };
    renderSets('ru', [allNullSet], [nullPricedProduct]);
    expect(screen.getAllByText('По запросу').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/0\s*₽/)).toBeNull();
  });

  it('adds only site-available pieces with real sizes from p.sizes when site stock is active', async () => {
    siteStock = true;
    const user = userEvent.setup();
    const customCoat: WhiteProduct = {...SF.products[0]!, sizes: ['S', 'L']};
    const customSkirt: WhiteProduct = {...SF.products[1]!, sizes: ['XS', 'S']};
    const emptySizePiece: WhiteProduct = {...SF.products[0]!, id: 'empty-size', key: 99, slug: 'no-size', sizes: []};
    const ozonOnlyPiece: WhiteProduct = {...SF.products[0]!, id: 'ozon-only', key: 25, slug: 'ozon-piece', sizes: ['S']};
    const multiMpPiece: WhiteProduct = {...SF.products[0]!, id: 'multi-mp', key: 30, slug: 'multi-mp', sizes: ['S']};
    const nullPricePiece = SF.products.find((p) => p.key === 21)!;
    const set: WhiteSet = {
      ...SF.sets[0]!,
      items: [
        ...SF.sets[0]!.items,
        {productId: emptySizePiece.colors[0]!.id, productKey: emptySizePiece.key, colourKey: emptySizePiece.colors[0]!.key},
        {productId: ozonOnlyPiece.colors[0]!.id, productKey: ozonOnlyPiece.key, colourKey: ozonOnlyPiece.colors[0]!.key},
        {productId: multiMpPiece.colors[0]!.id, productKey: multiMpPiece.key, colourKey: multiMpPiece.colors[0]!.key},
        {productId: nullPricePiece.colors[0]!.id, productKey: nullPricePiece.key, colourKey: nullPricePiece.colors[0]!.key},
      ],
    };

    renderSets('en', [set], [customCoat, customSkirt, emptySizePiece, ozonOnlyPiece, multiMpPiece, nullPricePiece]);
    const buttons = await screen.findAllByRole('button', {name: /add the whole look/i});
    await user.click(buttons[0]!);
    const bag = readBag();
    expect(bag.map((i) => i.key)).toEqual([2, 8]);
    expect(bag.find((i) => i.key === 2)?.size).toBe('S');
    expect(bag.find((i) => i.key === 8)?.size).toBe('XS');
    expect(buttons[0]).toHaveAccessibleName('Added');
    expect(buttons[0]).toHaveFocus();
  });

  it('takes the colour worn in the picture, not the garment default', async () => {
    siteStock = true;
    const user = userEvent.setup();
    renderSets('ru');
    const buttons = await screen.findAllByRole('button', {name: /взять весь образ/i});
    await user.click(buttons[0]!);

    const skirt = findProductByKey(SF.products, 8)!;
    const worn = setColour(SF.sets[0]!, skirt);
    expect(worn.key).toBe('ivory');
    const line = readBag().find((i) => i.key === 8)!;
    expect(line.colorEn).toBe(worn.en);
    expect(line.productId).toBe(worn.id);
    expect(line.slug).toBe(skirt.slug);
  });

  it('prioritizes set #1 hero and eager-loads set #1 thumbnails while keeping later sets lazy', () => {
    const firstSet = SF.sets[0]!;
    const secondSet: WhiteSet = {
      ...firstSet,
      key: `${firstSet.key}-second`,
      en: 'Second Look',
      ru: 'Второй образ',
    };
    const {container} = renderSets('en', [firstSet, secondSet]);
    const sections = container.querySelectorAll('main section');
    expect(sections).toHaveLength(2);

    const firstHero = sections[0]!.querySelector(`img[alt="${firstSet.en}"]`);
    const secondHero = sections[1]!.querySelector(`img[alt="${secondSet.en}"]`);
    expect(firstHero).not.toBeNull();
    expect(secondHero).not.toBeNull();

    // Set #1 hero is priority + fetchPriority="high" (not lazy).
    expect(firstHero!.getAttribute('fetchpriority')).toBe('high');
    expect(firstHero!.getAttribute('loading')).not.toBe('lazy');
    expect(firstHero!.getAttribute('sizes')).toBe('(max-width: 1024px) 100vw, (max-width: 1400px) 46vw, 640px');

    // Later set heroes stay lazy without high fetchPriority.
    expect(secondHero!.getAttribute('fetchpriority')).toBeNull();
    expect(secondHero!.getAttribute('loading')).toBe('lazy');

    // Set #1 item thumbnails are eager with tightened desktop sizes; later sets stay lazy.
    const firstThumbs = sections[0]!.querySelectorAll('ul img');
    const secondThumbs = sections[1]!.querySelectorAll('ul img');
    expect(firstThumbs.length).toBeGreaterThan(0);
    expect(secondThumbs.length).toBeGreaterThan(0);
    for (const img of firstThumbs) {
      expect(img.getAttribute('loading')).toBe('eager');
      expect(img.getAttribute('sizes')).toBe('(max-width: 1024px) 64px, (max-width: 1400px) 22vw, 310px');
    }
    for (const img of secondThumbs) {
      expect(img.getAttribute('loading')).toBe('lazy');
    }
  });
});
