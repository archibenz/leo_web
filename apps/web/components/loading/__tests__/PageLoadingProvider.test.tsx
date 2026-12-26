import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageContentReady, PageLoadingError, PageLoadingProvider, usePageLoading } from '../PageLoadingProvider';
import { useLoadingRouter } from '../useLoadingRouter';
import ShopTemplate from '../../../app/[locale]/(shop)/template';

vi.mock('next-intl', () => ({ useTranslations: () => () => 'Загрузка...' }));
const navigation = vi.hoisted(() => ({
  pathname: '/ru', search: '',
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
  useRouter: () => navigation.router,
}));

function Pending({ pending }: { pending: boolean }) { usePageLoading(pending); return <div>Content</div>; }
function Controls() {
  const router = useLoadingRouter();
  return (
    <>
      <button onClick={() => router.push('/ru/account')}>Navigate</button>
      <button onClick={() => router.push('/ru/product/silk-dress')}>To Product</button>
      <button onClick={() => router.push('/ru/shop')}>To Shop</button>
      <button onClick={() => router.push('/ru/shop?cat=dresses')}>Filter Shop</button>
      <button onClick={() => router.push('/ru/admin')}>To Admin</button>
      <button onClick={() => router.refresh()}>Refresh</button>
    </>
  );
}
function View({ pending = false, version = 0, ready = true, error = false }) {
  return <PageLoadingProvider><Controls />{error ? <><PageLoadingError /><div>Could not load</div></> : ready ? <PageContentReady><Pending key={version} pending={pending} /></PageContentReady> : null}</PageLoadingProvider>;
}
const bar = () => document.querySelector('[data-page-loading]');
async function flush() { await act(async () => { await Promise.resolve(); }); }

const originalStartViewTransition = (document as Document & { startViewTransition?: unknown }).startViewTransition;
const originalMatchMedia = window.matchMedia;

function setStartViewTransition(impl: unknown) {
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    writable: true,
    value: impl,
  });
}

function restoreStartViewTransition() {
  if (originalStartViewTransition === undefined) {
    delete (document as { startViewTransition?: unknown }).startViewTransition;
  } else {
    setStartViewTransition(originalStartViewTransition);
  }
}

