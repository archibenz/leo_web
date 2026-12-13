import {StrictMode, type ComponentType} from 'react';
import {render, screen, act, cleanup, fireEvent} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

vi.mock('next-intl', () => ({useTranslations: () => (key: string) => key}));

const INIT_TOKEN = 'init123';
const DEEP_LINK = 'https://t.me/reinasleo_bot?start=auth_init123';
const lsStore = new Map<string, string>();
const mockLocalStorage = {
  clear: () => lsStore.clear(),
  getItem: (key: string) => lsStore.get(key) ?? null,
  setItem: (key: string, value: string) => void lsStore.set(key, String(value)),
  removeItem: (key: string) => void lsStore.delete(key),
  key: (index: number) => Array.from(lsStore.keys())[index] ?? null,
  get length() {return lsStore.size;},
};
Object.defineProperty(window, 'localStorage', {value: mockLocalStorage, configurable: true});

function response(body: unknown, status = 200): Response {
  return {ok: status >= 200 && status < 300, status, json: async () => body,
    headers: new Headers()} as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}

let WhiteTelegramLogin: ComponentType;
let session: typeof import('../../hooks/useWhiteAuth');
let me: () => Response | Promise<Response>;
let init: () => Response | Promise<Response>;
let poll: (options: RequestInit) => Response | Promise<Response>;
const calls = (path: string) => vi.mocked(fetch).mock.calls.filter(([url]) => url === path);
const tick = async (ms = 0) => {
  await act(async () => {await Promise.resolve();});
  await act(async () => {await vi.advanceTimersByTimeAsync(ms);});
};
const begin = async () => {await act(async () => {fireEvent.click(screen.getByRole('button', {name: 'tgSignIn'}));});};

