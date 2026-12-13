'use client';

import * as Dialog from '@radix-ui/react-dialog';
import {usePathname, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Suspense, useEffect, useRef, useState} from 'react';
import {readEditCookie} from '../../components/editor/editCookie';
import AsciiChristmasTree from './AsciiChristmasTree';
import {WhiteExternalArrow} from './wv-icons';
import styles from './GiveawayBanner.module.css';

const RESULT_DAY_START = Date.UTC(2026, 11, 7); // Display policy, not an entry deadline.
const MAX_TIMEOUT = 2_147_483_647;
const GIVEAWAY_POST = 'https://www.instagram.com/p/DfzQYC_MY9Y/?psln=MTVrNjQ0MWFraHFvaQ==';
const SEEN_KEY = 'wv-giveaway-holiday-2026-seen';

function GiveawayBannerContent({locale, onModalChange}: {locale: string; onModalChange: (open: boolean) => void}) {
  const t = useTranslations('white.giveaway');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [pointerReturn, setPointerReturn] = useState(false);
  const [beforeResultDay, setBeforeResultDay] = useState(false);
  const [repeat, setRepeat] = useState(1);
  const attempted = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const unitRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const pointerClose = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const remaining = RESULT_DAY_START - Date.now();
      setBeforeResultDay(remaining > 0);
      if (remaining > 0) timer = setTimeout(refresh, Math.min(remaining, MAX_TIMEOUT));
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
    setClosing(false);
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const home = pathname === `/${locale}` || pathname === `/${locale}/`;
    const safeQuery = [...searchParams.keys()].every(key => key.startsWith('utm_'));
    if (!home || !safeQuery || attempted.current) return;
    try { if (readEditCookie()) return; } catch { return; }
    attempted.current = true;
    try {
      if (localStorage.getItem(SEEN_KEY)) return;
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // Storage unavailable: show once for this mounted chrome.
    }
    setOpen(true);
  }, [locale, pathname, searchParams]);

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);
  useEffect(() => { onModalChange(open); return () => onModalChange(false); }, [open, onModalChange]);
  useEffect(() => {
    const trigger = triggerRef.current;
    const unit = unitRef.current;
    if (!trigger || !unit) return;
    const measure = () => {
      const width = unit.getBoundingClientRect().width;
      if (!width) return;
      const count = Math.max(1, Math.ceil(trigger.clientWidth / width));
      setRepeat(count);
      trackRef.current?.style.setProperty('--marquee-duration', `${count * width / 45}s`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(trigger);
    observer.observe(unit);
    measure();
    return () => observer.disconnect();
  }, [locale, beforeResultDay]);

  const finishClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
    setClosing(false);
    setOpen(false);
  };

  const changeOpen = (next: boolean) => {
    if (next) {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      pointerClose.current = false;
      setPointerReturn(false);
      setClosing(false);
      try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* unavailable */ }
      setOpen(true);
      return;
    }
    if (closing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setOpen(false);
      return;
    }
    const trigger = triggerRef.current?.getBoundingClientRect();
    const content = contentRef.current;
    if (trigger && content && content.offsetWidth && content.offsetHeight) {
      content.style.setProperty('--fold-x', `${trigger.left + trigger.width / 2 - window.innerWidth / 2}px`);
      content.style.setProperty('--fold-y', `${trigger.top + trigger.height / 2 - window.innerHeight / 2}px`);
    }
    setClosing(true);
    closeTimer.current = setTimeout(finishClose, 650);
  };

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <button ref={triggerRef} type="button" className={styles.launcher} aria-label={t('title')} data-pointer-return={pointerReturn} onKeyDown={() => setPointerReturn(false)} onBlur={() => setPointerReturn(false)}>
          <span className={styles.leadingStar} aria-hidden="true">✦</span>
          <span className={styles.viewport} aria-hidden="true"><span ref={trackRef} className={styles.track}>{[0, 1].map(group => <span className={styles.group} key={group}>{Array.from({length: repeat}, (_, index) => <span ref={group === 0 && index === 0 ? unitRef : undefined} className={styles.unit} key={index}><span className={styles.ornament}>✦</span><span className={styles.stripTitle}>{t('title')}</span><span className={styles.separator}>·</span><span className={styles.stripDetail}>{t('date')}</span><span className={styles.separator}>·</span><span className={styles.stripAction}>{t(beforeResultDay ? 'action' : 'actionNeutral')}</span></span>)}</span>)}</span></span>
          <span className={styles.staticTitle} aria-hidden="true">{t('title')}</span>
          <span className={styles.arrow}><WhiteExternalArrow className={styles.arrowIcon} /></span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} data-closing={closing} onPointerDown={() => { pointerClose.current = true; }} />
        <Dialog.Content ref={contentRef} className={styles.content} data-wv-giveaway="" data-closing={closing} aria-describedby="giveaway-description" onAnimationEnd={(event) => { if (closing && event.target === event.currentTarget && event.animationName === styles.fold) finishClose(); }} onPointerDownCapture={() => { pointerClose.current = true; }} onKeyDownCapture={() => { pointerClose.current = false; }} onEscapeKeyDown={() => { pointerClose.current = false; }} onCloseAutoFocus={(event) => { event.preventDefault(); setPointerReturn(pointerClose.current); triggerRef.current?.focus({preventScroll: true}); }}>
          <Dialog.Close className={styles.close} aria-label={t('close')}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M4 4L16 16M16 4L4 16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg></Dialog.Close>
          <div className={styles.scroll}>
          <div className={styles.layout}>
            <div className={styles.copy}>
              <img src="/logos/name-mark-white.svg" alt="REINASLEO" width="1038" height="174" className={styles.logo} />
              <Dialog.Title className={styles.title}>{t('title')}</Dialog.Title>
              <Dialog.Description id="giveaway-description" className={styles.description}>{t(beforeResultDay ? 'description' : 'descriptionNeutral')}</Dialog.Description>
              <p className={styles.date}>{t('date')}</p>
              <a className={`wv-btn wv-btn--light ${styles.action}`} href={GIVEAWAY_POST} target="_blank" rel="noopener noreferrer">{t(beforeResultDay ? 'action' : 'actionNeutral')} <WhiteExternalArrow className={styles.arrowIcon} /></a>
              <details className={styles.terms}><summary>{t('terms')}</summary><p>{t(beforeResultDay ? 'rules' : 'rulesNeutral')}</p><p>{t('eligibility')}</p></details>
            </div>
            <div className={styles.art}><AsciiChristmasTree /></div>
          </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function GiveawayBanner(props: {locale: string; onModalChange: (open: boolean) => void}) {
  return (
    <Suspense fallback={null}>
      <GiveawayBannerContent {...props} />
    </Suspense>
  );
}
