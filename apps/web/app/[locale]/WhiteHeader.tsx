'use client';

import Link from '@/components/loading/LoadingLink';
import type {ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import Image from 'next/image';
import WhiteMobileMenu from './WhiteMobileMenu';
import GiveawayBanner from './GiveawayBanner';
import {SITE_NOTICE_BANNER_ENABLED} from './siteNotice';
import {HAIR} from './wv-palette';
import {useWhiteSearch} from './WhiteSearchContext';

// Variant 2 "White" — shared sticky header. Owns the chrome (blur, hairline,
// padding) and the flex-1 left/right slots that keep the REINASLEO wordmark
// dead-centre on every page; each page passes its own left/right content.

export default function WhiteHeader({locale, left, mobileLeft, right, activeCat, noticeBannerEnabled = SITE_NOTICE_BANNER_ENABLED}: {locale: string; left: ReactNode; mobileLeft?: ReactNode; right: ReactNode; activeCat?: string; noticeBannerEnabled?: boolean}) {
  const pathname = usePathname();
  const t = useTranslations('white.header');
  const home = `/${locale}`;
  // Dynamic bar: hides on scroll down past the hero's edge, returns the moment
  // the reader scrolls up. rAF-throttled; the drawer keeps it pinned via the
  // body scroll-lock (no scroll events while open).
  const [hidden, setHidden] = useState(false);
  const [giveawayOpen, setGiveawayOpen] = useState(false);
  const bannerModalOpen = noticeBannerEnabled && giveawayOpen;
  const {open: searchOpen, drawerMounted: searchDrawerMounted} = useWhiteSearch();
  const searchActive = searchOpen || searchDrawerMounted;
  const pinned = bannerModalOpen || searchActive;
  const [headerHeight, setHeaderHeight] = useState(0);
  const headerRef = useRef<HTMLElement>(null);
  const lastY = useRef(0);
  useLayoutEffect(() => {
    if (!noticeBannerEnabled && !pinned) return;
    const header = headerRef.current;
    if (!header) return;
    const measure = () => setHeaderHeight(header.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [noticeBannerEnabled, pinned]);
  useEffect(() => {
    setHidden(false);
    lastY.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [pathname]);
  useEffect(() => {
    if (pinned) { setHidden(false); return; }
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        const delta = y - lastY.current;
        if (y < 96) setHidden(false);
        else if (delta > 6) setHidden(true);
        else if (delta < -6) setHidden(false);
        lastY.current = y;
      });
    };
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [pinned]);
  const headerHidden = !pinned && hidden;
  return (
    <>
    <header ref={headerRef} data-white-header="" data-header-hidden={headerHidden ? 'true' : 'false'} className={`sticky top-0 ${searchActive ? 'z-[1110]' : 'z-50'} backdrop-blur-md transition-[transform,background-color] duration-[420ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none`} style={{background: searchActive ? 'var(--wv-bg, #ffffff)' : 'var(--wv-header-bg, rgba(255,255,255,0.78))', borderBottom: `1px solid ${HAIR}`, transform: headerHidden ? 'translateY(-100%)' : 'translateY(0)', ...(pinned ? {position: 'fixed', left: 0, width: 'calc(100% - var(--removed-body-scroll-bar-size, 0px))'} : {})}}>
      {/* Skip-link: first focusable element so keyboard users bypass the repeated
          nav straight to <main id="wv-main"> (WCAG 2.4.1). */}
      <Link
        href="#wv-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-[var(--wv-ink)] focus:px-4 focus:py-2 focus:text-[11px] focus:uppercase focus:tracking-[0.18em] focus:text-[var(--wv-ink-inv)]"
      >
        {t('skipToContent')}
      </Link>
      {noticeBannerEnabled && <GiveawayBanner locale={locale} onModalChange={setGiveawayOpen} />}
      {/* px-6 through the md band: the wordmark's wide tracking leaves the
          equal-split side slots ~178px each at 768, and the ru action labels
          need every pixel of it — full px-10 returns at lg. */}
      <div className="flex items-center justify-between px-3 py-0.5 sm:px-4 sm:py-1 lg:px-5">
        <div className="flex flex-1 items-center justify-start">
          {/* The side drawer is the navigation at every width. */}
          <WhiteMobileMenu locale={locale} activeCat={activeCat} />
          {mobileLeft ? <div className="flex items-center md:hidden">{mobileLeft}</div> : null}
          <div className="hidden items-center md:flex">{left}</div>
        </div>
        <Link
          href={home}
          onClick={(e) => {
            // On the home page the wordmark scrolls to top instead of a no-op
            // navigation.
            if (pathname !== home) return;
            e.preventDefault();
            window.scrollTo({top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
          }}
          // min-h-11: ссылка обнимала саму картинку и была 114×19 — в неё
          // попадали мимо. Высота строки шапки от этого не меняется: её и
          // так задаёт бургер в 44 px, стоящий рядом.
          className="flex min-h-11 shrink-0 items-center"
          aria-label="REINASLEO"
        >
          {/* The brand mark — the name with the diamond set in the O.
              eager, не priority: priority ставит preload на каждой странице,
              и на части из них браузер ругался «preloaded but not used»
              (вычистка 26.09). Знак — крошечный SVG, не LCP; грузится сразу
              и без предзагрузки. */}
          <Image src="/logos/name-mark-black.svg" alt="REINASLEO" width={1038} height={174} loading="eager" className="wv-logo-light h-[19px] w-auto sm:h-[20px]" />
          <Image src="/logos/name-mark-white.svg" alt="REINASLEO" width={1038} height={174} loading="eager" className="wv-logo-dark h-[19px] w-auto sm:h-[20px]" />
        </Link>
        <div className="flex flex-1 items-center justify-end">{right}</div>
      </div>
    </header>
    {pinned && <div aria-hidden="true" style={{height: headerHeight}} />}
    </>
  );
}
