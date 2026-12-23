'use client';

import Link from '@/components/loading/LoadingLink';
import type {ReactNode} from 'react';
import {useTranslations} from 'next-intl';
import {MUTED, INK, SIGNAL} from './wv-palette';
import {whiteItemNoun} from './wv-i18n';
import {WhiteFavHeart, WhiteBagGlyph} from './wv-icons';
import {useWhiteSearch} from './WhiteSearchContext';

// Shared header right-slot. The thin-stroke heart and bag glyphs carry the
// actions at every width — quieter than spelled-out labels and they never
// crowd the wide-tracked wordmark. A non-zero count is a real signal → tiny
// SIGNAL-red number pinned to the glyph's corner. `current` marks the active
// page (renders a non-link span, like the old inline slots did on /bag and
// /favourites). Icons are static — nothing for reduced-motion to suppress.

type ActionKey = 'favourites' | 'bag';

const WRAP = 'wv-tap-sm relative flex h-11 w-11 shrink-0 items-center justify-center';

function Action({
  href,
  ariaLabel,
  isCurrent,
  icon,
  count,
}: {
  href: string;
  ariaLabel: string;
  isCurrent: boolean;
  icon: ReactNode;
  count: number;
}) {
  const inner = (
    <>
      {icon}
      {count > 0 && (
        <span className="absolute right-[8px] top-[5px] text-[10px] font-medium leading-none" style={{color: SIGNAL}}>
          {count}
        </span>
      )}
    </>
  );
  return isCurrent ? (
    // aria-label is prohibited on a plain span — the accessible name lives in
    // visually-hidden text instead.
    <span className={WRAP} style={{color: INK}} aria-current="page">
      {inner}
      <span aria-hidden="true" className="wv-nav-active-bar" />
      <span className="sr-only">{ariaLabel}</span>
    </span>
  ) : (
    <Link href={href} aria-label={ariaLabel} className={`${WRAP} transition-[color,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100`}>
      {inner}
    </Link>
  );
}

export default function WhiteHeaderActions({
  locale,
  favCount,
  count,
  current,
  search,
  onSearchClick,
  searchOpen,
}: {
  locale: string;
  favCount: number;
  count: number;
  current?: ActionKey;
  search?: boolean;
  onSearchClick?: () => void;
  searchOpen?: boolean;
}) {
  const t = useTranslations('white.header');
  const {toggleSearch, open: contextOpen, isProviderMounted} = useWhiteSearch();
  const isSearchExpanded = searchOpen ?? contextOpen;
  return (
    <div className="flex shrink-0 items-center gap-1" style={{color: MUTED}}>
      {search && (
        /* Same glyph language as the heart/bag; opens the global search drawer. */
        <button
          type="button"
          onClick={(e) => {
            if (onSearchClick) onSearchClick();
            else if (isProviderMounted) toggleSearch({byKeyboard: e.detail === 0});
          }}
          aria-label={t('searchCollection')}
          aria-haspopup="dialog"
          aria-expanded={isSearchExpanded}
          style={{color: isSearchExpanded ? INK : undefined, WebkitTapHighlightColor: 'transparent'}}
          className={`${WRAP} wv-header-icon-btn hidden transition-[color,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 md:flex`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M16.5 16.5 21 21" />
          </svg>
          {isSearchExpanded && <span aria-hidden="true" className="wv-nav-active-bar" />}
        </button>
      )}
      {/* Account is reached through the drawer at every width — no bar icon. */}
      <Action
        href={`/${locale}/favourites`}
        ariaLabel={`${t('saved')}, ${favCount} ${whiteItemNoun(favCount, locale)}`}
        isCurrent={current === 'favourites'}
        icon={<WhiteFavHeart filled={favCount > 0} size={18} fillColor={INK} />}
        count={0}
      />
      <Action
        href={`/${locale}/bag`}
        ariaLabel={`${t('bag')}, ${count} ${whiteItemNoun(count, locale)}`}
        isCurrent={current === 'bag'}
        icon={<WhiteBagGlyph count={count} />}
        count={0}
      />
    </div>
  );
}
