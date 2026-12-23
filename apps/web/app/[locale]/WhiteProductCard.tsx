'use client';

import Link from '@/components/loading/LoadingLink';
import Image from 'next/image';
import {memo, useCallback, useEffect, useRef, useState} from 'react';
import {useTranslations} from 'next-intl';
import {useWhiteBag} from '../../hooks/useWhiteBag';
import {useWhiteFavourites} from '../../hooks/useWhiteFavourites';
import {WHITE_SIZES, whiteInStock, whiteAvailability, whiteProductHref, whitePrice, whitePriceRange} from '../../lib/catalogue/select';
import {isRenderableImageSrc} from '../../lib/imageHost';
import type {WhiteProduct} from '../../lib/catalogue/types';
import {hasOzonListing, isMultiMarketplaceOnly, isOzonOnly} from '../../lib/ozon';
import {trackSiteEvent} from '../../lib/siteEvents';
import {MUTED, SIGNAL, HAIR} from './wv-palette';
import {WhiteFavHeart} from './wv-icons';

// Variant 2 "White" — shared product card for the landing edit, the shop grid
// and the PDP "related" rail. Single source so the three never drift.
//
// Quick Add is honest: it opens a size panel and adds the chosen size to the
// bag (useWhiteBag) — it never adds a null size, and it never pretends to add
// while only navigating. The whole card still links to the PDP; the Quick Add
// control lives OUTSIDE the anchor (a button nested in <a> is invalid markup
// and breaks the link). CSS-only reveal, reduced-motion safe (see globals.css).

