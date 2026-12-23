'use client';

import {Suspense, type ReactNode} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {useWhiteBag} from '../../hooks/useWhiteBag';
import {useWhiteFavourites} from '../../hooks/useWhiteFavourites';
import WhiteHeader from './WhiteHeader';
import WhiteHeaderActions from './WhiteHeaderActions';
import WhiteFooter from './WhiteFooter';
import {BG, INK} from './wv-palette';
import type {SocialLink} from '../../lib/site/socials';

// The storefront chrome lives in the layout: one header and one footer that
// survive page navigations, so the bar never re-mounts (no blink) while the
// pages change underneath.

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
      right={<WhiteHeaderActions locale={locale} favCount={favCount} count={count} current={currentAction} search={!onShop} />}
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
      right={<WhiteHeaderActions locale={locale} favCount={favCount} count={count} current={currentAction} search={!onShop} />}
    />
  );

  return (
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
  );
}
