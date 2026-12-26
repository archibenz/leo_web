import {afterEach, describe, it, expect, vi} from 'vitest';
import {render, screen, cleanup, waitFor, fireEvent, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WhitePdpShowcase from './WhitePdpShowcase';
import {STOREFRONT_FIXTURE} from '../../../../lib/catalogue/fixture';
import type {WhiteProduct} from '../../../../lib/catalogue/types';
import {NextIntlClientProvider} from 'next-intl';
import enMessages from '../../../../messages/en.json';
import ruMessages from '../../../../messages/ru.json';

// The footer's locale switch reads the router — give jsdom a stub.
vi.mock('next/navigation', () => ({
  usePathname: () => '/en',
  useSearchParams: () => new URLSearchParams(),
}));

const trackSiteEvent = vi.fn();
vi.mock('../../../../lib/siteEvents', () => ({trackSiteEvent: (...args: unknown[]) => trackSiteEvent(...args)}));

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

// jsdom ships neither of these; the White showcase observes its gallery and the
// wordmark reads matchMedia. Minimal stubs so the portal can mount under test.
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

// Каталог и образы приходят пропсами — витрина больше не тянет их из модуля.
const {products: PRODUCTS, sets: SETS} = STOREFRONT_FIXTURE;

function renderPdp(product: WhiteProduct) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages as never}>
      <WhitePdpShowcase locale="en" product={product} products={PRODUCTS} sets={SETS} />
    </NextIntlClientProvider>,
  );
}

// A product carrying extra views — the PDP gallery is its own photo + those views.
const MULTI_PRODUCT = {...PRODUCTS[0]!, gallery: ['/images/white/products/g2.jpg', '/images/white/products/g3.jpg', '/images/white/products/g4.jpg']};
const GALLERY_LEN = 4;

