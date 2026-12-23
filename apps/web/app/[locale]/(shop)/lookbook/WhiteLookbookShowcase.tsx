'use client';

import Link from '@/components/loading/LoadingLink';
import Image from 'next/image';
import {useTranslations} from 'next-intl';
import {useWhiteBag} from '../../../../hooks/useWhiteBag';
import {useWhiteFavourites} from '../../../../hooks/useWhiteFavourites';
import WhiteHeader from '../../WhiteHeader';
import WhiteHeaderActions from '../../WhiteHeaderActions';
import WhiteFooter from '../../WhiteFooter';
import {whiteProductHref} from '../../../../lib/catalogue/select';
import {isRenderableImageSrc} from '../../../../lib/imageHost';
import type {WhiteProduct} from '../../../../lib/catalogue/types';
import {INK, MUTED} from '../../wv-palette';

// Variant 2 "White" — Lookbook. An editorial counterpart to the shop grid: a
// few curated looks shown large, one at a time, each with an editorial caption
// and a "shop this look" link to its PDP. Different presentation (full-bleed
// magazine vs compact grid) + a shoppable funnel, so it earns its place rather
// than repeating the grid. CSS-only reveal (wv-rise, reduced-motion-safe).
// The looks arrive in order as a prop from the server page.

export default function WhiteLookbookShowcase({locale, looks}: {locale: string; looks: WhiteProduct[]}) {
  const {count} = useWhiteBag();
  const {count: favCount} = useWhiteFavourites();
  const ru = locale === 'ru';
  const t = useTranslations('white.lookbook');

  return (
    <>

      <main id="wv-main" tabIndex={-1} style={{outline: 'none'}} className="flex-1">
        {/* Intro */}
        <section className="mx-auto max-w-[1400px] px-6 py-14 sm:px-10 sm:py-28">
          <div className="wv-rise">
            <p className="mb-7 text-[11px] uppercase tracking-[0.32em]" style={{color: MUTED}}>{t('eyebrow')}</p>
            <h1 className="font-display text-[clamp(44px,calc(3.6vw_+_30px),72px)] font-light leading-[0.95] tracking-[-0.01em]">{t('title')}</h1>
            <p className="mt-8 max-w-md text-[15px] leading-relaxed" style={{color: MUTED}}>{t('intro')}</p>
          </div>
        </section>

        {/* Looks — large, alternating on desktop */}
        {looks.map((p, i) => {
          const name = ru ? p.ru : p.en;
          const desc = ru ? p.descRu : p.descEn;
          const href = whiteProductHref(locale, p);
          const reversed = i % 2 === 1;
          const lookImage = isRenderableImageSrc(p.image) ? p.image : null;
          return (
            <section key={p.key} className="mx-auto max-w-[1400px] px-6 pb-20 sm:px-10 sm:pb-28">
              <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
                <Link
                  href={href}
                  aria-label={name}
                  className={`wv-rise wv-ph wv-zoom relative block aspect-[3/4] w-full overflow-hidden ${reversed ? 'lg:order-2' : ''}`}
                >
                  {lookImage && (
                    <Image src={lookImage} alt={name} fill priority={i === 0} sizes="(max-width: 1024px) 100vw, 50vw" className="object-cover" />
                  )}
                </Link>
                <div className={`wv-rise wv-delay-1 ${reversed ? 'lg:order-1' : ''}`}>
                  <p className="text-[12px] uppercase tabular-nums tracking-[0.2em]" style={{color: MUTED}}>
                    {t('look')} {String(i + 1).padStart(2, '0')}
                  </p>
                  <h2 className="mt-4 font-display text-[30px] font-light leading-tight tracking-tight sm:text-[36px]">{name}</h2>
                  <p className="mt-4 max-w-sm text-[14px] leading-relaxed" style={{color: MUTED}}>{desc}</p>
                  {/* min-h-11 → 44px tap floor (this is the primary shop-this-look
                      CTA); mt-4 trims the visual gap the taller box would add. */}
                  <Link
                    href={href}
                    className="mt-4 inline-flex min-h-11 items-center text-[12px] uppercase tracking-[0.2em] transition-opacity duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-65 active:opacity-65 motion-reduce:transition-none"
                    style={{color: INK}}
                  >
                    {t('shopLook')} →
                  </Link>
                </div>
              </div>
            </section>
          );
        })}
      </main>
    </>
  );
}