describe('WhiteTelegramLogin', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    lsStore.clear();
    vi.spyOn(window, 'open').mockImplementation(() => null);
    me = () => response({}, 401);
    init = () => response({token: INIT_TOKEN, deepLink: DEEP_LINK});
    poll = () => response({status: 'pending'});
    vi.stubGlobal('fetch', vi.fn((url: RequestInfo | URL, options: RequestInit = {}) => {
      if (url === '/api/auth/me') return Promise.resolve(me());
      if (url === '/api/auth/telegram/init') return Promise.resolve(init());
      if (url === '/api/auth/telegram/poll') return Promise.resolve(poll(options));
      throw new Error('Unexpected request: ' + url);
    }));
    session = await import('../../hooks/useWhiteAuth');
    WhiteTelegramLogin = (await import('./WhiteTelegramLogin')).default;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps an actionable safe handoff when the automatic popup is blocked', async () => {
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    expect(window.open).toHaveBeenCalledWith(DEEP_LINK, '_blank', 'noopener,noreferrer');
    const handoff = screen.getByRole('link', {name: 'tgOpenTelegram'});
    expect(handoff).toHaveAttribute('href', DEEP_LINK);
    expect(handoff).toHaveAttribute('target', '_blank');
    expect(handoff).toHaveAttribute('rel', 'noopener noreferrer');
    expect(handoff).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(lsStore.get('tg_init_token')).toBe(INIT_TOKEN);
    expect(lsStore.get('tg_init_deep_link')).toBe(DEEP_LINK);
    expect(screen.getByText('tgHint')).toBeVisible();
  });

  it('retains the manual link even if window.open throws', async () => {
    vi.mocked(window.open).mockImplementation(() => {throw new Error('Popup denied');});
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    expect(screen.getByRole('link', {name: 'tgOpenTelegram'})).toHaveAttribute('href', DEEP_LINK);
    await tick(2500);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never overlaps slow polls or starts another on focus/visibility', async () => {
    const pending = deferred<Response>();
    poll = () => pending.promise;
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    await tick(2500);
    await tick(7500);
    fireEvent(window, new Event('focus'));
    fireEvent(document, new Event('visibilitychange'));
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    await act(async () => pending.resolve(response({status: 'pending'})));
    await tick(2499);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    await tick(1);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(2);
  });

  it('recovers a transient /me failure after ready without polling the consumed token again', async () => {
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    poll = () => response({status: 'ready', token: 'jwt-ready'});
    me = () => response({}, 503);
    await tick(2500);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    expect(lsStore.has('tg_init_token')).toBe(false);
    expect(lsStore.get('reinasleo_token')).toBe('jwt-ready');
    expect(screen.getByText('tgConfirmed')).toBeVisible();
    expect(screen.getByRole('button', {name: 'tgCheckSession'})).toBeEnabled();
    // Exhaust the store's automatic retries, then use its existing manual retry.
    await tick(10_000);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    me = () => response({id: 7, email: 'tg@example.test', name: 'Tg'});
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: 'tgCheckSession'}));});
    expect(lsStore.has('reinasleo_token')).toBe(false);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    expect(calls('/api/auth/me').at(-1)?.[1]).toMatchObject({credentials: 'include', headers: {'Content-Type': 'application/json'}});
    expect(screen.queryByText('tgExpired')).not.toBeInTheDocument();
  });

  it('waits for the initial session check before init or saved-token polling', async () => {
    const pending = deferred<Response>();
    me = () => pending.promise;
    lsStore.set('tg_init_token', INIT_TOKEN);
    render(<WhiteTelegramLogin />);
    expect(screen.getByRole('button', {name: 'tgSignIn'})).toBeDisabled();
    fireEvent.click(screen.getByRole('button', {name: 'tgSignIn'}));
    await tick(5000);
    expect(calls('/api/auth/telegram/init')).toHaveLength(0);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(0);
    await act(async () => pending.resolve(response({}, 401)));
    await tick();
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
  });

  it('preserves an existing session and never consumes an old init token', async () => {
    me = () => response({id: 8, name: 'Existing', email: 'existing@example.test'});
    lsStore.set('tg_init_token', INIT_TOKEN);
    render(<WhiteTelegramLogin />);
    await tick(10_000);
    expect(screen.getByRole('button', {name: 'tgSignIn'})).toBeDisabled();
    expect(calls('/api/auth/telegram/poll')).toHaveLength(0);
    expect(calls('/api/auth/telegram/init')).toHaveLength(0);
    expect(lsStore.has('tg_init_token')).toBe(false);
  });

  it('resumes a saved flow once under Strict Mode and keeps its manual link', async () => {
    lsStore.set('tg_init_token', INIT_TOKEN);
    lsStore.set('tg_init_deep_link', DEEP_LINK);
    render(<StrictMode><WhiteTelegramLogin /></StrictMode>);
    await tick();
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    expect(screen.getByRole('link', {name: 'tgOpenTelegram'})).toHaveAttribute('href', DEEP_LINK);
  });

  for (const status of [404, 410]) {
    it('clears an expired ' + status + ' flow and offers a fresh init', async () => {
      lsStore.set('tg_init_token', INIT_TOKEN);
      lsStore.set('tg_init_deep_link', DEEP_LINK);
      poll = () => response({}, status);
      render(<WhiteTelegramLogin />);
      await tick();
      expect(screen.getByRole('alert')).toHaveTextContent('tgExpired');
      expect(lsStore.has('tg_init_token')).toBe(false);
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      poll = () => response({status: 'pending'});
      await begin();
      expect(calls('/api/auth/telegram/init')).toHaveLength(1);
      expect(screen.getByRole('link', {name: 'tgOpenTelegram'})).toBeVisible();
    });
  }

  it('expires pending polling at the bounded deadline', async () => {
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    await tick(300_000);
    expect(screen.getByRole('alert')).toHaveTextContent('tgExpired');
    const count = calls('/api/auth/telegram/poll').length;
    await tick(5000);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(count);
  });

  it('aborts unmounted init and ignores its late result', async () => {
    const pending = deferred<Response>();
    init = () => pending.promise;
    const view = render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    const signal = calls('/api/auth/telegram/init')[0][1]?.signal;
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve(response({token: INIT_TOKEN, deepLink: DEEP_LINK})));
    await tick(5000);
    expect(window.open).not.toHaveBeenCalled();
    expect(lsStore.has('tg_init_token')).toBe(false);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(0);
  });

  it('ignores an unmounted ready poll and preserves a newer saved flow', async () => {
    const pending = deferred<Response>();
    poll = () => pending.promise;
    const adopt = vi.spyOn(session, 'whiteAdoptToken');
    const view = render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    await tick(2500);
    const signal = calls('/api/auth/telegram/poll')[0][1]?.signal;
    view.unmount();
    expect(signal?.aborted).toBe(true);
    lsStore.set('tg_init_token', 'newer');
    await act(async () => pending.resolve(response({status: 'ready', token: 'stale-jwt'})));
    await tick(5000);
    expect(adopt).not.toHaveBeenCalled();
    expect(lsStore.get('tg_init_token')).toBe('newer');
    expect(lsStore.has('reinasleo_token')).toBe(false);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
  });

  it('does not adopt a late poll over a newer email sign-in', async () => {
    const pending = deferred<Response>();
    poll = () => pending.promise;
    const adopt = vi.spyOn(session, 'whiteAdoptToken');
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    await tick(2500);
    me = () => response({id: 9, name: 'Email', email: 'email@example.test'});
    await act(async () => {await session.whiteAdoptToken('email-jwt');});
    adopt.mockClear();
    await act(async () => pending.resolve(response({status: 'ready', token: 'old-telegram-jwt'})));
    expect(adopt).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', {name: 'tgOpenTelegram'})).not.toBeInTheDocument();
    expect(lsStore.has('reinasleo_token')).toBe(false);
  });

  it('ignores a replaced generation even when the aborted poll returns ready', async () => {
    const pending = deferred<Response>();
    poll = () => pending.promise;
    const adopt = vi.spyOn(session, 'whiteAdoptToken');
    lsStore.set('tg_init_token', 'legacy-init');
    render(<WhiteTelegramLogin />);
    await tick();
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    await act(async () => {fireEvent.click(screen.getByRole('button', {name: 'tgRestart'}));});
    expect(lsStore.get('tg_init_token')).toBe(INIT_TOKEN);
    await act(async () => pending.resolve(response({status: 'ready', token: 'old-jwt'})));
    expect(adopt).not.toHaveBeenCalled();
    expect(lsStore.get('tg_init_token')).toBe(INIT_TOKEN);
    expect(screen.getByRole('link', {name: 'tgOpenTelegram'})).toHaveAttribute('href', DEEP_LINK);
  });

  it('keeps the in-memory handoff usable when localStorage throws', async () => {
    vi.spyOn(mockLocalStorage, 'getItem').mockImplementation(() => {throw new Error('Storage denied');});
    vi.spyOn(mockLocalStorage, 'setItem').mockImplementation(() => {throw new Error('Storage denied');});
    render(<WhiteTelegramLogin />);
    await tick();
    await begin();
    expect(screen.getByRole('link', {name: 'tgOpenTelegram'})).toHaveAttribute('href', DEEP_LINK);
    await tick(2500);
    expect(calls('/api/auth/telegram/poll')).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  for (const deepLink of ['javascript:alert(1)', 'https://evil.example/?start=auth_init123', 'https://t.me/reinasleo_bot?start=auth_other']) {
    it('rejects an unsafe or mismatched handoff: ' + deepLink, async () => {
      init = () => response({token: INIT_TOKEN, deepLink});
      render(<WhiteTelegramLogin />);
      await tick();
      await begin();
      expect(screen.getByRole('alert')).toHaveTextContent('tgError');
      expect(window.open).not.toHaveBeenCalled();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });
  }
});
