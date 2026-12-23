'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {toSearchItem, type WhiteSearchItem} from '../../lib/catalogue/search';
import type {WhiteProduct} from '../../lib/catalogue/types';
import WhiteSearchDrawer from './WhiteSearchDrawer';

export interface WhiteSearchContextValue {
  open: boolean;
  openSearch: (initialQuery?: string) => void;
  closeSearch: () => void;
  seedSearchProducts: (
    products: readonly WhiteProduct[],
    searchMetaByKey?: Readonly<Record<number, string>>,
  ) => void;
  isProviderMounted: boolean;
}

export type SearchIndexStatus = 'idle' | 'loading' | 'ready' | 'error';

const DEFAULT_CONTEXT: WhiteSearchContextValue = {
  open: false,
  openSearch: () => {},
  closeSearch: () => {},
  seedSearchProducts: () => {},
  isProviderMounted: false,
};

const WhiteSearchContext = createContext<WhiteSearchContextValue>(DEFAULT_CONTEXT);

let cachedItems: WhiteSearchItem[] | null = null;
let cachedHasFullIndex = false;
let inFlightPromise: Promise<WhiteSearchItem[]> | null = null;

function hasActiveOtherModal(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.documentElement.dataset.drawerOpen === '1') return true;
  return Boolean(
    document.querySelector(
      '[role="dialog"][aria-modal="true"]:not([aria-hidden="true"]):not([data-search-dialog="1"])',
    ),
  );
}

export function __resetSearchIndexCacheForTests(): void {
  cachedItems = null;
  cachedHasFullIndex = false;
  inFlightPromise = null;
}

async function fetchSearchIndex(): Promise<WhiteSearchItem[]> {
  if (cachedItems !== null) return cachedItems;
  if (inFlightPromise !== null) return inFlightPromise;
  const promise = (async () => {
    const res = await fetch('/search-index');
    if (!res.ok) {
      throw new Error(`Search index request failed: ${res.status}`);
    }
    const payload = (await res.json()) as {items?: unknown};
    if (!Array.isArray(payload?.items)) {
      throw new Error('Malformed search index payload');
    }
    if (!cachedHasFullIndex) {
      cachedItems = payload.items as WhiteSearchItem[];
      cachedHasFullIndex = true;
    }
    return cachedItems ?? (payload.items as WhiteSearchItem[]);
  })();
  inFlightPromise = promise;
  try {
    return await promise;
  } finally {
    if (inFlightPromise === promise) {
      inFlightPromise = null;
    }
  }
}

export function WhiteSearchProvider({
  locale,
  children,
}: {
  locale: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<WhiteSearchItem[]>(() => cachedItems ?? []);
  const [status, setStatus] = useState<SearchIndexStatus>(() => (cachedItems !== null ? 'ready' : 'idle'));

  const openRef = useRef(open);
  openRef.current = open;
  const mountedRef = useRef(true);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closedByKeyboardRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadIndex = useCallback(async () => {
    if (cachedItems !== null) {
      if (mountedRef.current) {
        setItems(cachedItems);
        setStatus('ready');
      }
      return;
    }
    if (mountedRef.current) {
      setStatus('loading');
    }
    try {
      const loaded = await fetchSearchIndex();
      if (!mountedRef.current) return;
      setItems(loaded);
      setStatus('ready');
    } catch {
      if (!mountedRef.current) return;
      if (cachedItems !== null) {
        setItems(cachedItems);
        setStatus('ready');
      } else {
        setStatus('error');
      }
    }
  }, []);

  const openSearch = useCallback(
    (initialQuery?: string) => {
      if (!openRef.current && typeof document !== 'undefined') {
        previousFocusRef.current = document.activeElement as HTMLElement | null;
      }
      if (typeof initialQuery === 'string') {
        setQuery(initialQuery);
      }
      closedByKeyboardRef.current = false;
      setOpen(true);
      void loadIndex();
    },
    [loadIndex],
  );

  const closeSearch = useCallback((byKeyboard = false) => {
    closedByKeyboardRef.current = byKeyboard;
    setOpen(false);
  }, []);

  const publicCloseSearch = useCallback(() => {
    closeSearch(false);
  }, [closeSearch]);

  const seedSearchProducts = useCallback(
    (
      products: readonly WhiteProduct[],
      searchMetaByKey?: Readonly<Record<number, string>>,
    ) => {
      if (!products.length) return;
      if (cachedHasFullIndex && cachedItems !== null) {
        if (mountedRef.current) {
          setItems(cachedItems);
          setStatus('ready');
        }
        return;
      }
      const mapped = products.map((product) => {
        const base = toSearchItem(product);
        const extraMeta = searchMetaByKey?.[product.key]?.trim();
        const searchText = extraMeta
          ? [base.searchText, extraMeta].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
          : base.searchText;
        return {...base, searchText};
      });
      cachedItems = mapped;
      if (mountedRef.current) {
        setItems(mapped);
        setStatus('ready');
      }
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (!openRef.current && hasActiveOtherModal()) return;
        e.preventDefault();
        if (openRef.current) {
          closeSearch(true);
        } else {
          openSearch();
        }
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (openRef.current) return;
        const active = document.activeElement as HTMLElement | null;
        if (active) {
          const tag = active.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
            return;
          }
        }
        if (hasActiveOtherModal()) return;
        e.preventDefault();
        openSearch();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [openSearch, closeSearch]);

  const contextValue = useMemo<WhiteSearchContextValue>(
    () => ({
      open,
      openSearch,
      closeSearch: publicCloseSearch,
      seedSearchProducts,
      isProviderMounted: true,
    }),
    [open, openSearch, publicCloseSearch, seedSearchProducts],
  );

  return (
    <WhiteSearchContext.Provider value={contextValue}>
      {children}
      <WhiteSearchDrawer
        locale={locale}
        open={open}
        query={query}
        onQueryChange={setQuery}
        items={items}
        status={status}
        onRetry={() => {
          void loadIndex();
        }}
        onClose={closeSearch}
        previousFocusRef={previousFocusRef}
        closedByKeyboardRef={closedByKeyboardRef}
      />
    </WhiteSearchContext.Provider>
  );
}

export function useWhiteSearch(): WhiteSearchContextValue {
  return useContext(WhiteSearchContext);
}
