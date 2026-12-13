import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {act, cleanup, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {NextIntlClientProvider} from 'next-intl';
import WhiteAccountShowcase from './WhiteAccountShowcase';
import messages from '../../../../messages/en.json';

const buyer = {id: '7813985d-1748-4537-9583-06c81b849c4c', name: 'Buyer', email: 'buyer@example.invalid', role: 'user'};
const auth = vi.hoisted(() => ({
  state: {user: null as null | {id: string; name: string; email: string; role: string}, ready: true, authError: false, logoutError: false, isLoggingOut: false},
  retry: vi.fn(async () => {}), login: vi.fn(), register: vi.fn(), sendCode: vi.fn(async () => ({ok: true})),
}));
vi.mock('../../../../hooks/useWhiteAuth', () => ({
  useWhiteAuth: () => auth.state, whiteRetryAuth: auth.retry,
  whiteLogout: vi.fn(), whiteLogin: auth.login, whiteRegister: auth.register, whiteSendCode: auth.sendCode,
  WHITE_PASSWORD_RE: /./,
}));
vi.mock('../../../../hooks/useWhiteBag', () => ({useWhiteBag: () => ({count: 0})}));
vi.mock('../../../../hooks/useWhiteFavourites', () => ({useWhiteFavourites: () => ({count: 0})}));
vi.mock('../../../../lib/siteEvents', () => ({trackSiteEvent: vi.fn()}));
vi.mock('next/navigation', () => ({usePathname: () => '/en/account', useRouter: () => ({refresh: vi.fn()})}));

const target = '/analytics/ozon/rnp?period=month&sku=42#daily';
let replace: ReturnType<typeof vi.fn>;
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  auth.state = {user: null, ready: true, authError: false, logoutError: false, isLoggingOut: false};
  auth.retry.mockClear();
  for (const operation of [auth.login, auth.register]) operation.mockImplementation(async () => {
    auth.state.user = buyer;
    return {ok: true};
  });
  vi.stubGlobal('matchMedia', vi.fn(() => ({matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn()})));
  replace = vi.fn(); assign = vi.fn();
  const nativeWindow = window;
  const location = {href: 'https://reinas.team/en/account', origin: 'https://reinas.team', search: `?next=${encodeURIComponent(target)}`, replace, assign};
  vi.stubGlobal('window', new Proxy(nativeWindow, {
    get(actual, key) {
      if (key === 'location') return location;
      if (key === 'open') return () => null;
      const value = Reflect.get(actual, key, actual);
      return typeof value === 'function' ? value.bind(actual) : value;
    },
  }));
});
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();});

function page() {
  return render(<NextIntlClientProvider locale="en" messages={messages as never}>
    <WhiteAccountShowcase locale="en" />
  </NextIntlClientProvider>);
}

it.each([
  {flow: 'sign-in', next: target},
  {flow: 'sign-in', next: '/analytics?period=month#daily'},
  {flow: 'registration', next: target},
])('$flow waits for Analytics approval before returning to $next', async ({flow, next}) => {
  window.location.search = `?next=${encodeURIComponent(next)}`;
  let finish!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/analytics-access')
    ? new Promise<Response>(resolve => {finish = resolve;}) : new Response('{}', {status: 403})));
  page();
  if (flow === 'registration') await userEvent.click(screen.getByRole('tab', {name: 'Sign up'}));
  await userEvent.type(screen.getByLabelText('Email'), buyer.email);
  if (flow === 'registration') {
    await userEvent.click(screen.getByRole('button', {name: 'Send the code'}));
    await userEvent.type(await screen.findByLabelText('Code from the email'), '123456');
    await userEvent.type(screen.getByLabelText('First name'), 'Buyer');
    await userEvent.click(screen.getByRole('checkbox'));
  }
  await userEvent.type(screen.getByLabelText('Password'), 'Synthetic123');
  await userEvent.click(screen.getByRole('button', {name: flow === 'sign-in' ? 'Sign in' : 'Create account'}));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  expect(assign).not.toHaveBeenCalled();
  expect(replace).not.toHaveBeenCalled();
  await act(async () => finish(new Response(null, {status: 204})));
  expect(replace).toHaveBeenCalledExactlyOnceWith(next);
});

it('completed Telegram verification discards an earlier check and obtains fresh Analytics approval', async () => {
  auth.state.user = buyer;
  let verified = false;
  let checks = 0;
  let finishOld!: (response: Response) => void;
  let oldSignal: AbortSignal | undefined;
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith('/analytics-access')) {
      checks++;
      if (checks === 2) {
        oldSignal = options?.signal ?? undefined;
        return new Promise<Response>(resolve => {finishOld = resolve;});
      }
      return new Response(null, {status: verified ? 204 : 403});
    }
    if (url.endsWith('/telegram-link/status')) return Response.json({
      schema_version: 1, site_user_id: buyer.id, linked: true, verified,
      verified_until: verified ? new Date(Date.now() + 60_000).toISOString() : null,
    });
    if (url.endsWith('/telegram-link/challenge')) return Response.json({
      challenge_token: 'a'.repeat(43), deep_link: 'https://t.me/synthetic_bot?start=link_' + 'a'.repeat(43),
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    });
    throw new Error('Unexpected synthetic request');
  }));
  page();
  await userEvent.click(await screen.findByRole('button', {name: 'Confirm in Telegram'}));
  await screen.findByText('Finish in our bot, then return here. We’ll check the connection automatically.');
  expect(replace).not.toHaveBeenCalled();
  verified = true;
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 4000);
  await act(async () => window.dispatchEvent(new Event('focus')));
  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith(target));
  expect(checks).toBe(3);
  expect(oldSignal?.aborted).toBe(true);
  await act(async () => finishOld(new Response(null, {status: 403})));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(assign).not.toHaveBeenCalled();
});
