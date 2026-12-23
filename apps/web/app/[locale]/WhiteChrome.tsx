'use client';

import {Suspense, type ReactNode} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {useWhiteBag} from '../../hooks/useWhiteBag';
import {useWhiteFavourites} from '../../hooks/useWhiteFavourites';
import WhiteHeader from './WhiteHeader';
import WhiteHeaderActions from './WhiteHeaderActions';
import WhiteFooter from './WhiteFooter';
import {WhiteSearchProvider, useWhiteSearch} from './WhiteSearchContext';
import {BG, INK} from './wv-palette';
import type {SocialLink} from '../../lib/site/socials';

// The storefront chrome lives in the layout: one header and one footer that
// survive page navigations, so the bar never re-mounts (no blink) while the
// pages change underneath.

function MobileSearchButton() {
  const headerT = useTranslations('white.header');
  const {open, toggleSearch} = useWhiteSearch();
  return (
    <button
      type="button"
      onClick={(e) => toggleSearch({byKeyboard: e.detail === 0})}
      aria-label={headerT('searchCollection')}
      aria-haspopup="dialog"
      aria-expanded={open}
      style={{color: open ? INK : undefined, WebkitTapHighlightColor: 'transparent'}}
      className="ml-1 relative wv-tap-sm wv-header-icon-btn text-[var(--wv-muted)] flex h-11 w-11 shrink-0 items-center justify-center transition-[color,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="M16.5 16.5 21 21" />
      </svg>
      {open && <span aria-hidden="true" className="wv-nav-active-bar" />}
    </button>
  );
}

function WhiteChromeHeaderWithQuery({
  locale,
  onShop,
  currentAction,
  favCount,
  count,
}: {
  locale: string;
  onShop: boolean;
  currentAction?: 'favourites' | 'bag';
  favCount: number;
  count: number;
}) {
  const searchParams = useSearchParams();
  const activeCat = onShop ? (searchParams.get('cat') ?? 'all') : null;
  return (
    <WhiteHeader
      locale={locale}
      activeCat={activeCat ?? undefined}
      left={null}
      mobileLeft={<MobileSearchButton />}
      right={<WhiteHeaderActions locale={locale} favCount={favCount} count={count} current={currentAction} search />}
    />
  );
}

export default function WhiteChrome({locale, socials, children}: {locale: string; socials: readonly SocialLink[]; children: ReactNode}) {
  const {count} = useWhiteBag();
  const {count: favCount} = useWhiteFavourites();
  const pathname = usePathname();
  const onShop = /^\/[^/]+\/shop(?:\/|$)/.test(pathname);
  const currentAction: 'favourites' | 'bag' | undefined =
    /^\/[^/]+\/favourites(?:\/|$)/.test(pathname)
      ? 'favourites'
      : /^\/[^/]+\/bag(?:\/|$)/.test(pathname)
        ? 'bag'
        : undefined;
  const headerFallback = (
    <WhiteHeader
      locale={locale}
      left={null}
      mobileLeft={<MobileSearchButton />}
      right={<WhiteHeaderActions locale={locale} favCount={favCount} count={count} current={currentAction} search />}
    />
  );

  return (
    <WhiteSearchProvider locale={locale}>
      <div className="wv-root relative flex min-h-screen flex-col font-sans antialiased" style={{background: BG, color: INK}}>
        <Suspense fallback={headerFallback}>
          <WhiteChromeHeaderWithQuery locale={locale} onShop={onShop} currentAction={currentAction} favCount={favCount} count={count} />
        </Suspense>
        {/* wv-page: граница «страница, не шапка и не подвал» для e2e (см.
            e2e/tests/12-edit-switch.spec.ts) — режим правки не имеет права
            менять шапку, и спека проверяет это по области, а не по словам. */}
        <div id="wv-page" className="flex flex-1 flex-col">{children}</div>
        <WhiteFooter locale={locale} socials={socials} />
      </div>
    </WhiteSearchProvider>
  );
}
