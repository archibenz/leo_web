'use client';

import Link from '@/components/loading/LoadingLink';
import Image from 'next/image';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import {createPortal} from 'react-dom';
import {usePathname, useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {
  QUICK_SEARCH_SUGGESTIONS,
  clearRecentSearches,
  highlightMatches,
  readRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
  searchCatalogue,
  type WhiteSearchItem,
} from '../../lib/catalogue/search';
import {WHITE_CATS, whiteCatLabel, whitePriceRange, whiteProductHref} from '../../lib/catalogue/select';
import {isRenderableImageSrc} from '../../lib/imageHost';
import {isMultiMarketplaceOnly, isOzonOnly} from '../../lib/ozon';
import {useFocusTrap} from '../../lib/useFocusTrap';
import type {SearchIndexStatus} from './WhiteSearchContext';
import {whiteItemNoun} from './wv-i18n';
import {WhiteArrow, WhiteCloseIcon} from './wv-icons';
import {HAIR, INK, MUTED} from './wv-palette';

const MAX_VISIBLE_RESULTS = 8;

function SearchCard({
  locale,
  item,
  index = 0,
  highlightQuery,
  matchedColorIndex,
  active = false,
  onSelect,
  cardRef,
}: {
  locale: string;
  item: WhiteSearchItem;
  index?: number;
  highlightQuery?: string;
  matchedColorIndex?: number;
  active?: boolean;
  onSelect: () => void;
  cardRef?: (el: HTMLAnchorElement | null) => void;
}) {
  const tCard = useTranslations('white.card');
  const title = locale === 'ru' ? item.ru : item.en;
  const src = isRenderableImageSrc(item.image) ? item.image : null;
  const fmt = (n: number) => `${n.toLocaleString('ru-RU')} ₽`;
  const range = whitePriceRange({
    price: item.price,
    sale: item.sale,
    colors: item.colors.map((color, idx) => ({
      id: `${item.key}-${idx}`,
      key: `${item.key}-${idx}`,
      hex: color.hex,
      en: color.en,
      ru: color.ru,
      price: color.price,
      sale: color.sale,
      nm: color.nm,
    })),
  });
  const ozonOnly = isOzonOnly(item.key);
  const marketplaceOnly = ozonOnly || isMultiMarketplaceOnly(item.key);
  const priceText =
    range.min == null
      ? tCard(ozonOnly ? 'priceOnOzon' : marketplaceOnly ? 'priceOnMarketplaces' : 'preorder')
      : range.varies
        ? tCard('fromPrice', {price: fmt(range.min)})
        : fmt(range.min);

  const parts = highlightQuery ? highlightMatches(title, highlightQuery) : null;

  return (
    <Link
      ref={cardRef}
      href={whiteProductHref(locale, item)}
      onClick={onSelect}
      data-active={active ? 'true' : 'false'}
      style={
        {
          WebkitTapHighlightColor: 'transparent',
          '--wv-search-card-i': index,
          ...(active ? {outline: `1px solid ${INK}`, outlineOffset: '6px'} : {}),
        } as CSSProperties
      }
      className="wv-card wv-search-card group block motion-reduce:transition-none"
    >
      <div className="wv-ph wv-zoom relative aspect-[3/4] w-full overflow-hidden">
        {src && (
          <Image
            src={src}
            alt={title}
            fill
            sizes="(max-width: 640px) 45vw, 260px"
            className="pointer-events-none object-cover"
          />
        )}
      </div>
      <div className="mt-2.5 space-y-1">
        <p className="text-[11px] uppercase tracking-[0.14em]" style={{color: MUTED}}>
          {whiteCatLabel(item.cat, locale)}
        </p>
        <p className="text-[14px] leading-snug tracking-[0.01em] transition-opacity duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:group-hover:opacity-65 motion-reduce:transition-none" style={{color: INK}}>
          {parts
            ? parts.map((part, idx) =>
                part.match ? (
                  <mark key={idx} className="wv-search-mark">
                    {part.text}
                  </mark>
                ) : (
                  <span key={idx}>{part.text}</span>
                ),
              )
            : title}
        </p>
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {item.colors.slice(0, 4).map((color, colorIdx) => {
              const matched = matchedColorIndex === colorIdx;
              return (
                <span
                  key={`${item.key}-${colorIdx}-${color.hex}`}
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    background: color.hex,
                    boxShadow: matched
                      ? `0 0 0 1.5px ${INK}, inset 0 0 0 1px var(--wv-bg, #ffffff)`
                      : `0 0 0 1px ${HAIR}`,
                  }}
                />
              );
            })}
          </div>
          <span className="truncate text-[13px] tabular-nums" style={{color: MUTED}}>
            {priceText}
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function WhiteSearchDrawer({
  locale,
  open,
  mounted,
  entered,
  query,
  onQueryChange,
  items,
  status,
  onRetry,
  onClose,
  previousFocusRef,
  openedByKeyboardRef,
  closedByKeyboardRef,
  closedViaButtonKeyboardRef,
}: {
  locale: string;
  open: boolean;
  mounted: boolean;
  entered: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  items: readonly WhiteSearchItem[];
  status: SearchIndexStatus;
  onRetry: () => void;
  onClose: (byKeyboard: boolean, options?: {viaCloseButton?: boolean}) => void;
  previousFocusRef: RefObject<HTMLElement | null>;
  openedByKeyboardRef: RefObject<boolean>;
  closedByKeyboardRef: RefObject<boolean>;
  closedViaButtonKeyboardRef: RefObject<boolean>;
}) {
  const t = useTranslations('white.search');
  const tShop = useTranslations('white.shop');
  const pathname = usePathname();
  const router = useRouter();

  const [portalReady, setPortalReady] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const prevPathnameRef = useRef(pathname);

  useFocusTrap(panelRef, open && portalReady, {returnFocus: false});

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const header = document.querySelector<HTMLElement>('header[data-white-header]');
    const measure = () => {
      setHeaderHeight(header ? Math.round(header.getBoundingClientRect().height) : 0);
    };
    measure();
    window.addEventListener('resize', measure);
    const observer =
      typeof ResizeObserver !== 'undefined' && header ? new ResizeObserver(measure) : null;
    if (header && observer) observer.observe(header);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.dataset.searchOpen = '1';
    return () => {
      delete document.documentElement.dataset.searchOpen;
    };
  }, [mounted]);

  useEffect(() => {
    if (open) {
      setRecent(readRecentSearches());
      setActiveIndex(-1);
    }
  }, [open]);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (open) onClose(false);
    }
  }, [pathname, open, onClose]);

  useEffect(() => {
    if (!open || !portalReady) return;
    inputRef.current?.focus({preventScroll: true});
  }, [open, portalReady]);

  useEffect(() => {
    if (!open) return;
    const previousFocusEl = previousFocusRef.current;
    const openedByKeyboard = openedByKeyboardRef.current;
    const prevBodyOverflow = document.body.style.overflow;
    const prevRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevRootOverflow;
      document.removeEventListener('keydown', onKeyDown);
      if (
        closedByKeyboardRef.current &&
        (openedByKeyboard || closedViaButtonKeyboardRef.current)
      ) {
        previousFocusEl?.focus?.({preventScroll: true});
      }
      closedByKeyboardRef.current = false;
      closedViaButtonKeyboardRef.current = false;
    };
  }, [open, onClose, previousFocusRef, openedByKeyboardRef, closedByKeyboardRef, closedViaButtonKeyboardRef]);

  const trimmedQuery = query.trim();
  const hasQuery = query.length > 0;
  const {matches, correctedQuery} = useMemo(
    () => (trimmedQuery ? searchCatalogue(items, trimmedQuery) : {matches: [], correctedQuery: undefined}),
    [items, trimmedQuery],
  );
  const effectiveQuery = correctedQuery ?? trimmedQuery;
  const visibleMatches = useMemo(() => matches.slice(0, MAX_VISIBLE_RESULTS), [matches]);
  const featuredItems = useMemo(() => items.slice(0, 4), [items]);
  const suggestions = QUICK_SEARCH_SUGGESTIONS[locale === 'ru' ? 'ru' : 'en'];

  useEffect(() => {
    setActiveIndex(-1);
  }, [trimmedQuery]);

  useEffect(() => {
    if (activeIndex < 0) return;
    cardRefs.current[activeIndex]?.scrollIntoView?.({block: 'nearest'});
  }, [activeIndex]);

  const persistQuery = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    saveRecentSearch(clean);
    setRecent(readRecentSearches());
  };

  const navigateToShop = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    persistQuery(clean);
    onClose(false);
    router.push(`/${locale}/shop?q=${encodeURIComponent(clean)}`);
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (trimmedQuery && activeIndex >= 0 && visibleMatches[activeIndex]) {
      const target = visibleMatches[activeIndex].item;
      persistQuery(effectiveQuery);
      onClose(false);
      router.push(whiteProductHref(locale, target));
      return;
    }
    if (trimmedQuery) {
      navigateToShop(effectiveQuery);
    }
  };

  const handleInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
      return;
    }
    if (!trimmedQuery || visibleMatches.length === 0) return;
    const len = visibleMatches.length;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev < 0 ? 0 : (prev + 1) % len));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev < 0 ? len - 1 : (prev - 1 + len) % len));
    }
  };

  const handlePickSuggestion = (value: string) => {
    onQueryChange(value);
    persistQuery(value);
    inputRef.current?.focus({preventScroll: true});
  };

  const handleRemoveRecent = (value: string) => {
    removeRecentSearch(value);
    setRecent(readRecentSearches());
  };

  const handleClearRecent = () => {
    clearRecentSearches();
    setRecent([]);
  };

  const categoryLinks = [
    {key: 'all' as const, label: tShop('all'), href: `/${locale}/shop`},
    ...WHITE_CATS.map((cat) => ({
      key: cat,
      label: whiteCatLabel(cat, locale),
      href: `/${locale}/shop?cat=${cat}`,
    })),
  ];

  if (!portalReady || !mounted) return null;

  return createPortal(
    <div className="wv-root" style={{paddingBottom: 0}}>
      <div
        aria-hidden="true"
        onClick={() => onClose(false)}
        className={`fixed inset-x-0 bottom-0 z-[1100] backdrop-blur-[2px] transition-opacity duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${entered ? 'opacity-100' : 'opacity-0'} ${!open ? 'pointer-events-none' : ''}`}
        style={{top: 0, background: 'var(--wv-scrim, rgba(28, 23, 20, 0.42))'}}
      />
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[1101] overflow-hidden"
        style={{top: headerHeight}}
      >
        <div
          ref={panelRef}
          data-search-dialog="1"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wv-global-search-title"
          aria-hidden={!open || undefined}
          inert={!open}
          tabIndex={-1}
          className={`wv-search-panel flex w-full flex-col border-b shadow-[0_24px_60px_-24px_rgba(28,23,20,0.22)] transition-transform duration-[460ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${entered ? 'translate-y-0' : '-translate-y-full'} ${open ? 'pointer-events-auto' : 'pointer-events-none'}`}
          style={
            {
              background: 'var(--wv-bg, #ffffff)',
              borderColor: HAIR,
              color: INK,
              '--wv-search-header-h': `${headerHeight}px`,
              maxHeight: 'min(calc(100dvh - var(--wv-search-header-h, 0px) - 48px), 760px)',
            } as CSSProperties
          }
        >
          <div
            className={`flex min-h-0 flex-1 flex-col transition-opacity duration-[320ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${entered ? 'opacity-100' : 'opacity-0'}`}
          >
            <h2 id="wv-global-search-title" className="sr-only">
              {t('title')}
            </h2>

            <div className="mx-auto w-full max-w-[1120px] px-5 pb-3 pt-3 sm:px-10 sm:pb-4 sm:pt-4">
          <form onSubmit={handleSubmit} role="search" className="mx-auto w-full max-w-[540px]">
            <div className="wv-search-field relative flex items-center gap-2.5 border-b pb-2" style={{borderColor: HAIR}}>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="square"
                aria-hidden="true"
                className="shrink-0"
                style={{color: MUTED}}
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M16.5 16.5 21 21" />
              </svg>
              <input
                ref={inputRef}
                id="wv-global-search-input"
                type="search"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={t('placeholder')}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="search"
                aria-label={t('title')}
                className="min-h-11 min-w-0 flex-1 bg-transparent font-display text-[16px] font-light tracking-[-0.01em] outline-none placeholder:text-[var(--wv-muted)] sm:text-[17px] [&::-webkit-search-cancel-button]:hidden"
                style={{color: INK}}
              />
              <button
                type="button"
                data-action={hasQuery ? 'clear' : 'close'}
                onClick={(e) => {
                  if (hasQuery) {
                    onQueryChange('');
                    inputRef.current?.focus({preventScroll: true});
                  } else {
                    onClose(e.detail === 0, {viaCloseButton: true});
                  }
                }}
                aria-label={hasQuery ? t('clear') : t('close')}
                style={{WebkitTapHighlightColor: 'transparent'}}
                className="wv-tap-sm wv-search-dismiss isolate flex h-11 w-11 shrink-0 items-center justify-center leading-none motion-reduce:transition-none"
              >
                <span
                  aria-hidden="true"
                  className="wv-search-dismiss-icon inline-flex h-4 w-4 items-center justify-center"
                >
                  <WhiteCloseIcon size={14} />
                </span>
              </button>
            </div>
          </form>
        </div>

        <div className="mx-auto w-full max-w-[1120px] min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:px-10 sm:py-6">
          {status === 'loading' ? (
            <div aria-busy="true" className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="space-y-2.5">
                  <div className="wv-ph aspect-[3/4] w-full animate-pulse motion-reduce:animate-none" />
                  <div className="wv-ph h-3 w-1/3" />
                  <div className="wv-ph h-4 w-3/4" />
                </div>
              ))}
            </div>
          ) : status === 'error' ? (
            <div className="flex flex-col items-start gap-4 py-8">
              <p role="alert" className="text-[15px] leading-relaxed" style={{color: MUTED}}>
                {t('loadError')}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onRetry}
                  style={{WebkitTapHighlightColor: 'transparent'}}
                  className="wv-btn inline-flex min-h-11 items-center px-6 text-[11px] uppercase tracking-[0.18em] motion-reduce:transition-none"
                >
                  {t('retry')}
                </button>
                <Link
                  href={`/${locale}/shop`}
                  onClick={() => onClose(false)}
                  style={{borderColor: HAIR, color: INK, WebkitTapHighlightColor: 'transparent'}}
                  className="inline-flex min-h-11 items-center border px-6 text-[11px] uppercase tracking-[0.18em] transition-opacity duration-300 [@media(hover:hover)]:hover:opacity-65 motion-reduce:transition-none"
                >
                  {t('openCatalogue')}
                </Link>
              </div>
            </div>
          ) : trimmedQuery === '' ? (
            <div className="space-y-6">
              {recent.length > 0 && (
                <section aria-label={t('recent')}>
                  <div className="mb-3 flex items-center justify-between gap-4">
                    <h3 className="text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>
                      {t('recent')}
                    </h3>
                    <button
                      type="button"
                      onClick={handleClearRecent}
                      style={{color: MUTED, WebkitTapHighlightColor: 'transparent'}}
                      className="min-h-11 px-1 text-[11px] uppercase tracking-[0.14em] transition-opacity duration-300 [@media(hover:hover)]:hover:opacity-60 motion-reduce:transition-none"
                    >
                      {t('clearRecent')}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {recent.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center border"
                        style={{borderColor: HAIR}}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onQueryChange(item);
                            inputRef.current?.focus({preventScroll: true});
                          }}
                          style={{WebkitTapHighlightColor: 'transparent'}}
                          className="wv-search-recent inline-flex min-h-11 min-w-11 items-center justify-center px-3.5 text-[13px] motion-reduce:transition-none"
                        >
                          {item}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveRecent(item)}
                          aria-label={t('removeRecent', {query: item})}
                          style={{WebkitTapHighlightColor: 'transparent'}}
                          className="wv-tap-sm wv-search-dismiss isolate inline-flex h-11 w-11 min-w-11 items-center justify-center motion-reduce:transition-none"
                        >
                          <span
                            aria-hidden="true"
                            className="wv-search-dismiss-icon inline-flex h-4 w-4 items-center justify-center"
                          >
                            <WhiteCloseIcon size={12} />
                          </span>
                        </button>
                      </span>
                    ))}
                  </div>
                </section>
              )}

              <section aria-label={t('popular')}>
                <h3 className="mb-3 text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>
                  {t('popular')}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handlePickSuggestion(tag)}
                      style={{WebkitTapHighlightColor: 'transparent'}}
                      className="wv-search-chip inline-flex min-h-11 min-w-11 items-center justify-center border px-4 text-[13px] motion-reduce:transition-none"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </section>

              <section aria-label={t('categories')}>
                <h3 className="mb-3 text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>
                  {t('categories')}
                </h3>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  {categoryLinks.map((cat) => (
                    <Link
                      key={cat.key}
                      href={cat.href}
                      onClick={() => onClose(false)}
                      style={{color: INK, WebkitTapHighlightColor: 'transparent'}}
                      className="wv-link inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-[13px] uppercase tracking-[0.12em] transition-opacity duration-300 [@media(hover:hover)]:hover:opacity-65 motion-reduce:transition-none"
                    >
                      <span className="wv-link-ink">{cat.label}</span>
                    </Link>
                  ))}
                </div>
              </section>

              {featuredItems.length > 0 && (
                <section aria-label={t('featured')}>
                  <h3 className="mb-4 text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>
                    {t('featured')}
                  </h3>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
                    {featuredItems.map((item, idx) => (
                      <SearchCard
                        key={item.key}
                        locale={locale}
                        item={item}
                        index={idx}
                        onSelect={() => onClose(false)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div aria-live="polite" className="space-y-1">
                  <p className="text-[12px] uppercase tracking-[0.14em]" style={{color: MUTED}}>
                    {t('resultsCount', {
                      count: matches.length,
                      noun: whiteItemNoun(matches.length, locale),
                    })}
                  </p>
                  {correctedQuery && (
                    <p className="text-[13px]" style={{color: INK}}>
                      {t('correctedFrom', {query: correctedQuery})}
                    </p>
                  )}
                </div>
                {matches.length > 0 && (
                  <Link
                    href={`/${locale}/shop?q=${encodeURIComponent(effectiveQuery)}`}
                    onClick={() => {
                      persistQuery(effectiveQuery);
                      onClose(false);
                    }}
                    style={{color: INK, WebkitTapHighlightColor: 'transparent'}}
                    className="wv-arrow-link wv-link hidden min-h-11 items-center gap-2 text-[11px] uppercase tracking-[0.16em] sm:inline-flex motion-reduce:transition-none"
                  >
                    <span className="wv-link-ink">{t('showAll', {count: matches.length})}</span>
                    <WhiteArrow size={11} />
                  </Link>
                )}
              </div>

              {matches.length > 0 ? (
                <>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 sm:gap-x-6 sm:gap-y-7">
                    {visibleMatches.map((match, idx) => (
                      <SearchCard
                        key={match.item.key}
                        locale={locale}
                        item={match.item}
                        index={idx}
                        highlightQuery={effectiveQuery}
                        matchedColorIndex={match.matchedColorIndex}
                        active={idx === activeIndex}
                        cardRef={(el) => {
                          cardRefs.current[idx] = el;
                        }}
                        onSelect={() => {
                          persistQuery(effectiveQuery);
                          onClose(false);
                        }}
                      />
                    ))}
                  </div>
                  <div className="pt-2">
                    <Link
                      href={`/${locale}/shop?q=${encodeURIComponent(effectiveQuery)}`}
                      onClick={() => {
                        persistQuery(effectiveQuery);
                        onClose(false);
                      }}
                      style={{WebkitTapHighlightColor: 'transparent'}}
                      className="wv-btn inline-flex min-h-11 w-full items-center justify-center px-8 text-[11px] uppercase tracking-[0.18em] sm:w-auto motion-reduce:transition-none"
                    >
                      {t('showAllInShop', {count: matches.length})}
                    </Link>
                  </div>
                </>
              ) : (
                <div className="space-y-6">
                  <div className="space-y-1.5">
                    <p className="font-display text-[22px] font-light" style={{color: INK}}>
                      {t('emptyTitle', {query: trimmedQuery})}
                    </p>
                    <p className="text-[14px]" style={{color: MUTED}}>
                      {t('emptyHint')}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1">
                    {categoryLinks.map((cat) => (
                      <Link
                        key={cat.key}
                        href={cat.href}
                        onClick={() => onClose(false)}
                        style={{color: INK, WebkitTapHighlightColor: 'transparent'}}
                        className="wv-link inline-flex min-h-11 min-w-11 items-center justify-center px-3 text-[13px] uppercase tracking-[0.12em] transition-opacity duration-300 [@media(hover:hover)]:hover:opacity-65 motion-reduce:transition-none"
                      >
                        <span className="wv-link-ink">{cat.label}</span>
                      </Link>
                    ))}
                  </div>

                  {featuredItems.length > 0 && (
                    <section aria-label={t('mayLike')}>
                      <h3 className="mb-4 text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>
                        {t('mayLike')}
                      </h3>
                      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-6">
                        {featuredItems.map((item, idx) => (
                          <SearchCard
                            key={item.key}
                            locale={locale}
                            item={item}
                            index={idx}
                            onSelect={() => onClose(false)}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}
          </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
