import React, { createRef, type ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LoadingLink, { __resetPrefetchCacheForTests } from '../LoadingLink';
import { PageLoadingProvider } from '../PageLoadingProvider';

vi.mock('next-intl', () => ({ useTranslations: () => () => 'Loading...' }));
const routerState = vi.hoisted(() => ({
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: undefined as ((href: string) => void) | undefined,
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => routerState.router }));

vi.mock('next/link', async () => {
  const React = await import('react');
  // The adapter receives Next's accepted-navigation event, not a raw browser click.
  return { useLinkStatus: () => ({ pending: false }), default: React.forwardRef<HTMLAnchorElement, Record<string, any>>(
    function Link({ onNavigate, onClick, children, href, prefetch, ...props }, ref) {
      void prefetch;
      return <a {...props} ref={ref} href={typeof href === 'string' ? href : href.pathname} onClick={(event) => {
        onClick?.(event);
        const canceled = event.defaultPrevented;
        event.preventDefault();
        if (!canceled && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.currentTarget.hasAttribute('download') && (!props.target || props.target === '_self')) {
          onNavigate?.({ preventDefault() {} });
        }
      }}>{children}</a>;
    },
  ) };
});

const bar = () => document.querySelector('[data-page-loading]');
beforeEach(() => {
  window.history.replaceState({}, '', '/ru');
  routerState.router.push = vi.fn();
  routerState.router.replace = vi.fn();
  routerState.router.prefetch = vi.fn();
  __resetPrefetchCacheForTests();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LoadingLink', () => {
  it('preserves ref, href, onClick and onNavigate and starts an accepted internal transition', async () => {
    const ref = createRef<HTMLAnchorElement>();
    const click = vi.fn();
    const navigate = vi.fn();
    render(<PageLoadingProvider><LoadingLink href="/ru/account" ref={ref} onClick={click} onNavigate={navigate}>Account</LoadingLink></PageLoadingProvider>);
    expect(ref.current).toBe(screen.getByRole('link'));
    expect(ref.current).toHaveAttribute('href', '/ru/account');
    fireEvent.click(ref.current!);
    expect(click).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledOnce();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    await act(async () => { await Promise.resolve(); });
    expect(bar()).toHaveAttribute('data-state', 'loading');
  });

  it('honors onNavigate cancellation without starting progress', () => {
    render(<PageLoadingProvider><LoadingLink href="/ru/account" onNavigate={(event) => event.preventDefault()}>Account</LoadingLink></PageLoadingProvider>);
    fireEvent.click(screen.getByRole('link'));
    expect(bar()).toBeNull();
  });

  it.each(['/ru#details', '/ru', 'https://example.com/account', 'mailto:owner@example.com'])('does not track non-page href %s', (href) => {
    render(<PageLoadingProvider><LoadingLink href={href}>Destination</LoadingLink></PageLoadingProvider>);
    fireEvent.click(screen.getByRole('link'));
    expect(bar()).toBeNull();
  });

  it.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }])('does not turn modified clicks into navigations %j', (modifiers) => {
    render(<PageLoadingProvider><LoadingLink href="/ru/account">Account</LoadingLink></PageLoadingProvider>);
    fireEvent.click(screen.getByRole('link'), modifiers);
    expect(bar()).toBeNull();
  });

  it('preserves caller click cancellation and download behavior', () => {
    const view = render(<PageLoadingProvider><LoadingLink href="/ru/account" onClick={(event) => event.preventDefault()}>Account</LoadingLink></PageLoadingProvider>);
    fireEvent.click(screen.getByRole('link'));
    expect(bar()).toBeNull();
    view.rerender(<PageLoadingProvider><LoadingLink href="/ru/file" download>Download</LoadingLink></PageLoadingProvider>);
    fireEvent.click(screen.getByRole('link'));
    expect(screen.getByRole('link')).toHaveAttribute('download');
    expect(bar()).toBeNull();
  });

  it('prefetches storefront routes on pointerEnter and focus with 30s TTL deduplication', () => {
    vi.useFakeTimers();
    const onPointerEnter = vi.fn();
    const onFocus = vi.fn();
    render(
      <PageLoadingProvider>
        <LoadingLink href="/ru/shop" onPointerEnter={onPointerEnter} onFocus={onFocus}>Shop</LoadingLink>
      </PageLoadingProvider>,
    );
    const link = screen.getByRole('link');
    fireEvent.pointerEnter(link);
    fireEvent.focus(link);
    expect(onPointerEnter).toHaveBeenCalledOnce();
    expect(onFocus).toHaveBeenCalledOnce();
    expect(routerState.router.prefetch).toHaveBeenCalledTimes(1);
    expect(routerState.router.prefetch).toHaveBeenCalledWith('/ru/shop');

    vi.advanceTimersByTime(29_999);
    fireEvent.pointerEnter(link);
    expect(routerState.router.prefetch).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    fireEvent.focus(link);
    expect(routerState.router.prefetch).toHaveBeenCalledTimes(2);
  });

  it('evicts the oldest cached prefetch entry when exceeding 64 entries', () => {
    vi.useFakeTimers();
    const routes = Array.from({ length: 65 }, (_, index) => `/ru/product/item-${index}`);
    render(
      <PageLoadingProvider>
        {routes.map((route, index) => (
          <LoadingLink key={route} href={route}>{`Item ${index}`}</LoadingLink>
        ))}
      </PageLoadingProvider>,
    );

    const links = screen.getAllByRole('link');
    links.forEach((link) => fireEvent.pointerEnter(link));
    expect(routerState.router.prefetch).toHaveBeenCalledTimes(65);

    // Entry 1 is still cached; entry 0 was evicted by entry 64.
    fireEvent.pointerEnter(links[1]!);
    expect(routerState.router.prefetch).toHaveBeenCalledTimes(65);

    fireEvent.pointerEnter(links[0]!);
    expect(routerState.router.prefetch).toHaveBeenCalledTimes(66);
    expect(routerState.router.prefetch).toHaveBeenLastCalledWith('/ru/product/item-0');
  });

  it('serializes UrlObject queries for intent prefetch', () => {
    render(
      <PageLoadingProvider>
        <LoadingLink href={{ pathname: '/ru/shop', query: { cat: 'dresses' } }}>Dresses</LoadingLink>
      </PageLoadingProvider>,
    );
    fireEvent.pointerEnter(screen.getByRole('link'));
    expect(routerState.router.prefetch).toHaveBeenCalledWith('/ru/shop?cat=dresses');
  });

  it.each<readonly [string, Omit<ComponentProps<typeof LoadingLink>, 'children'>]>([
    ['prefetch disabled', { href: '/ru/shop', prefetch: false }],
    ['admin route', { href: '/ru/admin' }],
    ['external url', { href: 'https://example.com/ru/shop' }],
    ['hash-only link', { href: '/ru#details' }],
    ['same route', { href: '/ru' }],
    ['download link', { href: '/ru/file', download: true }],
    ['new tab link', { href: '/ru/shop', target: '_blank' }],
    ['external UrlObject', { href: { pathname: '/ru/shop', protocol: 'https:', host: 'example.com' } }],
  ])('skips intent prefetch for %s', (_label, props) => {
    render(
      <PageLoadingProvider>
        <LoadingLink {...props}>Skip</LoadingLink>
      </PageLoadingProvider>,
    );
    const link = screen.getByRole('link');
    fireEvent.pointerEnter(link);
    fireEvent.focus(link);
    expect(routerState.router.prefetch).not.toHaveBeenCalled();
  });

  it('ignores missing or throwing router.prefetch without breaking event handlers', () => {
    const onPointerEnter = vi.fn();
    routerState.router.prefetch = undefined;
    const view = render(
      <PageLoadingProvider>
        <LoadingLink href="/ru/shop" onPointerEnter={onPointerEnter}>Shop</LoadingLink>
      </PageLoadingProvider>,
    );
    expect(() => fireEvent.pointerEnter(screen.getByRole('link'))).not.toThrow();
    expect(onPointerEnter).toHaveBeenCalledOnce();

    routerState.router.prefetch = vi.fn(() => { throw new Error('Network error'); });
    view.rerender(
      <PageLoadingProvider>
        <LoadingLink href="/ru/sets" onPointerEnter={onPointerEnter}>Sets</LoadingLink>
      </PageLoadingProvider>,
    );
    expect(() => fireEvent.pointerEnter(screen.getByRole('link'))).not.toThrow();
    expect(onPointerEnter).toHaveBeenCalledTimes(2);
    expect(routerState.router.prefetch).toHaveBeenCalledWith('/ru/sets');
  });
});
