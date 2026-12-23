'use client';

import Link from '@/components/loading/LoadingLink';
import Image from 'next/image';
import {useEffect, useRef, useState, type RefObject} from 'react';
import {createPortal} from 'react-dom';
import {usePathname} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '../../components/ui/button';
import {ScrollFade} from '../../components/ui/scroll-fade';
import {useFocusTrap} from '../../lib/useFocusTrap';
import {useWhiteAuth} from '../../hooks/useWhiteAuth';
import {useMountTransition} from '../../lib/useMountTransition';
import {WHITE_CATS, whiteCatLabel} from '../../lib/catalogue/select';
import {BG, INK, MUTED, HAIR} from './wv-palette';
import {useWhiteSearch} from './WhiteSearchContext';
import styles from './WhiteMobileMenu.module.css';

// Variant 2 "White" — a left side drawer (owner redesign). Slides in over a
// dimmed home rather than a full-screen list: reads as a boutique, keeps the
// shopper's place. Large left-aligned Cormorant category links (no index
// numbers — navigation isn't a sequence), a lookbook image gives the drawer a
// point of view, signal accent only on the active route. Slide is CSS +
// reduced-motion safe. Focus-trapped; ESC + scroll-lock (restores the white
// portal's own lock); focus returns to the hamburger on close (WCAG 2.4.3).

const SLIDE_MS = 380;

type TriggerBox = {left: number; top: number; width: number; height: number};

function BurgerIcon({open}: {open: boolean}) {
  return (
    <span aria-hidden="true" className="wv-burger" data-open={open ? 'true' : 'false'}>
      <span className="wv-burger-bar wv-burger-top" />
      <span className="wv-burger-bar wv-burger-mid" />
      <span className="wv-burger-bar wv-burger-bot" />
    </span>
  );
}

