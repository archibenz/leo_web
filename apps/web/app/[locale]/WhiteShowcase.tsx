'use client';

import Link from '@/components/loading/LoadingLink';
import {Fragment, useEffect, useRef} from 'react';
import {useTranslations} from 'next-intl';
import WhiteProductCard from './WhiteProductCard';
import WhiteTicker from './WhiteTicker';
import WhiteHeroVideo from './WhiteHeroVideo';
import {MUTED, HAIR} from './wv-palette';
import {WhiteArrow} from './wv-icons';
import EditableSection from '../../components/editor/EditableSection';
import {useVisibleVideo} from '../../lib/useVisibleVideo';
import type {StorefrontSection, WhiteProduct} from '../../lib/catalogue/types';

// Variant 2 "White" showcase. Rendered through a portal to document.body so the
// fixed full-bleed surface escapes the gradient layout's `main.z-40` stacking
// context and fully covers the dark chrome — letting both design directions be
// compared on one deploy at /<locale>. Imagery is placeholder (editorial
// shots arrive via the loop / Higgsfield). CSS-only motion (reduced-motion safe).
//
// The edit and the two media blocks arrive as props from the server page. The
// bundled copy and files stay as the fallback: an empty sections table must
// leave a working landing page, not a blank band.

// Today's files, kept as the fallback for a storefront with no sections yet.
const HERO_POSTER = '/images/white/hero-mark2.jpg';
const HERO_POSTER_AVIF = '/images/white/hero-mark2.avif';
const HERO_POSTER_WEBP = '/images/white/hero-mark2.webp';
const HERO_VIDEO = '/videos/white/hero-mark2.mp4';
const HERO_POSTER_DESKTOP = '/images/white/hero-desktop.jpg';
const HERO_POSTER_DESKTOP_AVIF = '/images/white/hero-desktop.avif';
const HERO_POSTER_DESKTOP_WEBP = '/images/white/hero-desktop.webp';
const HERO_VIDEO_DESKTOP = '/videos/white/hero-desktop.mp4';
const SETS_POSTER = '/images/white/sets-static.jpg';
const SETS_POSTER_WEBP = '/images/white/sets-static.webp';
const SETS_VIDEO = '/videos/white/sets-static.mp4';