// Read the lightbox position indicator ("1 / 4") inside the open dialog.
function position(dialog: HTMLElement): string {
  return within(dialog)
    .getAllByRole('status')
    .map((el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    .find((txt) => /^\d+ \/ \d+$/.test(txt))!;
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  trackSiteEvent.mockClear();
});

describe('WhitePdpShowcase site-events tracking', () => {
  it('tracks product_view once on mount with the variant id, not the model id', async () => {
    renderPdp(PRODUCTS[0]!);

    await waitFor(() => expect(trackSiteEvent).toHaveBeenCalledWith('product_view', {
      productId: PRODUCTS[0]!.colors[0]!.id,
      modelId: PRODUCTS[0]!.id,
    }));
    expect(trackSiteEvent).toHaveBeenCalledTimes(1);
  });

  it('tracks add_to_favourite with the selected colour on add, not on remove', async () => {
    const user = userEvent.setup();
    renderPdp(PRODUCTS[0]!);
    trackSiteEvent.mockClear(); // drop the product_view call from mount

    // The PDP renders the heart twice (main CTA block + mobile sticky bar),
    // both bound to the same toggle — pick one consistently.
    const hearts = await screen.findAllByRole('button', {name: /favourites/i});
    await user.click(hearts[0]!);
    await waitFor(() =>
      expect(trackSiteEvent).toHaveBeenCalledWith('add_to_favourite', {productId: PRODUCTS[0]!.colors[0]!.id}));

    trackSiteEvent.mockClear();
    await user.click(screen.getAllByRole('button', {name: /favourites/i})[0]!);
    expect(trackSiteEvent).not.toHaveBeenCalled();
  });
});

describe('WhitePdpShowcase zoom lightbox keyboard navigation', () => {
  it('steps through the gallery with Arrow keys and clamps at both ends (WCAG 2.1.1)', async () => {
    const user = userEvent.setup();
    renderPdp(MULTI_PRODUCT);

    // Each album photo is its own zoom trigger; open at the first frame.
    const zoom = (await screen.findAllByRole('button', {name: /zoom image/i}))[0]!;
    await user.click(zoom);

    const dialog = await screen.findByRole('dialog');
    expect(position(dialog)).toBe(`1 / ${GALLERY_LEN}`);

    // ArrowRight advances one image at a time.
    fireEvent.keyDown(document, {key: 'ArrowRight'});
    await waitFor(() => expect(position(dialog)).toBe(`2 / ${GALLERY_LEN}`));

    // Past the last image it clamps, never overflowing gallery.length.
    for (let i = 0; i < GALLERY_LEN + 2; i++) fireEvent.keyDown(document, {key: 'ArrowRight'});
    await waitFor(() => expect(position(dialog)).toBe(`${GALLERY_LEN} / ${GALLERY_LEN}`));

    // ArrowLeft steps back and clamps at the first image.
    fireEvent.keyDown(document, {key: 'ArrowLeft'});
    await waitFor(() => expect(position(dialog)).toBe(`${GALLERY_LEN - 1} / ${GALLERY_LEN}`));

    for (let i = 0; i < GALLERY_LEN + 2; i++) fireEvent.keyDown(document, {key: 'ArrowLeft'});
    await waitFor(() => expect(position(dialog)).toBe(`1 / ${GALLERY_LEN}`));
  });

  it('still closes on Escape', async () => {
    const user = userEvent.setup();
    renderPdp(MULTI_PRODUCT);
    await user.click((await screen.findAllByRole('button', {name: /zoom image/i}))[0]!);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(document, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows a single view — no cross-product filler — when the product has no extra images', async () => {
    // Built rather than found: every catalogue garment now ships a gallery, and
    // hunting for a bare one made the test depend on the catalogue's contents.
    const {gallery: _g, ...bare} = PRODUCTS[0]!;
    const single = {...bare, colors: [{...bare.colors[0]!, image: undefined, gallery: undefined}]};
    renderPdp(single);
    // Exactly one album frame — its own zoom trigger and nothing else.
    const zooms = await screen.findAllByRole('button', {name: /zoom image/i});
    expect(zooms).toHaveLength(1);
  });
});

// Таблицы размеров нет, пока у модели нет настоящих мерок (решение 24.09).
// Прежняя была одна на все вещи и выдумана — покупатель выбирал размер по
// чужим цифрам. Сторож и на саму таблицу, и на тексты, которые её обещали:
// FAQ говорил «на каждой странице товара есть таблица размеров».
describe('WhitePdpShowcase — no made-up size guide', () => {
  it('offers sizes to pick but no size guide or measurement table', () => {
    renderPdp(PRODUCTS[0]!);

    expect(screen.getAllByRole('button', {pressed: false}).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', {name: /size guide/i})).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('no storefront text promises a size guide on the product page', () => {
    const texts = (m: unknown): string[] =>
      typeof m === 'string' ? [m] : m && typeof m === 'object' ? Object.values(m).flatMap(texts) : [];
    for (const white of [enMessages.white, ruMessages.white]) {
      const promises = texts(white).filter((s) => /size guide|таблиц[аеуы] размеров/i.test(s));
      expect(promises).toEqual([]);
    }
  });
});

describe('WhitePdpShowcase media & paint contract', () => {
  it('omits wv-rise on gallery/info columns and renders gallery frames with wv-ph, blur, q=75, and hero fetchPriority', () => {
    const {container} = renderPdp(MULTI_PRODUCT);

    expect(container.querySelector('.wv-rise')).toBeNull();
    expect(container.querySelector('.wv-delay-1')).toBeNull();

    const zoomButtons = screen.getAllByRole('button', {name: /zoom image/i});
    expect(zoomButtons).toHaveLength(GALLERY_LEN);
    for (const btn of zoomButtons) {
      expect(btn).toHaveClass('wv-ph');
    }

    const galleryImgs = zoomButtons.map((btn) => btn.querySelector('img')!);
    expect(galleryImgs[0]!.getAttribute('fetchpriority')).toBe('high');
    expect(galleryImgs[0]!.getAttribute('loading')).not.toBe('lazy');
    for (let i = 0; i < galleryImgs.length; i++) {
      const img = galleryImgs[i]!;
      expect(img.getAttribute('sizes')).toBe('(max-width: 640px) 100vw, (max-width: 1024px) 92vw, 680px');
      expect(img.getAttribute('src')).toContain('q=75');
      expect(img.style.backgroundImage).toContain('data:image/svg+xml');
      if (i > 0) {
        expect(img.getAttribute('fetchpriority')).toBeNull();
        expect(img.getAttribute('loading')).toBe('lazy');
      }
    }
  });

  it('renders lightbox images with q=85 and no warm blur placeholder', async () => {
    const user = userEvent.setup();
    renderPdp(MULTI_PRODUCT);
    await user.click((await screen.findAllByRole('button', {name: /zoom image/i}))[0]!);

    const dialog = await screen.findByRole('dialog');
    const lbImgs = [...dialog.querySelectorAll('img')];
    expect(lbImgs).toHaveLength(GALLERY_LEN);
    for (const img of lbImgs) {
      expect(img.getAttribute('src')).toContain('q=85');
      expect(img.getAttribute('sizes')).toBe('92vw');
      expect(img.style.backgroundImage).not.toContain('data:image/svg+xml');
    }
  });

  it('passes compact 25vw/50vw imageSizes and rise={false} to lookItems and related cards without .wv-tiles', () => {
    const {container} = renderPdp(PRODUCTS[0]!);
    const cards = [...container.querySelectorAll('.wv-card')];
    expect(cards.length).toBeGreaterThan(0);
    expect(container.querySelector('.wv-tiles')).toBeNull();
    for (const card of cards) {
      expect(card.className).not.toMatch(/\bwv-(rise|delay-)/);
      const img = card.querySelector('img');
      if (img) {
        expect(img.getAttribute('sizes')).toBe('(max-width: 1024px) 50vw, 25vw');
      }
    }
  });
});
