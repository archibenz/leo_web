import {afterEach, describe, it, expect, vi} from 'vitest';
import {render, screen, cleanup, waitFor, fireEvent} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WhiteProductCard from './WhiteProductCard';
import {removeWhiteFavourite} from '../../hooks/useWhiteFavourites';
import {removeFromWhiteBag} from '../../hooks/useWhiteBag';
import {STOREFRONT_FIXTURE} from '../../lib/catalogue/fixture';
import {WARM_BLUR_DATA_URL} from '../../lib/imageBlur';

// Quick Add is gated on stock, and the catalogue currently reports everything as
// unavailable (no stock source yet). These tests cover the add mechanics, so
// they run against a product the site can sell.
vi.mock('../../lib/catalogue/select', async () => {
  const actual = await vi.importActual<typeof import('../../lib/catalogue/select')>('../../lib/catalogue/select');
  return {...actual, whiteInStock: () => true};
});
const trackSiteEvent = vi.fn();
vi.mock('../../lib/siteEvents', () => ({trackSiteEvent: (...args: unknown[]) => trackSiteEvent(...args)}));
import {NextIntlClientProvider} from 'next-intl';
import enMessages from '../../messages/en.json';

// jsdom here doesn't provide localStorage — install the same in-memory mock the
// useWhiteBag store test uses, so the Quick Add → bag write path is exercised.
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

// Пальто из фикстуры (ключ 2): цена есть, размерный ряд полный, первый цвет —
// чёрный. Карточка получает товар пропсом, поэтому каталог тут не нужен вовсе.
const PRODUCT = STOREFRONT_FIXTURE.products[0]!;

// Only the card's namespace is needed; passing the whole catalogue trips the
// next-intl message type (en.json has an array-valued key it rejects).
function renderCard(ui: Parameters<typeof render>[0]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{white: {card: enMessages.white.card}}}>
      {ui}
    </NextIntlClientProvider>,
  );
}
const readBag = () => {
  try {
    return JSON.parse(localStorage.getItem('wv-bag') ?? '[]') as Array<{key: number; size: string; qty: number; id: string; price: number}>;
  } catch {
    return [];
  }
};
const readFavs = (): number[] => {
  try {
    return JSON.parse(localStorage.getItem('wv-favourites') ?? '[]') as number[];
  } catch {
    return [];
  }
};

afterEach(() => {
  // Drain the bag + favourites module stores too (localStorage.clear() empties
  // storage but not the in-memory stores), so each test starts from empty and
  // an add() can't consolidate into a leftover line from a prior test.
  readBag().forEach((i) => removeFromWhiteBag(i.id));
  readFavs().forEach((k) => removeWhiteFavourite(k));
  cleanup();
  localStorage.clear();
  trackSiteEvent.mockClear();
});

