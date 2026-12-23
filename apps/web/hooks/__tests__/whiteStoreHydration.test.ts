import {createElement} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, render, renderHook} from '@testing-library/react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';

vi.mock('../../lib/siteEvents', () => ({trackSiteEvent: vi.fn()}));

import {
  __resetWhiteBagForTests,
  useWhiteBag,
  type WhiteBagItem,
} from '../useWhiteBag';
import {
  __resetWhiteFavouritesForTests,
  useWhiteFavourites,
} from '../useWhiteFavourites';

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

Object.defineProperty(globalThis, 'localStorage', {
  value: mockLocalStorage,
  configurable: true,
  writable: true,
});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {
    value: mockLocalStorage,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  __resetWhiteBagForTests();
  __resetWhiteFavouritesForTests();
  localStorage.clear();
});

afterEach(() => {
  __resetWhiteBagForTests();
  __resetWhiteFavouritesForTests();
  localStorage.clear();
});

describe('white store zero-flash hydration', () => {
  it('hydrates useWhiteBag asynchronously on first mount and synchronously on subsequent mounts', () => {
    const stored: WhiteBagItem[] = [
      {
        id: '1-M-Black',
        key: 1,
        en: 'Silk Column Dress',
        ru: 'Шёлковое платье-колонна',
        price: 24500,
        size: 'M',
        colorEn: 'Black',
        colorRu: 'Чёрный',
        qty: 2,
      },
    ];
    localStorage.setItem('wv-bag', JSON.stringify(stored));

    const firstRenders: Array<{ready: boolean; count: number; items: readonly WhiteBagItem[]}> = [];
    const first = renderHook(() => {
      const state = useWhiteBag();
      firstRenders.push({ready: state.ready, count: state.count, items: state.items});
      return state;
    });

    expect(firstRenders[0]).toEqual({ready: false, count: 0, items: []});
    expect(first.result.current.ready).toBe(true);
    expect(first.result.current.count).toBe(2);
    expect(first.result.current.items).toHaveLength(1);
    first.unmount();

    const secondRenders: Array<{ready: boolean; count: number; items: readonly WhiteBagItem[]}> = [];
    const second = renderHook(() => {
      const state = useWhiteBag();
      secondRenders.push({ready: state.ready, count: state.count, items: state.items});
      return state;
    });

    expect(secondRenders[0].ready).toBe(true);
    expect(secondRenders[0].count).toBe(2);
    expect(secondRenders[0].items).toHaveLength(1);
    expect(secondRenders[0].items[0]).toMatchObject({id: '1-M-Black', key: 1, qty: 2});
    second.unmount();
  });

  it('hydrates useWhiteFavourites asynchronously on first mount and synchronously on subsequent mounts', () => {
    localStorage.setItem('wv-favourites', JSON.stringify([10, 42]));

    const firstRenders: Array<{ready: boolean; count: number; keys: readonly number[]}> = [];
    const first = renderHook(() => {
      const state = useWhiteFavourites();
      firstRenders.push({ready: state.ready, count: state.count, keys: state.keys});
      return state;
    });

    expect(firstRenders[0]).toEqual({ready: false, count: 0, keys: []});
    expect(first.result.current.ready).toBe(true);
    expect(first.result.current.count).toBe(2);
    expect(first.result.current.keys).toEqual([10, 42]);
    first.unmount();

    const secondRenders: Array<{ready: boolean; count: number; keys: readonly number[]}> = [];
    const second = renderHook(() => {
      const state = useWhiteFavourites();
      secondRenders.push({ready: state.ready, count: state.count, keys: state.keys});
      return state;
    });

    expect(secondRenders[0].ready).toBe(true);
    expect(secondRenders[0].count).toBe(2);
    expect(secondRenders[0].keys).toEqual([10, 42]);
    second.unmount();
  });

  it('hydrates a streamed Suspense boundary without React #418 mismatch after stores hydrate', async () => {
    const stored: WhiteBagItem[] = [
      {
        id: '1-M-Black',
        key: 1,
        en: 'Silk Column Dress',
        ru: 'Шёлковое платье-колонна',
        price: 24500,
        size: 'M',
        colorEn: 'Black',
        colorRu: 'Чёрный',
        qty: 1,
      },
    ];
    localStorage.setItem('wv-bag', JSON.stringify(stored));
    localStorage.setItem('wv-favourites', JSON.stringify([42]));

    function Probe() {
      const bag = useWhiteBag();
      const favs = useWhiteFavourites();
      return createElement(
        'div',
        {'data-testid': 'probe'},
        `bag:${String(bag.ready)}:${bag.count}|favs:${String(favs.ready)}:${favs.count}`,
      );
    }

    function ChromeProbe() {
      const bag = useWhiteBag();
      const favs = useWhiteFavourites();
      return createElement(
        'div',
        null,
        `${String(bag.ready)}:${bag.count}:${String(favs.ready)}:${favs.count}`,
      );
    }

    const html = renderToString(createElement(Probe));
    expect(html).toContain('bag:false:0|favs:false:0');

    // Simulate (shop)/layout.tsx WhiteChrome hydrating ahead of a streamed <Suspense> boundary.
    const chrome = render(createElement(ChromeProbe));
    expect(chrome.container.textContent).toBe('true:1:true:1');

    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);

    const onRecoverableError = vi.fn();
    let root!: ReturnType<typeof hydrateRoot>;
    try {
      await act(async () => {
        root = hydrateRoot(container, createElement(Probe), {onRecoverableError});
      });

      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(container.textContent).toBe('bag:true:1|favs:true:1');
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
      chrome.unmount();
    }
  });
});