export default function WhiteShowcase({locale, featured, hero, setsTeaser, ticker, nonce}: {
  locale: string;
  featured: WhiteProduct[];
  hero?: StorefrontSection;
  setsTeaser?: StorefrontSection;
  ticker?: StorefrontSection;
  /** Тот же поразовый nonce, которым подписаны JSON-LD на этой странице. */
  nonce?: string;
}) {
  const setsVideoRef = useRef<HTMLVideoElement>(null);
  const t = useTranslations('white.landing');
  const ts = useTranslations('white.sets');
  const ru = locale === 'ru';

  const heroPoster = hero?.posterUrl ?? HERO_POSTER;
  const heroVideo = hero?.videoUrl ?? HERO_VIDEO;
  const heroPosterDesktop = hero?.posterDesktopUrl ?? HERO_POSTER_DESKTOP;
  const heroVideoDesktop = hero?.videoDesktopUrl ?? HERO_VIDEO_DESKTOP;
  const heroEyebrow = (ru ? hero?.eyebrowRu : hero?.eyebrowEn) ?? t('season');
  // Headlines are stored as one string, the line breaks included, so rewording
  // the hero is a row in the database and not a component change.
  const heroHeadline = ru ? hero?.headlineRu : hero?.headlineEn;
  const heroLines = heroHeadline ? heroHeadline.split('\n') : [t('heroLine1'), t('heroLine2')];

  const setsPoster = setsTeaser?.posterUrl ?? SETS_POSTER;
  const setsPosterEffective = setsPoster === SETS_POSTER ? SETS_POSTER_WEBP : setsPoster;
  const setsVideo = setsTeaser?.videoUrl ?? SETS_VIDEO;
  const setsEyebrow = (ru ? setsTeaser?.eyebrowRu : setsTeaser?.eyebrowEn) ?? ts('eyebrow');
  const setsHeadline = ru ? setsTeaser?.headlineRu : setsTeaser?.headlineEn;
  const setsLines = setsHeadline ? setsHeadline.split('\n') : [ts('landingTitle1'), ts('landingTitle2')];
  const setsBody = (ru ? setsTeaser?.bodyRu : setsTeaser?.bodyEn) ?? ts('landingBody');

  // The landing renders in a fixed overflow-y-auto portal, so native hash
  // scrolling (#wv-atelier / #wv-edit from the footer) doesn't move the inner
  // container — scrollIntoView does. Run on mount (deep-link) + on hashchange
  // (same-page footer clicks). Reduced-motion → instant.
  useEffect(() => {
        const toHash = () => {
      const id = window.location.hash.slice(1);
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'});
    };
    toHash();
    window.addEventListener('hashchange', toHash);
    return () => window.removeEventListener('hashchange', toHash);
  }, []);

  // Preload near the viewport; playback waits until the film is on screen.
  useVisibleVideo(setsVideoRef, setsVideo, setsPosterEffective);

  return (
    <>
      {heroPosterDesktop === HERO_POSTER_DESKTOP && (
        <link
          rel="preload"
          as="image"
          href={HERO_POSTER_DESKTOP_AVIF}
          type="image/avif"
          media="(min-width: 1024px)"
          fetchPriority="high"
        />
      )}
      {heroPoster === HERO_POSTER && (
        <link
          rel="preload"
          as="image"
          href={HERO_POSTER_AVIF}
          type="image/avif"
          media="(max-width: 1023px)"
          fetchPriority="high"
        />
      )}

      {/* Under the header, above the hero — a calm strip, not a promo insert.
          A ticker used to live on this page and was removed on purpose (see
          the house-line comment lower down); this one earns its place back
          by staying out of the way when the owner has nothing to announce. */}
      <EditableSection section={ticker} label="Бегущая строка">
        <WhiteTicker locale={locale} items={ticker?.items} />
      </EditableSection>

      <main id="wv-main" tabIndex={-1} style={{outline: 'none'}}>
      {/* Hero — a full-bleed fashion-film loop with the season + line set over
          its base. */}
      <EditableSection section={hero} label="Герой">
      <section className="wv-ph relative h-[82vh] min-h-[540px] w-full overflow-hidden">
        {/* The season banner is a quiet fashion-film loop; the still frame
            below (the <picture>) is the poster, so slow networks and
            reduced-motion see the photo — and it's what's on screen for the
            entire gap before the first video frame is ready.

            Two cuts of the film, because the band is a different shape on each.
            A phone gets the 3:4 portrait; a desktop is a ~2:1 letterbox, and
            filling it from the portrait file meant scaling 1080px of width up
            by nearly two, which is what made it look soft. The wide cut is its
            own shot at 2160px. Picked once on mount, not re-checked on resize —
            nobody resizes a window across that boundary mid-visit. */}
        {/* `poster` takes one value and the server can't know the viewport, so
            the still frame is its own layer instead of a video attribute —
            `<picture><source media>` is evaluated before any script runs and
            works the same in every engine, Safari included (measured; the
            video below can't say the same about `media` on its own
            <source>, which is why it no longer has one). Sits under the
            video, same box, pixel for pixel; the video paints over it the
            moment it has a frame to show, exactly like `poster` used to.
            Plain `<img>` on purpose, not next/image: art direction that
            swaps the whole file per media query has no next/image
            equivalent — this is the one deliberate exception to the
            project's "raster goes through next/image" rule. */}
        <picture aria-hidden="true">
          {heroPosterDesktop === HERO_POSTER_DESKTOP && (
            <>
              <source media="(min-width: 1024px)" srcSet={HERO_POSTER_DESKTOP_AVIF} type="image/avif" />
              <source media="(min-width: 1024px)" srcSet={HERO_POSTER_DESKTOP_WEBP} type="image/webp" />
            </>
          )}
          <source media="(min-width: 1024px)" srcSet={heroPosterDesktop} />
          {heroPoster === HERO_POSTER && (
            <>
              <source srcSet={HERO_POSTER_AVIF} type="image/avif" />
              <source srcSet={HERO_POSTER_WEBP} type="image/webp" />
            </>
          )}
          {/* fetchPriority="high" — приоритетный постер первого экрана,
              загружаемый до отложенных сценариев, пока подгружается видео. */}
          <img
            src={heroPoster}
            alt=""
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover object-[50%_22%]"
          />
        </picture>
        {/* JS selects one source: Safari ignores media on video/source. The
            colocated controller survives editor wrapper remounts. */}
        <WhiteHeroVideo source={heroVideo} desktopSource={heroVideoDesktop} nonce={nonce} />
        {/* The scrim carries the text contrast on its own so any Higgsfield shot
            (however light in its lower third) keeps the white type AA-legible —
            it ramps to a firm base across the bottom band where the text sits,
            not just at the very edge. A soft text-shadow is a belt-and-braces
            backstop. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(180deg,rgba(28,23,20,0.06)_0%,rgba(28,23,20,0)_22%,rgba(28,23,20,0.52)_58%,rgba(28,23,20,0.82)_100%)]"
        />
        {/* The whole banner opens the collection, not just the button under it —
            a full-bleed image that looks clickable and isn't is its own small
            frustration. It sits as a sibling layer rather than a wrapper because
            the CTA below is itself an anchor, and an anchor inside an anchor is
            invalid markup that browsers silently unnest. The text block above
            carries a higher z-index so the button keeps its own click. */}
        {/* Hidden from assistive tech and from the tab order on purpose: it is
            the same destination as the button below, and announcing "shop the
            collection" twice is worse than not announcing this layer at all.
            Keyboard and screen-reader users get there through the CTA. */}
        <Link
          href={`/${locale}/shop`}
          aria-hidden="true"
          tabIndex={-1}
          className="absolute inset-0 z-[5]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[6] px-6 pb-12 [text-shadow:0_1px_26px_rgba(28,23,20,0.5)] sm:px-10 sm:pb-16">
          <p className="text-[11px] uppercase tracking-[0.34em] text-white">{heroEyebrow}</p>
          <h1 className="mt-4 font-display text-[clamp(54px,15vw,96px)] font-light leading-[0.9] tracking-[-0.015em] text-white">
            {heroLines.map((line, i) => (
              <Fragment key={i}>
                {i > 0 && <>{' '}<br /></>}
                {i === 0 ? line : <span className="italic text-white/85">{line}</span>}
              </Fragment>
            ))}
          </h1>
          {/* pointer-events return here: the wrapper above releases them so the
              banner-wide link underneath stays reachable across the whole scrim. */}
          <Link
            href={`/${locale}/shop`}
            className="wv-btn wv-btn--light wv-hero-cta wv-arrow-link pointer-events-auto mt-8 gap-3 px-9 py-4 [text-shadow:none]"
          >
            {t('shopCollection')}
            <WhiteArrow />
          </Link>
        </div>
      </section>
      </EditableSection>

      {/* Editorial divider */}
      <section id="wv-edit" className="mx-auto max-w-[1400px] scroll-mt-24 px-6 sm:px-10">
        {/* The heading stands alone — the line under it described the selection
            in words the six photographs below say better. */}
        <div className="border-t py-14" style={{borderColor: HAIR}}>
          <h2 className="font-display text-[28px] font-light tracking-tight sm:text-[34px]">{t('theEdit')}</h2>
        </div>
      </section>

      {/* Product grid — 2/3 portrait cards */}
      <section className="mx-auto max-w-[1400px] pb-24 sm:px-10">
        <div className="grid grid-cols-1 gap-y-10 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-14 lg:grid-cols-3 lg:gap-x-10 lg:gap-y-16">
          {featured.map((p, i) => (
            <WhiteProductCard key={p.key} locale={locale} product={p} index={i} rise={false} bleed imageSizes="(min-width: 1400px) 413px, (min-width: 1024px) calc(33.334vw - 54px), (min-width: 640px) calc(50vw - 56px), 100vw" />
          ))}
        </div>
      </section>

      {/* House line — one oversized editorial statement, the brand philosophy in
          a single breath. Replaces the busy marquee; the calm is the point. */}
      <section className="mx-auto max-w-[1100px] border-t px-6 py-24 sm:px-10 sm:py-32" style={{borderColor: HAIR}}>
        <p className="mx-auto max-w-[760px] text-center font-display text-[clamp(30px,7.5vw,54px)] font-light italic leading-[1.12] tracking-[-0.01em]">
          {t('houseLine')}
        </p>
      </section>

      {/* Lookbook — editorial brand statement */}
      <EditableSection section={setsTeaser} label="Блок образов">
      <section id="wv-atelier" className="mt-8 scroll-mt-24 border-t pt-12 pb-16 sm:mt-12 sm:pt-16 sm:pb-24 lg:pt-20 lg:pb-28" style={{borderColor: HAIR}}>
        {/* Full-width: the photograph runs to the left edge of the screen with no
            frame around it; the copy column keeps its own padding so it stays
            readable however wide the display. */}
        <div className="mx-auto grid max-w-[1400px] items-center gap-0 sm:px-10 lg:grid-cols-2 lg:gap-12">
          {/* 3:4 on both breakpoints — the film's own ratio, so it plays whole
              with nothing cropped away. A fixed ratio rather than stretching to
              the copy column: left to stretch, the cell grew wider with the
              viewport and on a 2560 display cut the models off at the shins.
              Portrait also buys height on a phone, where the three of them need
              to read as near, not as a group seen across a room.
              Capped at 560px on a desktop: at half of a wide viewport the film
              stood 960px tall, and beside something that size the copy next to
              it read as fine print. */}
          <div className="relative mx-auto aspect-[3/4] w-full overflow-hidden lg:max-w-[560px]">
            {/* Keep the media opaque: a scroll reveal can hide advancing frames.
                Loading nearby and playing on screen have separate observers. */}
            <video
              ref={setsVideoRef}
              muted
              loop
              playsInline
              preload="none"
              poster={setsPosterEffective}
              data-poster={setsPosterEffective}
              aria-label={setsLines[0]}
              className="absolute inset-0 h-full w-full object-cover"
            >
              <source src={setsVideo} type="video/mp4" />
            </video>
            {/* The film opens the sets too. Nothing interactive sits inside this
                cell, so a plain overlay link is enough — no nesting to work
                around like the hero. */}
            <Link
              href={`/${locale}/sets`}
              aria-hidden="true"
              tabIndex={-1}
              className="absolute inset-0"
            />
          </div>
          <div className="wv-rise wv-delay-1 flex flex-col justify-center px-6 pt-12 pb-2 sm:px-2 lg:px-10 lg:py-12 xl:px-16">
            <p className="mb-7 text-[11px] uppercase tracking-[0.32em]" style={{color: MUTED}}>{setsEyebrow}</p>
            <h2 className="font-display text-[30px] font-light leading-[1.1] tracking-tight sm:text-[40px]">
              {setsLines.map((line, i) => (
                <Fragment key={i}>
                  {i > 0 && <>{' '}<br /></>}
                  {i === 0 ? line : <span className="italic" style={{color: MUTED}}>{line}</span>}
                </Fragment>
              ))}
            </h2>
            <p className="mt-8 max-w-md text-[15px] leading-relaxed" style={{color: MUTED}}>
              {setsBody}
            </p>
            <Link href={`/${locale}/sets`} className="wv-btn wv-arrow-link mt-10 inline-flex items-center justify-center gap-3 self-start px-9 py-4 text-[12px] uppercase tracking-[0.2em]">
              {ts('explore')}
              <WhiteArrow />
            </Link>
          </div>
        </div>
      </section>
      </EditableSection>
      </main>
    </>
  );
}
