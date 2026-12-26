'use client';

import Link from '@/components/loading/LoadingLink';
import Image from 'next/image';
import {useMemo, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '../../../../components/ui/button';
import {addToWhiteBag} from '../../../../hooks/useWhiteBag';
import {INK, MUTED, HAIR} from '../../wv-palette';
import {WhiteArrow} from '../../wv-icons';
import {
  WHITE_SIZES,
  findProductByKey,
  setColour,
  whiteAvailability,
  whiteEffectivePrice,
  whiteInStock,
  whiteProductHref,
} from '../../../../lib/catalogue/select';
import {isRenderableImageSrc} from '../../../../lib/imageHost';
import {hasOzonListing, isMultiMarketplaceOnly, isOzonOnly} from '../../../../lib/ozon';
import type {WhiteColor, WhiteProduct, WhiteSet} from '../../../../lib/catalogue/types';

// Curated sets: each look is an editorial image plus the real products it is
// made of. When a look has site-purchasable pieces, one button takes the
// available items (choosing a real size from p.sizes); the mini cards below are
// display-only (photo + name + price, linking to the PDP). The looks and the
// slimmed catalogue arrive as props from the server page.

function pickSetItemSize(product: Pick<WhiteProduct, 'sizes'>): string | null {
  const available = product.sizes ?? WHITE_SIZES;
  return available.length > 0 ? available[0]! : null;
}

type ResolvedSetItem = {
  product: WhiteProduct;
  colour: WhiteColor;
  price: number | undefined;
  size: string | null;
  siteAvailable: boolean;
};

function resolveSetItem(
  set: WhiteSet,
  product: WhiteProduct,
  soldOutKeys: ReadonlySet<number>,
  soldOutVariantIds: ReadonlySet<string>,
): ResolvedSetItem {
  const colour = setColour(set, product);
  const price = whiteEffectivePrice(product, colour);
  const ozonOnly = isOzonOnly(product.key);
  const marketplaceOnly = ozonOnly || isMultiMarketplaceOnly(product.key);
  const preorderOnly = price == null && !marketplaceOnly;
  const size = pickSetItemSize(product);
  const onOzon = hasOzonListing(product.key);
  const hasWbArticle = Boolean(colour.nm ?? product.nm);
  const onWb = hasWbArticle && !soldOutKeys.has(product.key) && !soldOutVariantIds.has(colour.id);
  const inStock = !preorderOnly && !marketplaceOnly && whiteInStock(product);
  const availability = inStock
    ? 'site'
    : whiteAvailability(product, {
        onOzon,
        onWb,
        allowOzonWithoutPrice: marketplaceOnly,
      });
  const siteAvailable =
    inStock &&
    availability === 'site' &&
    price != null &&
    size !== null;
  return {product, colour, price, size, siteAvailable};
}

export default function WhiteSetsShowcase({
  locale,
  sets,
  products,
  soldOutKeys = [],
  soldOutVariantIds = [],
}: {
  locale: string;
  sets: WhiteSet[];
  products: WhiteProduct[];
  soldOutKeys?: readonly number[];
  soldOutVariantIds?: readonly string[];
}) {
  const t = useTranslations('white.sets');
  const tPdp = useTranslations('white.pdp');
  const ru = locale === 'ru';
  const [addedSet, setAddedSet] = useState<string | null>(null);
  const soldOutKeySet = useMemo(() => new Set(soldOutKeys), [soldOutKeys]);
  const soldOutVariantSet = useMemo(() => new Set(soldOutVariantIds), [soldOutVariantIds]);

  const addWholeLook = (set: WhiteSet, resolved: readonly ResolvedSetItem[]) => {
    const available = resolved.filter((entry) => entry.siteAvailable);
    if (available.length === 0) return;
    for (const {product: p, colour, price, size} of available) {
      if (price == null || size === null) continue;
      addToWhiteBag({
        key: p.key,
        en: p.en,
        ru: p.ru,
        price,
        size,
        colorEn: colour.en,
        colorRu: colour.ru,
        productId: colour.id,
        slug: p.slug,
        image: isRenderableImageSrc(colour.image)
          ? colour.image
          : isRenderableImageSrc(p.image)
            ? p.image
            : undefined,
      });
    }
    setAddedSet(set.key);
    window.setTimeout(() => setAddedSet((cur) => (cur === set.key ? null : cur)), 2400);
  };

  return (
    <>

      <main id="wv-main" tabIndex={-1} style={{outline: 'none'}} className="flex-1">
        <div className="mx-auto w-full max-w-[1400px] px-6 pb-6 pt-14 sm:px-10 sm:pt-28">
          <p className="mb-7 text-[11px] uppercase tracking-[0.32em]" style={{color: MUTED}}>{t('eyebrow')}</p>
          <h1 className="wv-rise font-display text-[clamp(44px,calc(3.6vw_+_30px),72px)] font-light leading-[0.95] tracking-[-0.01em]">{t('title')}</h1>
          <p className="mt-8 max-w-xl text-[15px] leading-relaxed" style={{color: MUTED}}>{t('intro')}</p>
        </div>

        {sets.map((set, idx) => {
          const items = set.items
            .map((it) => findProductByKey(products, it.productKey))
            .filter((p): p is NonNullable<typeof p> => p != null);
          const resolved = items.map((p) => resolveSetItem(set, p, soldOutKeySet, soldOutVariantSet));
          const priced = resolved.map((entry) => entry.price).filter((v): v is number => v != null);
          const total = priced.reduce((sum, v) => sum + v, 0);
          const totalLabel =
            priced.length === 0
              ? t('onRequest')
              : priced.length < resolved.length
                ? t('fromPrice', {price: `${total.toLocaleString('ru-RU')} ₽`})
                : `${total.toLocaleString('ru-RU')} ₽`;
          const lookPurchasable = resolved.some((entry) => entry.siteAvailable);
          const setImage = isRenderableImageSrc(set.image) ? set.image : null;

          return (
            <section key={set.key} className="border-t pb-16 sm:pb-20 lg:pb-24" style={{borderColor: HAIR}}>
              {/* A numbered pause between the looks keeps them from blurring together. */}
              <p className="mx-auto max-w-[1400px] px-6 pt-10 pb-5 text-[11px] uppercase tracking-[0.3em] sm:px-12 sm:pb-6 lg:px-16" style={{color: MUTED}}>
                {String(idx + 1).padStart(2, '0')} — {t('eyebrow')}
              </p>
              <div className={`mx-auto grid max-w-[1400px] items-start gap-0 lg:grid-cols-[1fr_1.2fr] ${idx % 2 ? 'lg:[&>*:first-child]:order-2' : ''}`}>
                {/* 4:5 at every width — the ratio these are photographed at, so
                    the whole figure stays in the frame. */}
                <div className="wv-zoom wv-ph relative aspect-[4/5] w-full overflow-hidden">
                  {setImage && (
                    <Image
                      src={setImage}
                      alt={ru ? set.ru : set.en}
                      fill
                      priority={idx === 0}
                      fetchPriority={idx === 0 ? 'high' : undefined}
                      loading={idx === 0 ? undefined : 'lazy'}
                      sizes="(max-width: 1024px) 100vw, (max-width: 1400px) 46vw, 640px"
                      className="object-cover"
                    />
                  )}
                </div>
                <div className="flex flex-col justify-center px-6 pt-10 pb-2 sm:px-12 lg:px-16 lg:py-10">
                  <h2 className="font-display text-[30px] font-light leading-[1.05] tracking-tight sm:text-[38px]">{ru ? set.ru : set.en}</h2>
                  <p className="mt-5 max-w-md text-[14px] leading-relaxed" style={{color: MUTED}}>{ru ? set.descRu : set.descEn}</p>

                  <p className="mt-10 text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>{t('items')}</p>
                  <ul className="mt-4 lg:mt-6 lg:flex lg:gap-6">
                    {resolved.map(({product: p, colour, price}) => {
                      const itemImage = isRenderableImageSrc(colour.image)
                        ? colour.image
                        : isRenderableImageSrc(p.image)
                          ? p.image
                          : null;
                      return (
                      <li key={p.key} className="border-t lg:min-w-0 lg:flex-1 lg:border-t-0" style={{borderColor: HAIR}}>
                        <Link
                          href={`${whiteProductHref(locale, p)}?c=${colour.key}`}
                          className="group flex min-h-[72px] items-center gap-4 py-3 transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-75 active:opacity-70 active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 lg:min-h-0 lg:flex-col lg:items-stretch lg:gap-3 lg:py-0"
                        >
                          <span className="wv-ph wv-zoom relative block h-[64px] w-[48px] shrink-0 overflow-hidden lg:h-auto lg:w-full lg:shrink lg:aspect-[3/4]">
                            {itemImage && (
                              <Image
                                src={itemImage}
                                alt=""
                                fill
                                loading={idx === 0 ? 'eager' : 'lazy'}
                                sizes="(max-width: 1024px) 64px, (max-width: 1400px) 22vw, 310px"
                                className="object-cover"
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 text-[14px] leading-snug lg:flex-none" style={{color: INK}}>
                            {ru ? p.ru : p.en}
                          </span>
                          <span className="shrink-0 text-[13px] tabular-nums lg:-mt-1" style={{color: MUTED}}>
                            {price != null ? `${price.toLocaleString('ru-RU')} ₽` : t('onRequest')}
                          </span>
                          <span className="lg:hidden">
                            <WhiteArrow size={14} />
                          </span>
                        </Link>
                      </li>
                      );
                    })}
                  </ul>

                  <div className="mt-8 flex flex-wrap items-center gap-5">
                    {lookPurchasable && (
                      <Button
                        type="button"
                        variant="white"
                        size="white"
                        onClick={() => addWholeLook(set, resolved)}
                        className="text-[12px] uppercase tracking-[0.2em]"
                      >
                        {addedSet === set.key ? tPdp('added') : t('addAll')}
                      </Button>
                    )}
                    <span className="text-[13px] tabular-nums" style={{color: MUTED}}>
                      {t('wholeLook')} — <span style={{color: INK}}>{totalLabel}</span>
                    </span>
                  </div>
                  <p aria-live="polite" className="mt-3 min-h-5 text-[12px]" style={{color: MUTED}}>
                    {addedSet === set.key ? t('addedAll') : ''}
                  </p>
                </div>
              </div>
            </section>
          );
        })}
      </main>
    </>
  );
}
