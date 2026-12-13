import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import {StrictMode} from 'react';
import GiveawayBanner from './GiveawayBanner';
import ru from '../../messages/ru.json';

let path = '/ru';
let query = new URLSearchParams();
let reduced = false;
let editing = false;
vi.mock('next/navigation', () => ({usePathname: () => path, useSearchParams: () => query}));
vi.mock('../../components/editor/editCookie', () => ({readEditCookie: () => editing}));
vi.mock('./AsciiChristmasTree', () => ({default: () => <div data-testid="tree" />}));
const callback = vi.fn();
const store = new Map<string, string>();
const storage = {getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, clear: () => store.clear()};

beforeEach(() => {
  path = '/ru'; query = new URLSearchParams(); reduced = false; editing = false;
  vi.stubGlobal('localStorage', storage);
  store.clear(); callback.mockReset();
  vi.stubGlobal('matchMedia', vi.fn(() => ({get matches() { return reduced; }, addEventListener: vi.fn(), removeEventListener: vi.fn()})));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const messages = {white: {giveaway: ru.white.giveaway}};
const view = () => <NextIntlClientProvider locale="ru" messages={messages}><GiveawayBanner locale="ru" onModalChange={callback} /></NextIntlClientProvider>;

describe('giveaway dialog', () => {
  it('opens once on the landing page, closes after fold, and reopens with the original link and conditions', async () => {
    const {unmount} = render(view());
    const dialog = await screen.findByRole('dialog');
    expect(localStorage.getItem('wv-giveaway-holiday-2026-seen')).toBe('1');
    expect(within(dialog).getByRole('link', {name: /смотреть условия розыгрыша/i})).toHaveAttribute('href', 'https://www.instagram.com/p/DfzQYC_MY9Y/?psln=MTVrNjQ0MWFraHFvaQ==');
    expect(within(dialog).getByText(ru.white.giveaway.eligibility)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', {name: /закрыть/i}));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', {name: /новогодний розыгрыш/i}));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    unmount();
    render(view());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('defers auto-open on account, editor and non-tracking queries without marking seen', () => {
    path = '/ru/account';
    const rendered = render(view());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem('wv-giveaway-holiday-2026-seen')).toBeNull();
    path = '/ru'; editing = true;
    rendered.rerender(view());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    editing = false; query = new URLSearchParams('code=abc');
    rendered.rerender(view());
    expect(localStorage.getItem('wv-giveaway-holiday-2026-seen')).toBeNull();
    query = new URLSearchParams('utm_source=telegram');
    rendered.rerender(view());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closes immediately under reduced motion and restores focus to the launcher', async () => {
    reduced = true;
    render(view());
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', {name: /новогодний розыгрыш/i})).toHaveFocus();
  });

  it('opens once in StrictMode when storage is unavailable', async () => {
    reduced = true;
    vi.spyOn(storage, 'getItem').mockImplementation(() => { throw new Error('unavailable'); });
    render(<StrictMode>{view()}</StrictMode>);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', {name: /закрыть/i}));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', {name: /новогодний розыгрыш/i})).toBeInTheDocument();
  });

  it('uses neutral copy on and after the display date', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 7) - 1);
    const first = render(view());
    expect(screen.getByText(ru.white.giveaway.description)).toBeInTheDocument();
    first.unmount();
    store.clear();
    now.mockReturnValue(Date.UTC(2026, 11, 7));
    render(view());
    expect(screen.getByText(ru.white.giveaway.descriptionNeutral)).toBeInTheDocument();
    expect(screen.getByText(ru.white.giveaway.rulesNeutral)).toBeInTheDocument();
  });

  it('dismisses an open dialog when the route changes', async () => {
    const rendered = render(view());
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    path = '/ru/account';
    rendered.rerender(view());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