function WhiteProductCard({
  locale,
  product,
  index = 0,
  quickAdd = false,
  rise = false,
  priority = false,
  eager = false,
  imageSizes,
  bleed = false,
  hideFav = false,
  // From the marketplace snapshot on the server: this piece is nowhere to buy.
  soldOut = false,
}: {
  locale: string;
  product: WhiteProduct;
  index?: number;
  quickAdd?: boolean;
  rise?: boolean;
  priority?: boolean;
  eager?: boolean;
  imageSizes?: string;
  bleed?: boolean;
  hideFav?: boolean;
  soldOut?: boolean;
}) {
  const t = useTranslations('white.card');
  const {add} = useWhiteBag();
  const {has, toggle} = useWhiteFavourites();
  const favourited = has(product.key);
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const [revealAlt, setRevealAlt] = useState(false);
  const [altLoaded, setAltLoaded] = useState(false);
  const primarySrc = isRenderableImageSrc(product.image) ? product.image : null;
  const altSrc = isRenderableImageSrc(product.gallery?.[0]) ? product.gallery?.[0] : undefined;

  useEffect(() => {
    setAltLoaded(false);
  }, [altSrc]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusFrame = useRef<number | null>(null);
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current);
    if (addedTimer.current !== null) clearTimeout(addedTimer.current);
  }, []);

  const closePanel = useCallback(() => {
    setOpen(false);
    if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current);
    focusFrame.current = window.requestAnimationFrame(() => triggerRef.current?.focus({preventScroll: true}));
  }, []);

  const fmt = (n: number) => `${n.toLocaleString('ru-RU')} ₽`;
  const range = whitePriceRange(product);
  const name = locale === 'ru' ? product.ru : product.en;
  const href = whiteProductHref(locale, product);
  // No price anywhere yet — the piece is preorder-only. The card labels it
  // instead of pricing it, and the quick-add strip says so too.
  const ozonOnly = isOzonOnly(product.key);
  const marketplaceOnly = ozonOnly || isMultiMarketplaceOnly(product.key);
  const preorderOnly = product.price == null && !marketplaceOnly;
  const inStock = !preorderOnly && whiteInStock(product);
  const onOzon = hasOzonListing(product.key);
  const availability = whiteAvailability(product, {onOzon, onWb: !soldOut, allowOzonWithoutPrice: marketplaceOnly});

  // ESC closes the panel; a click outside closes it. Focus returns to the
  // trigger so keyboard users are never stranded inside a collapsed panel.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closePanel();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, closePanel]);

  const openPanel = () => {
    setOpen(true);
    // Move focus into the panel once it has painted.
    if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current);
    focusFrame.current = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLButtonElement>('button[data-size]')?.focus();
    });
  };

  const pick = (size: string) => {
    // Charge the effective (sale) price the card shows — not the struck regular.
    // Quick Add has no colour UI — default to the product's primary colourway
    // (colors[0], the one the card photo shows); the PDP carries an explicit pick.
    const primary = product.colors[0];
    const {price, sale} = whitePrice(product, primary);
    // `?? 0` is unreachable in practice: quick add never renders for a
    // priceless preorder piece (inStock is forced false above).
    add({
      key: product.key,
      en: product.en,
      ru: product.ru,
      price: sale ?? price ?? 0,
      size,
      colorEn: primary?.en ?? '',
      colorRu: primary?.ru ?? '',
      productId: primary?.id,
      slug: product.slug,
      image: isRenderableImageSrc(primary?.image) ? primary?.image : primarySrc ?? undefined,
    });
    closePanel();
    setAdded(true);
    if (addedTimer.current !== null) clearTimeout(addedTimer.current);
    addedTimer.current = setTimeout(() => setAdded(false), 1600);
  };

  const riseCls = rise ? `wv-rise wv-delay-${(index % 3) + 1}` : '';

  return (
    <div
      className={`wv-card group relative block ${riseCls}`}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch' && !revealAlt && altSrc) setRevealAlt(true);
      }}
    >
      {/* The trigger's aria-label is a stable function name ("Quick add {name}"),
          so its visible "Added ✓" swap isn't announced — this polite status is. */}
      <span role="status" aria-live="polite" className="sr-only">
        {added ? t('addedToBag', {name}) : ''}
      </span>
      <div className="wv-ph wv-zoom relative aspect-[2/3] w-full overflow-hidden">
        {/* Six squares uncovering the photograph — see .wv-tiles. Decorative,
            and it sits under the link layer, so nothing here is in the way of
            a tap. */}
        <span aria-hidden="true" className="wv-tiles">
          <span /><span /><span /><span /><span /><span />
        </span>
        {/* Real photo (gradient asset base). Slow zoom on hover for editorial
            feel — disabled under reduced-motion. pointer-events-none so the
            link layer above stays the click target. */}
        {primarySrc && (
          <Image
            src={primarySrc}
            alt={name}
            fill
            priority={priority}
            loading={priority || eager ? 'eager' : 'lazy'}
            sizes={imageSizes ?? '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 460px'}
            className="pointer-events-none object-cover"
          />
        )}
        {/* Second view mounts on hover where the product carries one, avoiding
            eager downloads for alternate angles before pointer interaction. */}
        {revealAlt && altSrc && (
          <span className="pointer-events-none absolute inset-0 hidden [@media(hover:hover)]:block">
          <Image
            src={altSrc}
            alt=""
            fill
            loading="eager"
            sizes={imageSizes ?? '(max-width: 1024px) 50vw, 460px'}
            onLoad={() => setAltLoaded(true)}
            className={`pointer-events-none object-cover opacity-0 transition-opacity duration-[650ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${altLoaded ? 'motion-safe:[@media(hover:hover)]:group-hover:opacity-100' : ''} motion-reduce:transition-none motion-reduce:group-hover:opacity-0`}
          />
          </span>
        )}
        {/* Image is its own link so Quick Add can sit outside the anchor. */}
        <Link href={href} aria-label={name} className="wv-card-link absolute inset-0 z-[1]" />

        {product.sale && (
          <span className="pointer-events-none absolute left-3 top-3 z-[5] text-[10px] uppercase tracking-[0.16em]" style={{color: SIGNAL}}>
            {t('sale')}
          </span>
        )}

        {/* Favourite — a sibling of the image link (a button nested in <a> is
            invalid). Always visible (mobile has no hover); 44px hit area, the
            heart fills with the signal colour when saved. Persists via the same
            store as the PDP heart, so the two stay in sync. hideFav drops it on
            tiny grids (sets' 3-up items) where the 44px target eats the photo. */}
        {!hideFav && (
          <button
            type="button"
            onClick={() => {
              // Track only the add, not the remove — mirrors the closed event
              // list (no "remove_from_favourite" type). Card has no colour UI,
              // so the primary colourway (the one the photo shows) stands in,
              // same as Quick Add above.
              if (!favourited) trackSiteEvent('add_to_favourite', {productId: product.colors[0]!.id});
              toggle(product.key);
            }}
            aria-pressed={favourited}
            aria-label={favourited ? t('removeFavourite', {name}) : t('addFavourite', {name})}
            className="absolute right-1 top-1 z-[5] flex h-11 w-11 items-center justify-center transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-100 active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100"
            style={{opacity: favourited ? 1 : 0.75}}
          >
            {/* Subtle plate so the ink heart stays legible over dark editorial
                photos — same bg-white/backdrop-blur idiom as the quick-add pill.
                Near-invisible over light imagery, lifts the glyph over dark. */}
            <span className="flex h-8 w-8 items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:[@media(hover:hover)]:hover:scale-110 motion-reduce:transition-none" style={{filter: 'var(--wv-heart-shadow)'}}>
              <WhiteFavHeart filled={favourited} size={18} />
            </span>
          </button>
        )}

        {/* Quick Add only appears for a piece the site can actually sell. While
            stock is unknown the bag would be taking an order we cannot fill, so
            the strip says where the garment is bought instead. */}
        {quickAdd && inStock && (
          <button
            ref={triggerRef}
            type="button"
            onClick={openPanel}
            aria-haspopup="true"
            aria-expanded={open}
            aria-label={t('quickAddNamed', {name})}
            aria-hidden={open || undefined}
            tabIndex={open ? -1 : undefined}
            style={{visibility: open ? 'hidden' : undefined}}
            className="wv-btn wv-quickadd absolute inset-x-0 bottom-0 z-[5] h-11 px-3"
          >
            {added ? t('added') : t('quickAdd')}
          </button>
        )}

        {quickAdd && !inStock && (
          <span className="wv-quickadd pointer-events-none absolute inset-x-0 bottom-0 z-[5] flex h-11 items-center justify-center text-[11px] uppercase tracking-[0.2em] backdrop-blur-sm" style={{background: 'var(--wv-overlay-bg, rgba(255,255,255,0.9))', color: MUTED}}>
            {marketplaceOnly ? t(ozonOnly ? 'priceOnOzon' : 'priceOnMarketplaces') : preorderOnly ? t('preorder') : availability === 'none' ? t('outOfStock') : onOzon ? t('onlyOnMarketplaces') : t('onlyOnWb')}
          </span>
        )}

        {quickAdd && open && (
          <div
            ref={panelRef}
            role="group"
            aria-label={t('selectSizeFor', {name})}
            className="wv-panel-in absolute inset-0 z-[6] flex flex-col items-center justify-center gap-3 px-3 backdrop-blur-sm" style={{background: 'var(--wv-overlay-bg, rgba(255,255,255,0.95))'}}
          >
            <button
              type="button"
              onClick={closePanel}
              aria-label={t('close')}
              className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-[15px] leading-none transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-60 active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100"
              style={{color: MUTED}}
            >
              ×
            </button>
            <p className="text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>
              {t('selectSize')}
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {(product.sizes ?? WHITE_SIZES).map((s) => (
                <button
                  key={s}
                  type="button"
                  data-size={s}
                  onClick={() => pick(s)}
                  className="wv-size-chip h-11 min-w-11 px-2 text-[13px] tracking-wide"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Name + price — a second link to the same PDP. px-1 keeps the caption
          off the physical screen edge when the photo grid runs full-bleed. */}
      <Link href={href} className={`mt-3 block text-center ${bleed ? 'px-5 sm:px-0' : 'px-1'}`}>
        <p className="text-[14px] tracking-wide transition-opacity duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:group-hover:opacity-60 active:opacity-65 motion-reduce:transition-none">{name}</p>
        <p className="mt-1 text-[13px]" style={{color: product.sale && !range.varies ? SIGNAL : MUTED}}>
          {product.price == null ? (
            // Preorder-only: there is no number to show, and inventing one
            // would be worse than saying what this actually is.
            <span className="uppercase tracking-[0.14em]">{t(ozonOnly ? 'priceOnOzon' : marketplaceOnly ? 'priceOnMarketplaces' : 'preorder')}</span>
          ) : range.varies ? (
            // The card cannot know which colour will be picked, and the spread
            // is real money — the red balloon skirt is half the ivory one. Quote
            // the cheapest and say so, rather than one colour's price for all.
            t('fromPrice', {price: fmt(range.min!)})
          ) : product.sale ? (
            <>
              <s className="mr-2 line-through" style={{color: MUTED}}>
                <span className="sr-only">{t('regularPrice')}: </span>
                {fmt(product.price)}
              </s>
              <span>
                <span className="sr-only">{t('salePrice')}: </span>
                {fmt(product.sale)}
              </span>
            </>
          ) : (
            fmt(product.price)
          )}
        </p>
        {product.colors.length > 1 && (
          <span className="mt-2 flex items-center justify-center gap-1.5" aria-label={t('coloursCount', {count: product.colors.length})}>
            {product.colors.slice(0, 5).map((c) => (
              <span
                key={c.key}
                aria-hidden="true"
                className="inline-block h-[7px] w-[7px] rounded-full"
                style={{background: c.hex, boxShadow: `0 0 0 1px ${HAIR}`}}
              />
            ))}
          </span>
        )}
      </Link>
    </div>
  );
}

export default memo(WhiteProductCard);