describe('WhiteProductCard Quick Add', () => {
  it('uses the catalogue image sizes for both views (mounting alternate on pointer hover) while keeping the default elsewhere', async () => {
    const user = userEvent.setup();
    const product = {...PRODUCT, gallery: ['/test-alternate.jpg']};
    const sizes = '(min-width: 640px) 50vw, calc(50vw - 30px)';
    const {rerender, container} = renderCard(<WhiteProductCard locale="en" product={product} imageSizes={sizes} />);
    expect([...container.querySelectorAll('img')].map((image) => image.getAttribute('sizes'))).toEqual([sizes]);
    await user.hover(container.querySelector('.wv-card')!);
    expect([...container.querySelectorAll('img')].map((image) => image.getAttribute('sizes'))).toEqual([sizes, sizes]);
    rerender(<NextIntlClientProvider locale="en" messages={{white: {card: enMessages.white.card}}}><WhiteProductCard locale="en" product={product} /></NextIntlClientProvider>);
    expect([...container.querySelectorAll('img')].map((image) => image.getAttribute('sizes'))).toEqual([
      '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 460px',
      '(max-width: 1024px) 50vw, 460px',
    ]);
  });
  it('does not expose any add control until a size is chosen (no null-size add)', () => {
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} quickAdd />);
    // The card links to the PDP and shows a Quick Add trigger — but nothing is
    // in the bag and there is no size-less "add" affordance.
    expect(screen.getByRole('button', {name: /quick add/i})).toBeInTheDocument();
    expect(readBag()).toHaveLength(0);
  });

  it('opens a size panel and adds the chosen size to the bag', async () => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} quickAdd />);

    await user.click(screen.getByRole('button', {name: /quick add/i}));
    // Panel reveals the size run.
    const sizeM = await screen.findByRole('button', {name: 'M'});
    expect(sizeM).toBeInTheDocument();

    await user.click(sizeM);

    await waitFor(() => {
      const bag = readBag();
      expect(bag).toHaveLength(1);
      // Quick Add carries the product's primary colourway (colors[0] = Black).
      expect(bag[0]).toMatchObject({key: 2, size: 'M', qty: 1, colorEn: 'Black', id: '2-M-Black'});
    });
  });

  it('adds the effective (sale) price for a discounted product, not the regular one', async () => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={{...PRODUCT, sale: 11900}} quickAdd />);

    await user.click(screen.getByRole('button', {name: /quick add/i}));
    await user.click(await screen.findByRole('button', {name: 'M'}));

    await waitFor(() => {
      const bag = readBag();
      expect(bag).toHaveLength(1);
      expect(bag[0]!.price).toBe(11900); // sale, not regular 23000
    });
    // Visible confirmation on the trigger…
    expect(screen.getByRole('button', {name: /quick add/i})).toHaveTextContent(enMessages.white.card.added);
    // …and a polite status announced to screen readers (the trigger's own
    // accessible name stays the stable "Quick add …" label).
    expect(screen.getByRole('status')).toHaveTextContent(/added to bag/i);
  });

  it('omits the Quick Add control entirely when quickAdd is not set', () => {
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    expect(screen.queryByRole('button', {name: /quick add/i})).not.toBeInTheDocument();
    // The card is still a link to the product.
    expect(screen.getAllByRole('link').length).toBeGreaterThan(0);
  });

  it.each(['Escape', 'close button'])('returns focus to Quick Add after dismissing with %s', async (dismissal) => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} quickAdd />);
    await user.click(screen.getByRole('button', {name: /quick add/i}));
    await waitFor(() => expect(screen.getByRole('button', {name: 'XS'})).toHaveFocus());

    if (dismissal === 'Escape') await user.keyboard('{Escape}');
    else await user.click(screen.getByRole('button', {name: /close/i}));

    await waitFor(() => expect(screen.getByRole('button', {name: /quick add/i})).toHaveFocus());
    expect(screen.queryByRole('group', {name: /select size/i})).not.toBeInTheDocument();
    expect(readBag()).toHaveLength(0);
  });
});