function setReducedMotion(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  navigation.pathname = '/ru';
  navigation.search = '';
  vi.clearAllMocks();
  window.history.replaceState({}, '', '/ru');
  delete document.documentElement.dataset.navDirection;
  delete document.documentElement.dataset.vtActive;
  delete document.documentElement.dataset.drawerOpen;
  restoreStartViewTransition();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete document.documentElement.dataset.navDirection;
  delete document.documentElement.dataset.vtActive;
  delete document.documentElement.dataset.drawerOpen;
  restoreStartViewTransition();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

describe('PageLoadingProvider', () => {
  it('preserves router argument arity and optional navigation settings', () => {
    const { result } = renderHook(() => useLoadingRouter());
    result.current.push('/ru/account');
    expect(navigation.router.push).toHaveBeenLastCalledWith('/ru/account');
    result.current.replace('/ru/account');
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/ru/account');
    result.current.push('/ru/account', { scroll: false });
    expect(navigation.router.push).toHaveBeenLastCalledWith('/ru/account', { scroll: false });
    result.current.replace('/ru/account', { scroll: true });
    expect(navigation.router.replace).toHaveBeenLastCalledWith('/ru/account', { scroll: true });
    expect(result.current.prefetch).toBe(navigation.router.prefetch);
  });

  it('waits for committed content after navigation and for destination data', async () => {
    const view = render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    expect(bar()).toHaveAttribute('data-state', 'loading');
    expect(screen.getByRole('status')).toHaveTextContent('Загрузка...');
    navigation.pathname = '/ru/account';
    window.history.replaceState({}, '', '/ru/account');
    view.rerender(<View ready={false} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    view.rerender(<View pending />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    view.rerender(<View pending={false} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'complete');
  });

  it('tracks same-page fetching without requiring a provider at every call site', async () => {
    const view = render(<View pending />);
    expect(bar()).toHaveAttribute('data-state', 'loading');
    view.rerender(<View pending={false} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'complete');
    cleanup();
    expect(() => render(<Pending pending />)).not.toThrow();
  });

  it('finishes a redirect even when the initiating component unmounts', async () => {
    function RedirectView() {
      const [destination, setDestination] = React.useState(false);
      navigation.router.push.mockImplementation(() => {
        navigation.pathname = '/ru/login';
        window.history.replaceState({}, '', '/ru/login');
        setDestination(true);
      });
      return <PageLoadingProvider>{!destination && <Controls />}<PageContentReady><div>{destination ? 'Login' : 'Home'}</div></PageContentReady></PageLoadingProvider>;
    }
    render(<RedirectView />);
    fireEvent.click(screen.getByText('Navigate'));
    await flush();
    expect(screen.getByText('Login')).toBeVisible();
    expect(bar()).toHaveAttribute('data-state', 'complete');
    navigation.router.push.mockReset();
  });

  it('does not count provider state rerenders as refreshed content', async () => {
    const view = render(<View />);
    fireEvent.click(screen.getByText('Refresh'));
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    view.rerender(<View version={1} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'complete');
  });

  it('handles query-only browser history transitions', async () => {
    const view = render(<View />);
    window.history.pushState({}, '', '/ru?page=2');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(bar()).toHaveAttribute('data-state', 'loading');
    navigation.search = 'page=2';
    view.rerender(<View version={2} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'complete');
  });

  it('query URL updates do not mark unchanged server children ready', async () => {
    const staleContent = <div>Page one</div>;
    const view = render(<PageLoadingProvider><PageContentReady>{staleContent}</PageContentReady></PageLoadingProvider>);
    window.history.pushState({}, '', '/ru?page=2');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    navigation.search = 'page=2';
    view.rerender(<PageLoadingProvider><PageContentReady>{staleContent}</PageContentReady></PageLoadingProvider>);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    view.rerender(<PageLoadingProvider><PageContentReady><div>Page two</div></PageContentReady></PageLoadingProvider>);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'complete');
  });

  it('does not start for hash-only browser history changes', () => {
    render(<View />);
    window.history.pushState({}, '', '/ru#details');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(bar()).toBeNull();
  });

  it('a stalled transition expires without falsely filling to 100%', async () => {
    vi.useFakeTimers();
    render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    await act(async () => { vi.advanceTimersByTime(45_000); });
    expect(bar()).toHaveAttribute('data-state', 'aborted');
    expect(bar()).not.toHaveAttribute('data-state', 'complete');
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(bar()).toBeNull();
  });

  it('explicit route error aborts without reporting successful completion', async () => {
    const view = render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    view.rerender(<View error />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'aborted');
    expect(screen.getByText('Could not load')).toBeVisible();
  });

  it('unmounting old-route data does not complete a newer destination', async () => {
    const view = render(<View pending />);
    fireEvent.click(screen.getByText('Navigate'));
    view.rerender(<View ready={false} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    window.history.replaceState({}, '', '/ru/account');
    navigation.pathname = '/ru/account';
    view.rerender(<View pending />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'loading');
    view.rerender(<View pending={false} />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'complete');
  });

  it('unmounting a pending lease on error cannot resurrect a completed bar', async () => {
    const view = render(<View pending />);
    view.rerender(<View error />);
    await flush();
    expect(bar()).toHaveAttribute('data-state', 'aborted');
  });

  it('activates View Transition with direction and clears attributes when finished', async () => {
    let resolveFinished!: () => void;
    let updatePromise: void | Promise<void> = undefined;
    const skipTransition = vi.fn();
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      updatePromise = cb();
      return {
        finished: new Promise<void>((resolve) => {
          resolveFinished = resolve;
        }),
        skipTransition,
      };
    });
    setStartViewTransition(startViewTransition);

    const view = render(<View />);
    fireEvent.click(screen.getByText('Navigate'));

    expect(startViewTransition).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.navDirection).toBe('forward');
    expect(document.documentElement.dataset.vtActive).toBe('1');
    expect(bar()).toHaveAttribute('data-state', 'loading');

    navigation.pathname = '/ru/account';
    window.history.replaceState({}, '', '/ru/account');
    view.rerender(<View version={1} />);
    await flush();
    await act(async () => { await updatePromise; });

    expect(bar()).toHaveAttribute('data-state', 'complete');
    expect(skipTransition).not.toHaveBeenCalled();

    await act(async () => {
      resolveFinished();
      await Promise.resolve();
    });

    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it('sets drill-in and drill-back directions for product routes', async () => {
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => ({
      finished: Promise.resolve(cb()),
      skipTransition: vi.fn(),
    }));
    setStartViewTransition(startViewTransition);
    navigation.pathname = '/ru/shop';
    window.history.replaceState({}, '', '/ru/shop');

    const view = render(<View />);
    fireEvent.click(screen.getByText('To Product'));
    expect(document.documentElement.dataset.navDirection).toBe('drill-in');
    navigation.pathname = '/ru/product/silk-dress';
    window.history.replaceState({}, '', '/ru/product/silk-dress');
    view.rerender(<View version={1} />);
    await flush();

    fireEvent.click(screen.getByText('To Shop'));
    expect(document.documentElement.dataset.navDirection).toBe('drill-back');
    expect(startViewTransition).toHaveBeenCalledTimes(2);
  });

  it('skips View Transition on query-only navigation and clears direction after 520ms', async () => {
    vi.useFakeTimers();
    const startViewTransition = vi.fn();
    setStartViewTransition(startViewTransition);
    navigation.pathname = '/ru/shop';
    window.history.replaceState({}, '', '/ru/shop');

    render(<View />);
    fireEvent.click(screen.getByText('Filter Shop'));

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(document.documentElement.dataset.navDirection).toBe('fade');
    expect(bar()).toHaveAttribute('data-state', 'loading');

    await act(async () => { vi.advanceTimersByTime(420); });
    expect(document.documentElement.dataset.navDirection).toBe('fade');
    await act(async () => { vi.advanceTimersByTime(99); });
    expect(document.documentElement.dataset.navDirection).toBe('fade');
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it('skips View Transition for admin routes, reduced motion, and open drawers', () => {
    const startViewTransition = vi.fn();
    setStartViewTransition(startViewTransition);

    const view = render(<View />);
    fireEvent.click(screen.getByText('To Admin'));
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.navDirection).toBe('fade');

    setReducedMotion(true);
    fireEvent.click(screen.getByText('Navigate'));
    expect(startViewTransition).not.toHaveBeenCalled();

    setReducedMotion(false);
    document.documentElement.dataset.drawerOpen = '1';
    fireEvent.click(screen.getByText('To Shop'));
    expect(startViewTransition).not.toHaveBeenCalled();

    view.unmount();
  });

  it('caps View Transition at 420ms without aborting the loading indicator', async () => {
    vi.useFakeTimers();
    let updatePromise: void | Promise<void> = undefined;
    let updateResolved = false;
    const skipTransition = vi.fn();
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      updatePromise = Promise.resolve(cb()).then(() => { updateResolved = true; });
      return {
        finished: new Promise<void>(() => {}),
        skipTransition,
      };
    });
    setStartViewTransition(startViewTransition);

    render(<View />);
    fireEvent.click(screen.getByText('Navigate'));

    expect(document.documentElement.dataset.vtActive).toBe('1');
    await act(async () => { vi.advanceTimersByTime(419); });
    expect(skipTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.vtActive).toBe('1');

    await act(async () => {
      vi.advanceTimersByTime(1);
      await updatePromise;
    });

    expect(skipTransition).toHaveBeenCalledOnce();
    expect(updateResolved).toBe(true);
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(bar()).toHaveAttribute('data-state', 'loading');

    await act(async () => { vi.advanceTimersByTime(420); });
    expect(document.documentElement.dataset.navDirection).toBe('forward');
    await act(async () => { vi.advanceTimersByTime(99); });
    expect(document.documentElement.dataset.navDirection).toBe('forward');
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it('falls back gracefully if startViewTransition throws synchronously', () => {
    const startViewTransition = vi.fn(() => {
      throw new Error('Document hidden');
    });
    setStartViewTransition(startViewTransition);

    render(<View />);
    expect(() => fireEvent.click(screen.getByText('Navigate'))).not.toThrow();
    expect(navigation.router.push).toHaveBeenCalledWith('/ru/account');
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(document.documentElement.dataset.navDirection).toBe('forward');
    expect(bar()).toHaveAttribute('data-state', 'loading');
  });

  it('does not let an older finished transition clear a newer overlapping navigation', async () => {
    const resolvers: Array<() => void> = [];
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
        skipTransition: vi.fn(),
      };
    });
    setStartViewTransition(startViewTransition);

    render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    expect(document.documentElement.dataset.navDirection).toBe('forward');
    expect(document.documentElement.dataset.vtActive).toBe('1');

    navigation.pathname = '/ru/account';
    window.history.replaceState({}, '', '/ru/account');
    fireEvent.click(screen.getByText('To Shop'));
    expect(document.documentElement.dataset.navDirection).toBe('backward');
    expect(document.documentElement.dataset.vtActive).toBe('1');

    await act(async () => {
      resolvers[0]!();
      await Promise.resolve();
    });

    expect(document.documentElement.dataset.navDirection).toBe('backward');
    expect(document.documentElement.dataset.vtActive).toBe('1');

    await act(async () => {
      resolvers[1]!();
      await Promise.resolve();
    });

    expect(document.documentElement.dataset.navDirection).toBeUndefined();
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
  });

  it('handles rejected finished promises without unhandled rejection and clears attributes', async () => {
    let rejectFinished!: (reason?: unknown) => void;
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>((_, reject) => {
          rejectFinished = reject;
        }),
        skipTransition: vi.fn(),
      };
    });
    setStartViewTransition(startViewTransition);

    render(<View />);
    fireEvent.click(screen.getByText('Navigate'));

    await act(async () => {
      rejectFinished(new Error('AbortError'));
      await Promise.resolve();
    });

    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it('sets popstate direction without invoking startViewTransition and clears after 520ms', async () => {
    vi.useFakeTimers();
    const startViewTransition = vi.fn();
    setStartViewTransition(startViewTransition);
    navigation.pathname = '/ru/product/a';
    window.history.replaceState({}, '', '/ru/product/a');

    render(<View />);
    window.history.pushState({}, '', '/ru/product/b');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));

    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.navDirection).toBe('drill-back');
    expect(bar()).toHaveAttribute('data-state', 'loading');

    await act(async () => { vi.advanceTimersByTime(420); });
    expect(document.documentElement.dataset.navDirection).toBe('drill-back');
    await act(async () => { vi.advanceTimersByTime(99); });
    expect(document.documentElement.dataset.navDirection).toBe('drill-back');
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it('cleans up transition attributes and timers on unmount', () => {
    vi.useFakeTimers();
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>(() => {}),
        skipTransition: vi.fn(),
      };
    });
    setStartViewTransition(startViewTransition);

    const view = render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    expect(document.documentElement.dataset.vtActive).toBe('1');
    expect(document.documentElement.dataset.navDirection).toBe('forward');

    view.unmount();
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it('ShopTemplate omits .page-enter on initial mount, enables it on soft navigation, and suppresses it during an active VT even after data-vt-active clears', () => {
    const initial = render(
      <PageLoadingProvider>
        <ShopTemplate><div>Initial</div></ShopTemplate>
      </PageLoadingProvider>,
    );
    expect(initial.container.querySelector('.page-enter')).toBeNull();
    initial.unmount();

    const softNav = render(
      <PageLoadingProvider>
        <ShopTemplate><div>Soft navigation</div></ShopTemplate>
      </PageLoadingProvider>,
    );
    expect(softNav.container.querySelector('.page-enter')).not.toBeNull();
    softNav.unmount();

    document.documentElement.dataset.vtActive = '1';
    const duringVt = render(
      <PageLoadingProvider>
        <ShopTemplate><div>During VT</div></ShopTemplate>
      </PageLoadingProvider>,
    );
    expect(duringVt.container.querySelector('.page-enter')).toBeNull();

    act(() => {
      delete document.documentElement.dataset.vtActive;
    });
    duringVt.rerender(
      <PageLoadingProvider>
        <ShopTemplate><div>After VT</div></ShopTemplate>
      </PageLoadingProvider>,
    );
    expect(duringVt.container.querySelector('.page-enter')).toBeNull();
  });

  it('keeps data-nav-direction until DIRECTION_CLEAR_MS when VT cap skipTransition rejects vt.finished', async () => {
    vi.useFakeTimers();
    let rejectFinished!: (reason?: unknown) => void;
    const skipTransition = vi.fn(() => {
      rejectFinished(new DOMException('Skipped', 'AbortError'));
    });
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>((_, reject) => {
          rejectFinished = reject;
        }),
        skipTransition,
      };
    });
    setStartViewTransition(startViewTransition);

    render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    expect(document.documentElement.dataset.vtActive).toBe('1');
    expect(document.documentElement.dataset.navDirection).toBe('forward');

    await act(async () => {
      vi.advanceTimersByTime(420);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(skipTransition).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
    expect(document.documentElement.dataset.navDirection).toBe('forward');

    await act(async () => {
      vi.advanceTimersByTime(420);
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.navDirection).toBe('forward');

    await act(async () => {
      vi.advanceTimersByTime(99);
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.navDirection).toBe('forward');

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(document.documentElement.dataset.navDirection).toBeUndefined();
  });

  it.each([
    {label: 'non-VT admin navigation', button: 'To Admin'},
    {label: 'non-VT query navigation', button: 'Filter Shop'},
  ])('skips an in-flight VT when superseded by $label', ({button}) => {
    const skipTransition = vi.fn();
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>(() => {}),
        skipTransition,
      };
    });
    setStartViewTransition(startViewTransition);

    render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    expect(skipTransition).not.toHaveBeenCalled();

    if (button === 'Filter Shop') {
      window.history.replaceState({}, '', '/ru/shop');
    }
    fireEvent.click(screen.getByText(button));
    expect(skipTransition).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.vtActive).toBeUndefined();
  });

  it('skips an in-flight VT when superseded by popstate or unmount', () => {
    const skipForPop = vi.fn();
    const skipForUnmount = vi.fn();
    let skipImpl = skipForPop;
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>(() => {}),
        skipTransition: skipImpl,
      };
    });
    setStartViewTransition(startViewTransition);

    const view = render(<View />);
    fireEvent.click(screen.getByText('Navigate'));
    window.history.pushState({}, '', '/ru/account');
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(skipForPop).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.vtActive).toBeUndefined();

    skipImpl = skipForUnmount;
    fireEvent.click(screen.getByText('To Shop'));
    expect(skipForUnmount).not.toHaveBeenCalled();
    view.unmount();
    expect(skipForUnmount).toHaveBeenCalledOnce();
  });
});
