'use client';

import {useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition} from 'react';
import {PageContentReady, usePageLoading} from '@/components/loading/PageLoadingProvider';
import {PageSkeleton} from '@/components/loading/PageSkeleton';
import {useTranslations} from 'next-intl';
import WhiteProductCard from '../../WhiteProductCard';
import {INK, MUTED, HAIR} from '../../wv-palette';
import {whiteCatLabel, whitePriceRange} from '../../../../lib/catalogue/select';
import type {WhiteProduct as Item, WhiteCat as Cat} from '../../../../lib/catalogue/types';

// Variant 2 "White" — shop / catalog grid with filters + sort. Same portal
// technique as the landing/PDP. The catalogue arrives as a prop from the server
// page (one storefront request per render), so this client component never
// reaches for a data module of its own. Placeholder imagery (Higgsfield later).

type Sort = 'new' | 'asc' | 'desc';

export default function WhiteShopShowcase({locale, products, soldOutKeys = [], initialCat = 'all', initialQuery = '', initialSort = 'new', focusSearch = false}: {locale: string;
  products: Item[]; soldOutKeys?: number[]; initialCat?: Cat | 'all'; initialQuery?: string; initialSort?: Sort; focusSearch?: boolean}) {
  const ITEMS = products;
  const [cat, setCat] = useState<Cat | 'all'>(initialCat);
  const [sort, setSort] = useState<Sort>(initialSort);
  const soldOutSet = useMemo(() => new Set(soldOutKeys), [soldOutKeys]);
  const [query, setQuery] = useState(initialQuery);
  const [searchOpen, setSearchOpen] = useState(Boolean(focusSearch) || Boolean(initialQuery));
  const [filterPending, startFilterTransition] = useTransition();
  const deferredQuery = useDeferredValue(query);
  const resultsPending = filterPending || query !== deferredQuery;
  usePageLoading(resultsPending);

  // Client navigations (the drawer links) re-render this page with new
  // searchParams but never remount it — the filters must follow the URL.
  useLayoutEffect(() => {
    setCat(initialCat);
  }, [initialCat]);
  useLayoutEffect(() => {
    setQuery(initialQuery);
    if (initialQuery) setSearchOpen(true);
  }, [initialQuery]);
  useLayoutEffect(() => {
    setSort(initialSort);
  }, [initialSort]);
  const searchRef = useRef<HTMLInputElement>(null);
  const t = useTranslations('white.shop');

  // Deep-link intent (?focus=search, e.g. from the landing "Search" link):
  // focus the field once it has painted.
  useEffect(() => {
    if (focusSearch) setSearchOpen(true);
  }, [focusSearch]);
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen, focusSearch]);

  // Keep the URL in sync with the active filters so a view can be shared or
  // bookmarked (history.replaceState — no navigation, no reload).
  const syncParam = (key: string, val: string | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (val) url.searchParams.set(key, val);
    else url.searchParams.delete(key);
    window.history.replaceState(null, '', url);
  };
  const pickCat = (c: Cat | 'all') => {
    startFilterTransition(() => {
      setCat(c);
      syncParam('cat', c === 'all' ? null : c);
    });
  };
  const pickQuery = (q: string) => {
    setQuery(q);
    syncParam('q', q.trim() || null);
  };
  const pickSort = (s: Sort) => {
    startFilterTransition(() => {
      setSort(s);
      // 'new' is the default — keep it out of the URL so shared links stay clean.
      syncParam('sort', s === 'new' ? null : s);
    });
  };

  const hasFilters = cat !== 'all' || query.trim() !== '' || sort !== 'new';
  const clearFilters = () => {
    setQuery('');
    startFilterTransition(() => {
      setCat('all');
      setSort('new');
      if (typeof window !== 'undefined') window.history.replaceState(null, '', `/${locale}/shop`);
    });
  };

  // 'all' chip reads "All/Все"; real categories use the shared whiteCatLabel
  // (same source as the server-side title — no drift).
  const catLabel = (c: Cat | 'all') => (c === 'all' ? t('all') : whiteCatLabel(c, locale));

  const shown = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    let filtered = cat === 'all' ? ITEMS : ITEMS.filter((i) => i.cat === cat);
    // Free-text match against both locales so "dress" and "платье" both work.
    if (q) filtered = filtered.filter((i) => `${i.en} ${i.ru} ${whiteCatLabel(i.cat, 'en')} ${whiteCatLabel(i.cat, 'ru')}`.toLowerCase().includes(q));
    // Priceless preorder pieces have no place in a price order — they go last
    // whichever way the sort runs.
    // Sort on the same number the card prints — the cheapest colourway.
    const price = (i: Item) => whitePriceRange(i).min;
    const byPrice = (dir: 1 | -1) => (a: Item, b: Item) => {
      const pa = price(a);
      const pb = price(b);
      if (pa == null && pb == null) return 0;
      if (pa == null) return 1;
      if (pb == null) return -1;
      return (pa - pb) * dir;
    };
    if (sort === 'asc') return [...filtered].sort(byPrice(1));
    if (sort === 'desc') return [...filtered].sort(byPrice(-1));
    return filtered;
    // ITEMS is a prop now, not a module constant — leaving it out of the deps
    // would keep the grid on the catalogue of the first render.
  }, [ITEMS, cat, sort, deferredQuery]);

  // Keep the cues in sync with the scrollable mobile row and its content.
  const catRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState<'none' | 'right' | 'both' | 'left'>('none');
  const syncEdge = useCallback(() => {
    const el = catRef.current;
    if (!el) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    const position = Math.max(0, Math.min(max, el.scrollLeft));
    const wraps = getComputedStyle(el).flexWrap !== 'nowrap';
    const canLeft = !wraps && position > 1;
    const canRight = !wraps && max - position > 1;
    setEdge(canLeft && canRight ? 'both' : canRight ? 'right' : canLeft ? 'left' : 'none');
  }, []);
  useEffect(() => {
    syncEdge();
    // The Jost UI font loads after first paint; once it applies the chips widen
    // and may start to overflow, so re-measure when fonts settle (syncEdge no-ops
    // if the ref is gone, so it is safe after unmount).
    if (typeof document !== 'undefined' && document.fonts) document.fonts.ready.then(syncEdge);
    window.addEventListener('resize', syncEdge);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncEdge) : null;
    if (catRef.current && observer) {
      observer.observe(catRef.current);
      Array.from(catRef.current.children).forEach(child => observer.observe(child));
    }
    return () => { window.removeEventListener('resize', syncEdge); observer?.disconnect(); };
  }, [syncEdge, cat, shown.length, locale]);

  const cats: (Cat | 'all')[] = ['all', 'dresses', 'outerwear', 'knitwear', 'tailoring', 'skirts'];

  return (
    <PageContentReady>

      <main id="wv-main" tabIndex={-1} style={{outline: 'none'}} className="mx-auto max-w-[1400px] sm:px-10">
        {/* Title */}
        <div className="flex items-center justify-between gap-3 px-6 pt-6 pb-4 sm:items-baseline sm:px-0 sm:pt-12 sm:pb-6">
          <h1 className="font-display text-[28px] font-light tracking-tight sm:text-[44px]">{t('shop')}</h1>
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (searchOpen && query) pickQuery('');
                setSearchOpen(!searchOpen);
              }}
              aria-label={t('searchProducts')}
              aria-expanded={searchOpen}
              aria-controls="wv-shop-search-region"
              className="flex h-11 w-11 items-center justify-center transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-60 active:opacity-60 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 sm:hidden"
              style={{color: INK}}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M16.5 16.5 21 21" />
              </svg>
            </button>
          </span>
        </div>

        {/* Search — free-text filter by product name (en+ru). Hairline underline,
            square. On a phone it is revealed by the magnifier, and it opens by
            growing its own height rather than appearing at full size in one
            frame: grid-template-rows animates from 0fr to 1fr, which is the one
            way to transition to a height nobody has measured. Above sm it is
            always there, so the wrapper carries no animation at all. */}
        <div
          id="wv-shop-search-region"
          className="wv-reveal wv-shop-search px-6 sm:!h-auto sm:px-0"
          data-open={searchOpen ? 'true' : 'false'}
        >
        <div className="overflow-hidden">
          <div className="pb-5 sm:pb-6">
          <label htmlFor="wv-shop-search" className="sr-only">{t('searchProducts')}</label>
          <div className="relative">
            {/* placeholder uses the MUTED token value (#776e64, 5.0:1 on #fff); the
                old #8c837a was 3.72:1 and failed WCAG AA — see wv-palette. */}
            <input
              ref={searchRef}
              id="wv-shop-search"
              type="search"
              value={query}
              onChange={(e) => pickQuery(e.target.value)}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              placeholder={t('searchCollection')}
              className="wv-field min-h-11 w-full border-b bg-transparent pb-2 pr-10 pt-3 text-[15px] outline-none placeholder:text-[var(--wv-muted)] [&::-webkit-search-cancel-button]:hidden"
              style={{color: INK}}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  pickQuery('');
                  searchRef.current?.focus();
                }}
                aria-label={t('clearSearch')}
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-[16px] leading-none transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-60 active:opacity-60 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
                style={{color: MUTED}}
              >
                ×
              </button>
            )}
          </div>
          </div>
        </div>
        </div>

        {/* Filter bar. Below sm the row wraps: sort was sharing the line with the
            categories and taking close to half the width, so the scrolling
            chips ran out
            of room and cut off mid-word well short of the screen edge — read as
            broken layout, not "scroll for more". Categories get the full first
            line instead, sort drops to its own line under it. sm and up is
            unchanged: one line, everything fits. */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-y px-6 py-2.5 sm:flex-nowrap sm:items-start sm:px-0 sm:py-4" style={{borderColor: HAIR}}>
          <div className="flex w-full min-w-0 items-center sm:w-auto sm:flex-1">
          <span aria-hidden="true" className="flex w-3 shrink-0 items-center sm:hidden" style={{color: MUTED}}>
            {(edge === 'left' || edge === 'both') && <svg focusable="false" width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M6 1 1 6l5 5" /></svg>}
          </span>
          <div
            ref={catRef}
            onScroll={syncEdge}
            className="-my-1 flex w-full min-w-0 gap-1 overflow-x-auto py-1 sm:w-auto sm:flex-1 sm:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {cats.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => pickCat(c)}
                aria-pressed={cat === c}
                className="inline-flex min-h-11 shrink-0 items-center pr-5 text-[12px] uppercase tracking-[0.16em] transition-[color,opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-75 active:opacity-65 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
                style={{color: cat === c ? INK : MUTED, fontWeight: cat === c ? 600 : 400}}
              >
                {catLabel(c)}
              </button>
            ))}
          </div>
          <span aria-hidden="true" className="flex w-3 shrink-0 items-center justify-end sm:hidden" style={{color: MUTED}}>
            {(edge === 'right' || edge === 'both') && <svg focusable="false" width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="m2 1 5 5-5 5" /></svg>}
          </span>
          </div>
          {/* A hairline between the categories and the sort — only meaningful
              once the row wrap above puts sort back on the same line as the
              chips (sm and up). Below sm they're stacked, and a lone vertical
              tick with nothing beside it would read as a rendering glitch. */}
          <span aria-hidden="true" className="hidden h-5 w-px shrink-0 self-center sm:mx-2 sm:block" style={{background: HAIR}} />
          <label className="flex shrink-0 items-center gap-2 text-[12px] uppercase tracking-[0.14em]" style={{color: MUTED}}>
            <span className="hidden sm:inline">{t('sort')}</span>
            <span className="relative inline-flex min-h-11 items-center">
            <span aria-hidden="true" className="invisible whitespace-nowrap pr-6 text-[12px] uppercase tracking-[0.14em]">{t(sort === 'new' ? 'sortNewest' : sort === 'asc' ? 'sortAsc' : 'sortDesc')}</span>
            <select
              aria-label={t('sort')}
              value={sort}
              onChange={(e) => pickSort(e.target.value as Sort)}
              className="wv-field absolute inset-0 h-full w-full min-w-0 cursor-pointer appearance-none rounded-none border-0 border-b bg-transparent py-1 pl-0 pr-6 text-[12px] uppercase tracking-[0.14em] outline-none"
              style={{color: INK}}
            >
              <option value="new">{t('sortNewest')}</option>
              <option value="asc">{t('sortAsc')}</option>
              <option value="desc">{t('sortDesc')}</option>
            </select>
            <svg aria-hidden="true" width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" strokeWidth="1.2" className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" style={{color: MUTED}}>
              <path d="m1 1 4 4 4-4" />
            </svg>
            </span>
          </label>
        </div>

        {/* Clear filters — shown when any filter is active, so a refined search
            is one tap to undo (no need to reset each chip). */}
        {hasFilters && (
          <div className="hidden px-6 pt-4 sm:block sm:px-0">
            <button
              type="button"
              onClick={clearFilters}
              className="-my-3 inline-flex min-h-11 items-center text-[12px] uppercase tracking-[0.16em] underline decoration-1 underline-offset-2 transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-60 active:opacity-60 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
              style={{color: INK}}
            >
              {t('clearFilters')} ×
            </button>
          </div>
        )}

        {/* Grid. Two columns on a phone as well: at one column the eighteen
            pieces ran to twenty screens of scrolling, and a shopper cannot
            compare two garments they can never see at once. `bleed` is dropped
            below sm — it exists to run a single column edge to edge, and with
            two columns it would eat the gutter between them. */}
        {resultsPending ? <PageSkeleton kind="catalog" embedded className="px-6 pt-4 pb-12 sm:px-0 sm:pt-10" /> : <div className="grid grid-cols-2 gap-x-3 gap-y-8 px-6 pt-4 pb-12 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-12 sm:px-0 sm:pt-10 lg:grid-cols-3 lg:gap-x-8">
          {shown.map((p, i) => (
            <WhiteProductCard key={p.key} locale={locale} product={p} index={i} priority={i < 2} eager={i < 3} rise soldOut={soldOutSet.has(p.key)} imageSizes="(min-width: 1400px) 419px, (min-width: 1024px) calc(33.334vw - 48px), (min-width: 640px) calc(50vw - 52px), calc(50vw - 30px)" />
          ))}
        </div>}

        {!resultsPending && shown.length === 0 && (
          <div className="flex flex-col items-center px-6 py-24 text-center sm:px-0">
            <p className="max-w-sm text-[14px] leading-relaxed" style={{color: MUTED}}>
              {query.trim() ? t('nothingFound', {query: query.trim()}) : hasFilters ? t('noMatch') : t('nothingHere')}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="wv-btn mt-8 inline-flex items-center justify-center px-9 py-4 text-[12px] uppercase tracking-[0.2em]"
              >
                {t('clearFilters')}
              </button>
            )}
          </div>
        )}
      </main>
    </PageContentReady>
  );
}
