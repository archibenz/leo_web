'use client';

import Link from '@/components/loading/LoadingLink';
import {useEffect, useRef, useState} from 'react';
import {useTranslations} from 'next-intl';
import {INK, MUTED, HAIR} from './wv-palette';
import {COOKIE_CONSENT_KEY} from '../../lib/cookieConsent';

// A quiet cookie notice. Shown once —
// the acknowledgement lives in localStorage, and until the client mounts
// nothing renders, so the server and first paint agree.
// Read by anything else pinned to the bottom of the viewport (the PDP's mobile
// sticky add-to-bag bar) so it can reserve this much space instead of sitting
// underneath the notice, including its floating inset and safe-area padding.
const HEIGHT_VAR = '--wv-cookie-h';

export default function WhiteCookieNotice({locale}: {locale: string}) {
  const t = useTranslations('white.footer');
  const [show, setShow] = useState(false);
  const noticeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      if (!localStorage.getItem(COOKIE_CONSENT_KEY)) setShow(true);
    } catch {
      /* storage unavailable — stay quiet */
    }
  }, []);

  // Broadcasts the notice's live height onto <html> while it is up, and
  // releases it the moment it isn't. Measured, not hardcoded: the message
  // wraps onto a different number of lines in en/ru and at different widths,
  // so a constant would drift from whatever actually painted.
  useEffect(() => {
    if (!show) {
      document.documentElement.style.removeProperty(HEIGHT_VAR);
      return;
    }
    const el = noticeRef.current;
    if (!el) return;
    let active = true;
    const setHeight = () => { if (active) document.documentElement.style.setProperty(HEIGHT_VAR, `${Math.ceil(el.getBoundingClientRect().height)}px`); };
    setHeight();
    // The Jost UI font loads after first paint; once it applies the notice's
    // two lines can reflow to one (or back), same reason WhiteShopShowcase
    // re-measures its own edge-fade after fonts settle.
    if (typeof document !== 'undefined' && document.fonts) document.fonts.ready.then(setHeight);
    // jsdom (unit tests) has no ResizeObserver — the measurements above are
    // still correct there, they just aren't live.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(setHeight) : undefined;
    ro?.observe(el);
    return () => {
      active = false;
      ro?.disconnect();
      document.documentElement.style.removeProperty(HEIGHT_VAR);
    };
  }, [show]);

  if (!show) return null;

  const accept = () => {
    try {
      localStorage.setItem(COOKIE_CONSENT_KEY, '1');
    } catch {
      /* storage unavailable — dismiss for the session anyway */
    }
    // Cleared here, synchronously, rather than left to the effect's cleanup:
    // whatever reserved this space should let go of it the instant the notice
    // is dismissed, not whenever the next passive-effect flush happens to run.
    document.documentElement.style.removeProperty(HEIGHT_VAR);
    setShow(false);
  };

  return (
    <div
      ref={noticeRef}
      className="pointer-events-none fixed bottom-0 left-0 z-[1100] w-full px-3 pt-0 sm:w-[434px]"
      style={{paddingBottom: 'max(12px, env(safe-area-inset-bottom))', color: INK}}
    >
      <div role="region" aria-label={t('cookieTitle')} className="pointer-events-auto border px-5 py-4 sm:px-6" style={{background: 'var(--wv-cookie-bg, #fcfbf8)', borderColor: HAIR, boxShadow: '0 10px 38px var(--wv-shadow, rgba(28,23,20,0.14))'}}>
        <p className="text-[14px] font-medium leading-5">{t('cookieTitle')}</p>
        <p className="mt-1.5 text-[13px] leading-relaxed" style={{color: MUTED}}>{t('cookieText')}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link href={`/${locale}/cookies`} className="wv-btn min-h-11 px-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            {t('cookieMore')}
          </Link>
          <button type="button" onClick={accept} className="wv-btn min-h-11 px-3 text-[12px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            {t('cookieOk')}
          </button>
        </div>
      </div>
    </div>
  );
}