function WhiteMobileMenuDrawer({
  locale,
  activeCat,
  panelRef,
  closeRef,
  open,
  entered,
  triggerBox,
  onClose,
  onBackdropClose,
}: {
  locale: string;
  activeCat?: string | null;
  panelRef: RefObject<HTMLDivElement | null>;
  closeRef: RefObject<HTMLButtonElement | null>;
  open: boolean;
  entered: boolean;
  triggerBox: TriggerBox | null;
  onClose: (byKeyboard: boolean) => void;
  onBackdropClose: () => void;
}) {
  const t = useTranslations('white.menu');
  const {user} = useWhiteAuth();
  const pathname = usePathname();

  // Sets sit second, right after the shop and set in the same display type as
  // the categories. They were a line of 11px caps in the service list below,
  // which is where a shipping page belongs — but a made-up look is the thing
  // this house is actually known for, and the menu should say so.
  const links = [
    {key: 'all', label: t('shop'), href: `/${locale}/shop`},
    {key: 'sets', label: t('sets'), href: `/${locale}/sets`},
    ...WHITE_CATS.map((c) => ({key: c, label: whiteCatLabel(c, locale), href: `/${locale}/shop?cat=${c}`})),
  ];

  // Secondary tier — service pages, stacked under the categories.
  const secondary = [
    {key: 'lookbook', label: t('lookbook'), href: `/${locale}/lookbook`},
    {key: 'contact', label: t('contact'), href: `/${locale}/contact`},
    {key: 'delivery', label: t('delivery'), href: `/${locale}/delivery`},
    {key: 'care', label: t('care'), href: `/${locale}/care`},
  ];

  return (
    <>
      {/* Scrim — dims the home behind and closes on tap. */}
      <div
        aria-hidden="true"
        onClick={onBackdropClose}
        className={`fixed inset-0 z-[1200] backdrop-blur-[1px] transition-opacity motion-reduce:transition-none ${open ? '' : 'pointer-events-none'}`}
        style={{background: 'var(--wv-scrim, rgba(28,23,20,0.30))', opacity: entered ? 1 : 0, transitionDuration: entered ? '380ms' : '300ms', transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)'}}
      />
      <aside
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-label={t('menu')}
        data-drawer-state={entered ? 'open' : 'closing'}
        className={`wv-root fixed inset-y-0 left-0 z-[1201] flex w-[87%] max-w-[420px] flex-col font-sans antialiased ${styles.panel} ${open ? '' : 'pointer-events-none'}`}
        style={{color: INK}}
      >
        {/* Keep the close control pinned to the trigger coordinates on top of
            the sliding surface (z-10) and first in DOM order so Tab from the
            dialog lands on Close first (WCAG 2.4.3). Because <aside> carries no
            transform, the fixed button stays anchored while .surface slides. */}
        <button
          ref={closeRef}
          type="button"
          onClick={(event) => onClose(event.detail === 0)}
          aria-label={t('close')}
          style={{
            WebkitTapHighlightColor: 'transparent',
            left: triggerBox ? `${triggerBox.left}px` : '16px',
            top: triggerBox ? `${triggerBox.top}px` : '4px',
            width: triggerBox && triggerBox.width > 0 ? `${triggerBox.width}px` : undefined,
            height: triggerBox && triggerBox.height > 0 ? `${triggerBox.height}px` : undefined,
          }}
          className="wv-twin fixed z-10 flex h-11 w-11 items-center justify-center transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <BurgerIcon open={entered} />
        </button>

        <div
          data-drawer-surface=""
          className={`${styles.surface} flex flex-col motion-reduce:transition-none`}
          style={{
            background: BG,
            color: INK,
            boxShadow: '30px 0 60px -30px var(--wv-shadow, rgba(28,23,20,0.5))',
            transform: entered ? 'translate3d(0, 0, 0)' : 'translate3d(-100%, 0, 0)',
            transitionProperty: 'transform',
            transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
            transitionDuration: entered ? '460ms' : '340ms',
          }}
        >
          <div aria-hidden="true" className={styles.rail} style={{height: `${Math.max(48, (triggerBox?.top ?? 0) + 48)}px`}} />
          <ScrollFade className={styles.scroller}>
            {/* The mark over the wordmark, both centred. Left-aligned it shared
                the corner with the X and had to be pushed down the panel to
                clear it; centred it has the width to itself, and the drawer
                opens on the house rather than on a corner of it. */}
            <div className={`flex shrink-0 flex-col px-6 pb-1 pt-4 ${styles.brand}`}>
              <div className={`flex flex-col items-center gap-3 ${styles.brandMarks}`}>
                <Image src="/logos/icon-black.svg" alt="" aria-hidden="true" width={1000} height={1000} className={`wv-logo-light h-12 w-12 ${styles.brandIcon}`} />
                <Image src="/logos/icon-white.svg" alt="" aria-hidden="true" width={1000} height={1000} className={`wv-logo-dark h-12 w-12 ${styles.brandIcon}`} />
                <Image src="/logos/name-black.svg" alt="REINASLEO" width={1026} height={162} className={`wv-logo-light h-[25px] w-auto ${styles.brandName}`} />
                <Image src="/logos/name-white.svg" alt="" aria-hidden="true" width={1026} height={162} className={`wv-logo-dark h-[25px] w-auto ${styles.brandName}`} />
              </div>
              {/* A short rule between the house and the hello. Without it the two
                  ran together as one line — "REINASLEO добро пожаловать" — when
                  the second is a greeting that carries the visitor's own name. */}
              <span aria-hidden="true" className={`mx-auto mt-4 block h-px w-8 ${styles.brandRule}`} style={{background: INK, opacity: 0.28}} />
              {/* A personal hello right under the brand — the account is one tap
                  away. The greeting reads larger and the sign-in sits below it on
                  its own line, roomier to the touch. */}
              <div className={`wv-menu-item mt-4 flex flex-col items-center gap-3 ${styles.greeting}`} style={{transitionDelay: '30ms'}}>
                <span className="text-[17px] leading-snug md:text-[19px]" style={{color: INK}}>
                  {user ? t('welcomeName', {name: user.name}) : t('welcome')}
                </span>
                <Button asChild variant="white" size="white" className={`w-full ${styles.accountButton}`}>
                  <Link href={`/${locale}/account`} onClick={onBackdropClose}>
                    <span>{user ? t('toAccount') : t('signIn')}</span>
                  </Link>
                </Button>
              </div>
            </div>

            {/* The category rows share spare height; the whole menu scrolls
                together when the viewport cannot fit every minimum target. */}
            <nav className={`flex min-h-0 flex-1 flex-col overflow-y-auto px-6 ${styles.nav}`}>
              <div className={`flex w-full flex-col pb-6 pt-1 ${styles.primary}`}>
                {links.map((l) => {
                  // Sets is a page of its own, so it answers to the path; the
                  // rest are filters on the shop and answer to the category.
                  const active = l.key === 'sets' ? pathname === l.href : activeCat != null && l.key === activeCat;
                  return (
                    <Link
                      key={l.key}
                      href={l.href}
                      onClick={onBackdropClose}
                      aria-current={active ? 'page' : undefined}
                      className="wv-menu-item wv-menu-link flex min-h-11 items-center font-display text-[26px] font-light tracking-[-0.01em] md:text-[30px]"
                      style={{color: active ? INK : MUTED, fontWeight: active ? 500 : 300, transitionDelay: `${50 + links.indexOf(l) * 24}ms`}}
                    >
                      <span className="wv-menu-label">{l.label}</span>
                    </Link>
                  );
                })}
              </div>
            </nav>

            {/* Service pages — small stacked rows, each arriving on the same
                cadence as the categories above. */}
            <div className={`mx-6 flex shrink-0 flex-col border-t pb-1 pt-2 ${styles.secondary}`} style={{borderColor: HAIR}}>
              {secondary.map((sc, i) => {
                const active = pathname === sc.href;
                return (
                  <Link
                    key={sc.key}
                    href={sc.href}
                    onClick={onBackdropClose}
                    aria-current={active ? 'page' : undefined}
                    // Строка во всю ширину панели, а не по ширине слова:
                    // «FAQ» занимал 24×32, и мимо него промахивались в обе
                    // стороны. Кегль и вид не трогаем — подчёркивание рисуется
                    // под буквами, а не под коробкой, поэтому на глаз строка
                    // осталась той же; шире стала только зона нажатия.
                    className="wv-menu-item wv-link flex min-h-11 items-center self-stretch text-[11px] uppercase tracking-[0.12em] md:text-[12px]"
                    style={{color: active ? INK : MUTED, fontWeight: active ? 600 : 400, textDecoration: active ? 'underline' : 'none', textUnderlineOffset: '3px', textDecorationThickness: '1px', transitionDelay: `${150 + i * 20}ms`}}
                  >
                    <span className="wv-link-ink">{sc.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className={`wv-menu-item mx-6 mt-3 flex shrink-0 flex-wrap items-center gap-x-4 border-t pb-6 pt-3 text-[12px] uppercase tracking-[0.12em] md:gap-6 md:text-[13px] ${styles.bottom}`} style={{transitionDelay: '210ms', borderColor: HAIR, color: INK}}>
              <Link href={`/${locale}/account`} onClick={onBackdropClose} className="wv-link inline-flex min-h-11 items-center">
                <span className="wv-link-ink">{t('account')}</span>
              </Link>
              <Link href={`/${locale}/favourites`} onClick={onBackdropClose} className="wv-link inline-flex min-h-11 items-center">
                <span className="wv-link-ink">{t('saved')}</span>
              </Link>
              <Link href={`/${locale}/bag`} onClick={onBackdropClose} className="wv-link inline-flex min-h-11 items-center">
                <span className="wv-link-ink">{t('bag')}</span>
              </Link>
            </div>
          </ScrollFade>
        </div>
      </aside>
    </>
  );
}

export default function WhiteMobileMenu({locale, activeCat}: {locale: string; activeCat?: string | null}) {
  const [open, setOpen] = useState(false);
  const {open: searchOpen, closeSearch} = useWhiteSearch();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [portalReady, setPortalReady] = useState(false);
  // Where the header's burger actually is, so the stand-in can sit on top of it
  // rather than at a hardcoded offset that drifts with the header's padding.
  const [triggerBox, setTriggerBox] = useState<TriggerBox | null>(null);
  // Focus returns to the burger only for keyboard closes; a pointer close would
  // paint the focus ring for no reason.
  const closedByKeyboard = useRef(false);
  const {mounted: shown, entered} = useMountTransition(open, SLIDE_MS);
  const t = useTranslations('white.menu');

  useFocusTrap(panelRef, open, {returnFocus: false});

  useEffect(() => setPortalReady(true), []);

  useEffect(() => {
    if (shown) {
      document.documentElement.dataset.drawerOpen = '1';
      return () => {
        delete document.documentElement.dataset.drawerOpen;
      };
    }
    delete document.documentElement.dataset.drawerOpen;
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    const measureTrigger = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (r) setTriggerBox({left: r.left, top: r.top, width: r.width, height: r.height});
    };
    window.addEventListener('resize', measureTrigger);
    return () => window.removeEventListener('resize', measureTrigger);
  }, [shown]);

  useEffect(() => {
    if (!open) return;
    // The hamburger is always mounted, so capturing it here is stable; copying to
    // a local keeps the cleanup honest (no stale-ref lint warning).
    const trigger = triggerRef.current;
    // The page itself scrolls the window, so the drawer owns body scroll-lock on
    // every White page, so restore whatever was there — writing '' would unlock
    // the page behind the still-mounted portal for the rest of the session.
    const prevOverflow = document.body.style.overflow;
    const prevRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closedByKeyboard.current = true;
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.documentElement.style.overflow = prevRootOverflow;
      document.removeEventListener('keydown', onKey);
      // WCAG 2.4.3 — focus order: hand focus back to the trigger, but only for
      // keyboard closes; pointer users would just see a ring appear.
      if (closedByKeyboard.current) trigger?.focus({preventScroll: true});
      closedByKeyboard.current = false;
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (searchOpen) closeSearch(false);
          const r = triggerRef.current?.getBoundingClientRect();
          if (r) setTriggerBox({left: r.left, top: r.top, width: r.width, height: r.height});
          setOpen(true);
        }}
        aria-expanded={open}
        aria-label={t('openMenu')}
        style={{WebkitTapHighlightColor: 'transparent'}}
        className={`-ml-2 flex h-11 w-11 shrink-0 items-center justify-center transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${shown ? 'opacity-0 pointer-events-none' : ''}`}
      >
        <BurgerIcon open={false} />
      </button>

      {portalReady && shown && createPortal(
        <WhiteMobileMenuDrawer
          locale={locale}
          activeCat={activeCat}
          panelRef={panelRef}
          closeRef={closeRef}
          open={open}
          entered={entered}
          triggerBox={triggerBox}
          onClose={(byKeyboard) => {
            if (byKeyboard) closedByKeyboard.current = true;
            setOpen(false);
          }}
          onBackdropClose={() => setOpen(false)}
        />,
        document.body,
      )}
    </>
  );
}