describe('WhiteProductCard image loading', () => {
  it('lazy-loads the product image by default (below-the-fold cards)', () => {
    const {container} = renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('loading')).toBe('lazy');
  });

  it('eager-loads the product image when priority is set (above-the-fold first row)', () => {
    const {container} = renderCard(<WhiteProductCard locale="en" product={PRODUCT} priority />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    // The card's explicit loading={priority||'eager'} resolves to eager
    // (and next/image emits a preload) instead of lazy-deferring above-the-fold.
    expect(img!.getAttribute('loading')).toBe('eager');
  });

  it('eager-loads the product image when eager is set without priority', () => {
    const {container} = renderCard(<WhiteProductCard locale="en" product={PRODUCT} eager />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('loading')).toBe('eager');
  });

  it('does not mount the hover alternate image on touch pointerenter', () => {
    const product = {...PRODUCT, gallery: ['/test-alternate.jpg']};
    const {container} = renderCard(<WhiteProductCard locale="en" product={product} />);
    const card = container.querySelector('.wv-card')!;
    fireEvent.pointerEnter(card, {pointerType: 'touch'});
    expect(container.querySelectorAll('img')).toHaveLength(1);
    fireEvent.pointerEnter(card, {pointerType: 'mouse'});
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });

  it('omits the .wv-tiles shutter overlay and applies the warm blur placeholder', () => {
    expect(WARM_BLUR_DATA_URL.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(WARM_BLUR_DATA_URL.length).toBeLessThan(220);

    const {container} = renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    expect(container.querySelector('.wv-tiles')).toBeNull();
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.style.backgroundImage).toContain('data:image/svg+xml');
  });

  it('sets fetchpriority="high" only when priority is set', () => {
    const {container, rerender} = renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    expect(container.querySelector('img')!.getAttribute('fetchpriority')).toBeNull();

    rerender(
      <NextIntlClientProvider locale="en" messages={{white: {card: enMessages.white.card}}}>
        <WhiteProductCard locale="en" product={PRODUCT} priority />
      </NextIntlClientProvider>,
    );
    expect(container.querySelector('img')!.getAttribute('fetchpriority')).toBe('high');
  });

  it('defaults rise to false and never adds wv-rise/wv-delay-* when priority or eager is set', () => {
    const {container, rerender} = renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    const card = () => container.querySelector('.wv-card')!;
    expect(card().className).not.toMatch(/\bwv-(rise|delay-)/);

    for (const props of [{rise: true, priority: true}, {rise: true, eager: true}]) {
      rerender(
        <NextIntlClientProvider locale="en" messages={{white: {card: enMessages.white.card}}}>
          <WhiteProductCard locale="en" product={PRODUCT} {...props} />
        </NextIntlClientProvider>,
      );
      expect(card().className).not.toMatch(/\bwv-(rise|delay-)/);
    }

    rerender(
      <NextIntlClientProvider locale="en" messages={{white: {card: enMessages.white.card}}}>
        <WhiteProductCard locale="en" product={PRODUCT} rise />
      </NextIntlClientProvider>,
    );
    expect(card().className).toMatch(/\bwv-rise\b/);
  });
});

describe('WhiteProductCard favourite heart', () => {
  it('toggles the favourite on, persisting the product key', async () => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);

    const heart = screen.getByRole('button', {name: /add .* to favourites/i});
    expect(heart).toHaveAttribute('aria-pressed', 'false');
    expect(readFavs()).toHaveLength(0);

    await user.click(heart);

    await waitFor(() => expect(readFavs()).toEqual([2]));
    // The button now offers the inverse action and reports the pressed state.
    expect(screen.getByRole('button', {name: /remove .* from favourites/i})).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles the favourite back off', async () => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    const heart = screen.getByRole('button', {name: /favourites/i});
    await user.click(heart);
    await waitFor(() => expect(readFavs()).toEqual([2]));
    await user.click(screen.getByRole('button', {name: /favourites/i}));
    await waitFor(() => expect(readFavs()).toEqual([]));
  });

  it('tracks add_to_favourite with the card\'s primary colour on add', async () => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    const heart = screen.getByRole('button', {name: /add .* to favourites/i});

    await user.click(heart);

    await waitFor(() =>
      expect(trackSiteEvent).toHaveBeenCalledWith('add_to_favourite', {productId: PRODUCT.colors[0]!.id}));
  });

  it('does not track a site event when removing a favourite', async () => {
    const user = userEvent.setup();
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} />);
    const heart = screen.getByRole('button', {name: /favourites/i});
    await user.click(heart);
    await waitFor(() => expect(readFavs()).toEqual([2]));
    trackSiteEvent.mockClear();

    await user.click(screen.getByRole('button', {name: /favourites/i}));

    await waitFor(() => expect(readFavs()).toEqual([]));
    expect(trackSiteEvent).not.toHaveBeenCalled();
  });

  it('renders no heart when hideFav is set (tiny set-grid cards)', () => {
    renderCard(<WhiteProductCard locale="en" product={PRODUCT} hideFav />);
    expect(screen.queryByRole('button', {name: /favourites/i})).toBeNull();
  });
});
