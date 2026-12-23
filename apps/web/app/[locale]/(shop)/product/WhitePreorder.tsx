'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {useTranslations} from 'next-intl';
import {useFocusTrap} from '../../../../lib/useFocusTrap';
import {useMountTransition} from '../../../../lib/useMountTransition';
import {INK, MUTED, HAIR, SIGNAL} from '../../wv-palette';
import {trackSiteEvent} from '../../../../lib/siteEvents';

// Pre-order: the garment is nowhere to be bought — not here, not on a
// marketplace — so instead of a dead button the page takes a name and tells the
// shop someone is waiting. Deliberately small: an email, the size if one is
// already chosen, and a line if they want to say something. Anything longer and
// people abandon it, and the shop only needs enough to write back.

// Принятая заявка — событие сайта preorder (28.09): это единственная заявка,
// которую сайт принимает сам, и без него воронка его не видела вовсе. Только на
// успех: отказ (400/500) заявкой не стал.
export default function WhitePreorder({product, productId, size}: {product: string; productId: string; size: string | null}) {
  const t = useTranslations('white.pdp');
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error' | 'invalid'>('idle');
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const {mounted, entered} = useMountTransition(open, 380);
  // close restores the explicit opener; Safari pointer clicks may have left
  // another element focused before the dialog opened.
  useFocusTrap(dialogRef, open, {returnFocus: false});

  const close = useCallback(() => {
    if (state === 'sending') return;
    setOpen(false);
    triggerRef.current?.focus({preventScroll: true});
  }, [state]);

  useEffect(() => {
    if (!mounted) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [mounted]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state === 'sending') return;
    setState('sending');
    try {
      const res = await fetch('/preorder', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email, product, size: size ?? undefined, note: note || undefined}),
      });
      if (res.ok) {
        setState('sent');
        trackSiteEvent('preorder', {productId});
        return;
      }
      // 400 is the reader's problem to fix (a malformed address); everything
      // else is ours, and saying so keeps them from retyping a good email.
      setState(res.status === 400 ? 'invalid' : 'error');
    } catch {
      setState('error');
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setState('idle');
          setOpen(true);
        }}
        className="wv-btn w-full px-8 py-4 text-[12px] uppercase tracking-[0.2em]"
      >
        {t('preorder')}
      </button>

      {mounted && typeof document !== 'undefined' && createPortal(
        <div className="wv-root" style={{paddingBottom: 0}}>
          <div
            aria-hidden={!open || undefined}
            inert={!open}
            className={`fixed inset-0 z-[1200] flex items-end justify-center p-0 transition-opacity duration-[340ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none sm:items-center sm:p-6 ${entered ? 'opacity-100' : 'opacity-0'} ${!open ? 'pointer-events-none' : ''}`} style={{background: 'var(--wv-scrim, rgba(28,23,20,0.42))'}}
            onMouseDown={(e) => e.target === e.currentTarget && close()}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="wv-preorder-title"
              aria-busy={state === 'sending'}
              className={`w-full max-w-[440px] border px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 transition-transform duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transform-none motion-reduce:transition-none sm:px-9 sm:pb-8 ${entered ? 'translate-y-0' : 'translate-y-6 sm:translate-y-3'}`} style={{background: 'var(--wv-surface, #ffffff)', borderColor: HAIR}}
            >
            <div className="mb-5 flex items-start justify-between gap-4">
              <h2 id="wv-preorder-title" className="font-display text-[22px] font-light leading-tight" style={{color: INK}}>
                {t('preorderTitle')}
              </h2>
              <button type="button" onClick={close} disabled={state === 'sending'} aria-label={t('close')} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-[17px] leading-none transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:hover:opacity-60 active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100" style={{color: MUTED}}>
                ×
              </button>
            </div>

            {state === 'sent' ? (
              <>
                <p className="text-[14px] leading-relaxed" style={{color: MUTED}}>{t('preorderSent')}</p>
                <button type="button" onClick={close} className="wv-btn mt-7 w-full px-8 py-4 text-[12px] uppercase tracking-[0.2em]">
                  {t('close')}
                </button>
              </>
            ) : (
              <form onSubmit={submit} noValidate>
                <p className="mb-6 text-[14px] leading-relaxed" style={{color: MUTED}}>
                  {t('preorderBody', {name: product})}
                </p>

                <label htmlFor="wv-preorder-email" className="mb-2 block text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>
                  {t('preorderEmail')}
                </label>
                <input
                  id="wv-preorder-email"
                  type="email"
                  required
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mb-5 h-12 w-full border bg-transparent px-4 text-[15px] outline-none focus-visible:border-[var(--wv-ink)]"
                  style={{borderColor: HAIR, color: INK}}
                />

                <label htmlFor="wv-preorder-note" className="mb-2 block text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>
                  {size ? t('preorderNoteWithSize', {size}) : t('preorderNote')}
                </label>
                <textarea
                  id="wv-preorder-note"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full resize-none border bg-transparent px-4 py-3 text-[15px] outline-none focus-visible:border-[var(--wv-ink)]"
                  style={{borderColor: HAIR, color: INK}}
                />

                {(state === 'error' || state === 'invalid') && (
                  <p role="alert" className="mt-4 text-[13px]" style={{color: SIGNAL}}>
                    {state === 'invalid' ? t('preorderInvalid') : t('preorderError')}
                  </p>
                )}

                <button type="submit" disabled={state === 'sending'} className="wv-btn mt-7 w-full px-8 py-4 text-[12px] uppercase tracking-[0.2em] disabled:cursor-not-allowed disabled:opacity-50">
                  {state === 'sending' ? t('preorderSending') : t('preorderSubmit')}
                </button>
              </form>
            )}
          </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
