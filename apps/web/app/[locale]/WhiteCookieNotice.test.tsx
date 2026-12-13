import {afterEach, describe, it, expect, vi} from 'vitest';
import {render, screen, cleanup} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WhiteCookieNotice from './WhiteCookieNotice';
import {NextIntlClientProvider} from 'next-intl';
import enMessages from '../../messages/en.json';
import ruMessages from '../../messages/ru.json';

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const renderNotice = () =>
  render(
    <NextIntlClientProvider locale="en" messages={enMessages as never}>
      <WhiteCookieNotice locale="en" />
    </NextIntlClientProvider>,
  );

describe('WhiteCookieNotice', () => {
  it('shows once and remembers the acknowledgement', async () => {
    const user = userEvent.setup();
    renderNotice();
    const ok = await screen.findByRole('button', {name: /^ok$/i});
    await user.click(ok);
    expect(screen.queryByRole('button', {name: /^ok$/i})).not.toBeInTheDocument();
    expect(localStorage.getItem('wv-cookie-ok')).toBe('1');
  });

  it.each([
    ['en', enMessages, 'Cookies', 'Learn more', '/en/cookies'],
    ['ru', ruMessages, 'Файлы cookie', 'Подробнее', '/ru/cookies'],
  ] as const)('offers a separate cookie document and concise notice in %s', (locale, messages, title, more, href) => {
    render(<NextIntlClientProvider locale={locale} messages={messages as never}><WhiteCookieNotice locale={locale} /></NextIntlClientProvider>);
    const region = screen.getByRole('region', {name: title});
    expect(region).not.toHaveTextContent(/метрик|metrica/i);
    expect(screen.getByRole('link', {name: more})).toHaveAttribute('href', href);
    expect(screen.getByRole('button', {name: /^ok$|^ок$/i})).toBeVisible();
  });

  it('stays hidden when already acknowledged', () => {
    localStorage.setItem('wv-cookie-ok', '1');
    renderNotice();
    expect(screen.queryByRole('button', {name: /^ok$/i})).not.toBeInTheDocument();
  });

  it('reserves the floating notice footprint and releases it on acceptance', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({height: 180.25} as DOMRect);
    renderNotice();
    expect(screen.getByRole('region', {name: 'Cookies'})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'Learn more'})).toHaveAttribute('href', '/en/cookies');
    expect(document.documentElement.style.getPropertyValue('--wv-cookie-h')).toBe('181px');
    await userEvent.setup().click(screen.getByRole('button', {name: /^ok$/i}));
    expect(document.documentElement.style.getPropertyValue('--wv-cookie-h')).toBe('');
  });

  it('stays hidden if reading storage fails', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('unavailable'); });
    renderNotice();
    expect(screen.queryByRole('region', {name: 'Cookies'})).not.toBeInTheDocument();
  });
});
