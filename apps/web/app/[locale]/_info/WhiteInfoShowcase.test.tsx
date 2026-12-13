import {afterEach, describe, it, expect, vi} from 'vitest';
import {render, screen, cleanup} from '@testing-library/react';
import WhiteInfoShowcase from './WhiteInfoShowcase';
import WhiteCarePage from '../(shop)/care/page';
import {NextIntlClientProvider} from 'next-intl';
import enMessages from '../../../messages/en.json';

// The footer's locale switch reads the router — give jsdom a stub.
vi.mock('next/navigation', () => ({
  usePathname: () => '/en',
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

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function renderInfo(ns: 'delivery' | 'faq' | 'care') {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages as never}>
      <WhiteInfoShowcase locale="en" ns={ns} />
    </NextIntlClientProvider>,
  );
}

describe('WhiteInfoShowcase', () => {
  it('explains that site delivery is pending and directs marketplace buyers to their order', async () => {
    renderInfo('delivery');
    expect(await screen.findByRole('heading', {level: 1, name: /delivery & returns/i})).toBeInTheDocument();
    expect(screen.getByText(/delivery through the website is not yet available/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', {level: 2, name: 'Marketplace orders'})).toBeInTheDocument();
    expect(screen.getByText(/check your order on the marketplace/i)).toBeInTheDocument();
  });

  it('links model-specific care and lets buyers contact the team', async () => {
    render(await WhiteCarePage({params: Promise.resolve({locale: 'en'})}));
    expect(await screen.findByRole('heading', {level: 1, name: /garment care/i})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'Fitted blazer coat'})).toHaveAttribute('href', '/en/product/palto-pidzhak-pritalennoe');
    expect(screen.getByText('Dry clean only.')).toBeInTheDocument();
    expect(screen.getByText(/30 °C/)).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'Contact our team'})).toHaveAttribute('href', '/en/contact');
  });
});
