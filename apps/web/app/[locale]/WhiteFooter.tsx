'use client';

import Link from '@/components/loading/LoadingLink';
import Image from 'next/image';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {useTranslations} from 'next-intl';
import {isValidEmail} from '../../lib/validation';
import {Button} from '../../components/ui/button';
import {INK, MUTED, HAIR, SIGNAL, FOOT} from './wv-palette';
import {WhiteInstagramGlyph, WhiteTelegramGlyph, WhiteVkGlyph} from './wv-icons';
import {SOCIAL_LABELS, type SocialLink, type SocialNetwork} from '../../lib/site/socials';
import WhiteLocaleSwitch from './WhiteLocaleSwitch';
import WhiteThemeSwitch from './WhiteThemeSwitch';
import WhiteCookieNotice from './WhiteCookieNotice';
import WhiteBagPopup from './WhiteBagPopup';

// Variant 2 "White" — shared editorial footer. Rendered on the landing, shop
// and PDP so every page of the prototype closes on the same brand chrome.
// Prototype destinations stay inside the storefront (no leak to the gradient site).
// The newsletter is real & honest: it posts to /newsletter (outside /api/ so nginx routes it to Next, not Spring) (the
// same endpoint the gradient footer uses) and reports the true outcome.
//
// Layout follows the Efferd footer-11 block: a brand cell that carries the
// wordmark and the one thing we ask for, link sections beside it, the channels
// on a rule that runs the full width, and the legal line centred under it all.
// Only the arrangement is borrowed — colours, hairlines and type are White's.

type NlStatus = 'idle' | 'loading' | 'success' | 'already' | 'error' | 'invalid';

// Соцсети — один список на весь сайт (lib/site/socials.ts): его же читают
// страница контактов и `sameAs` разметки в layout.tsx. Какие показывать,
// владелец отмечает в админке; здесь только значок под каждую сеть.
const GLYPHS: Record<SocialNetwork, typeof WhiteInstagramGlyph> = {
  instagram: WhiteInstagramGlyph,
  telegram: WhiteTelegramGlyph,
  vk: WhiteVkGlyph,
};

const LEGAL = ['privacy', 'cookies', 'offer', 'terms'] as const;

export default function WhiteFooter({locale, socials}: {locale: string; socials: readonly SocialLink[]}) {
  const t = useTranslations('white.footer');
  const tf = useTranslations('footer');

  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<NlStatus>('idle');
  // Synchronous in-flight flag: the disabled attribute and a status check both
  // only update on the next render, so a same-frame touch double-tap could slip
  // a second POST through. A ref flips immediately and closes that window.
  const submittingRef = useRef(false);

  useEffect(() => {
    if (status !== 'success') return;
    const timer = window.setTimeout(() => setStatus('idle'), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const onSubscribe = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!isValidEmail(email)) {
      setStatus('invalid');
      return;
    }
    submittingRef.current = true;
    setStatus('loading');
    try {
      const res = await fetch('/newsletter', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: email.trim(), locale}),
      });
      if (!res.ok) {
        setStatus('error');
        return;
      }
      const data = (await res.json()) as {status?: string};
      setStatus(data.status === 'already' ? 'already' : 'success');
      setEmail('');
    } catch {
      setStatus('error');
    } finally {
      submittingRef.current = false;
    }
  };

  const nlMessage =
    status === 'success'
      ? t('subscribed')
      : status === 'already'
        ? t('alreadySubscribed')
        : status === 'error'
          ? t('error')
          : status === 'invalid'
            ? t('invalidEmail')
            : '';
  const nlError = status === 'error' || status === 'invalid';
  const nlLocked = status === 'loading' || status === 'success';

  const columns = [
    {h: t('shop'), items: [
      {label: t('new'), href: `/${locale}/shop`},
      {label: t('dresses'), href: `/${locale}/shop?cat=dresses`},
      {label: t('outerwear'), href: `/${locale}/shop?cat=outerwear`},
    ]},
    {h: t('brand'), items: [
      // Real, distinct destinations — Sets and Lookbook are standalone
      // pages; The edit deep-links to the curated section on the landing.
      {label: t('sets'), href: `/${locale}/sets`},
      {label: t('lookbook'), href: `/${locale}/lookbook`},
      {label: t('theEdit'), href: `/${locale}#wv-edit`},
    ]},
    {h: t('service'), items: [
      {label: t('contact'), href: `/${locale}/contact`},
      {label: t('delivery'), href: `/${locale}/delivery`},
      {label: t('faq'), href: `/${locale}/faq`},
      {label: t('care'), href: `/${locale}/care`},
    ]},
  ];

  return (
    <>
      {/* Mounted here because the footer is the one component every White page
          renders; the popup itself is fixed, so its place in the DOM does not
          matter. */}
      <WhiteBagPopup locale={locale} />
      <footer data-white-footer="" className="border-t" style={{borderColor: HAIR, background: FOOT}}>
      <div className="mx-auto max-w-[1400px] px-6 sm:px-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 py-7 sm:grid-cols-3 sm:gap-10 sm:py-16 lg:grid-cols-5">
          <div className="col-span-2 sm:col-span-3 lg:col-span-2 lg:pr-12">
            <Image src="/logos/name-black.svg" alt="REINASLEO" width={1026} height={162} className="wv-logo-light h-[14px] w-auto" />
            <Image src="/logos/name-white.svg" alt="" aria-hidden="true" width={1026} height={162} className="wv-logo-dark h-[14px] w-auto" />
            <p className="mt-2 text-[12px] leading-relaxed sm:mt-3 lg:text-[14px]" style={{color: MUTED}}>{t('tagline')}</p>

            <p className="mb-2 mt-7 text-[11px] uppercase tracking-[0.2em] sm:mb-4 sm:mt-10 lg:text-[12px]" style={{color: INK}}>{t('newsletter')}</p>
            <form onSubmit={onSubscribe} noValidate className="wv-fieldline flex max-w-sm items-center border-b pb-1.5" style={{borderColor: MUTED}}>
              <label htmlFor="wv-newsletter" className="sr-only">{t('emailLabel')}</label>
              <input
                id="wv-newsletter"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (status !== 'idle' && status !== 'loading') setStatus('idle');
                }}
                disabled={nlLocked}
                aria-invalid={status === 'invalid' ? true : undefined}
                aria-describedby="wv-newsletter-status"
                placeholder={t('email')}
                className="min-h-11 w-full bg-transparent py-2.5 text-[13px] outline-none placeholder:text-[var(--wv-muted)] disabled:opacity-50 lg:text-[15px]"
                style={{color: INK}}
              />
              <button
                type="submit"
                disabled={nlLocked}
                aria-label={t('subscribe')}
                className="-my-2.5 flex h-11 w-11 shrink-0 items-center justify-center text-[14px] uppercase tracking-[0.16em] transition-opacity hover:opacity-60 disabled:opacity-40"
                style={{color: INK}}
              >
                {status === 'loading' ? '…' : '→'}
              </button>
            </form>
            <p
              id="wv-newsletter-status"
              aria-live="polite"
              aria-atomic="true"
              role={nlError ? 'alert' : undefined}
              className="mt-2 min-h-[14px] text-[11px] leading-snug"
              style={{color: nlError ? SIGNAL : MUTED}}
            >
              {nlMessage}
            </p>
            {/* 152-ФЗ: собираем e-mail — под формой living-строка согласия со
                ссылкой на политику; сабмит и есть подтверждающее действие. */}
            <p className="mt-1.5 max-w-sm text-[10.5px] leading-relaxed" style={{color: MUTED}}>
              {t.rich('newsletterConsent', {
                policy: (chunks) => (
                  <Link href={`/${locale}/privacy`} className="wv-link-inline" style={{color: INK}}>{chunks}</Link>
                ),
              })}
            </p>
          </div>
          {/* Hairline between the blocks, the way the drawer separates its own.
              Only where the footer stacks: from lg the brand cell and the link
              columns sit side by side and the rule turns vertical instead. */}
          <span aria-hidden="true" className="col-span-2 h-px sm:col-span-3 lg:hidden" style={{background: HAIR}} />
          {columns.map((col, i) => (
            <div key={col.h} className={i === 0 ? 'lg:border-l lg:pl-10' : undefined} style={i === 0 ? {borderColor: HAIR} : undefined}>
              <p className="mb-2 text-[11px] uppercase tracking-[0.2em] sm:mb-4 lg:text-[12px]" style={{color: INK}}>{col.h}</p>
              {/* min-h-11 — пол 44 px из apps/web/CLAUDE.md, и он один на все
                  ширины. Прежде здесь стояло min-h-10 с оговоркой «40 на
                  телефоне», хотя пола в 40 px не существует: телефон как раз
                  то место, где палец, а не курсор. Колонка ужимается только
                  отступами, сами цели не уменьшаются. */}
              <ul className="space-y-0.5 text-[13px] sm:space-y-1 lg:space-y-1.5 lg:text-[15px]" style={{color: MUTED}}>
                {col.items.map((it) => (
                  <li key={it.label}>
                    <Link href={it.href} className="flex min-h-11 items-center transition-opacity hover:opacity-60">{it.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* The channels ride the rule that closes the columns — the block's one
            piece of ornament, and the only place the footer is symmetrical. */}
        {/* Владелец снял все сети — остаётся одна черта, без пустой рамки. */}
        {socials.length === 0 ? (
          <span aria-hidden="true" className="block h-px w-full" style={{background: HAIR}} />
        ) : (
        <div className="flex items-center gap-4">
          <span aria-hidden="true" className="h-px w-full" style={{background: HAIR}} />
          <div className="flex w-max">
            {socials.map(({network, href}) => {
              const Glyph = GLYPHS[network];
              const label = SOCIAL_LABELS[network];
              return (
              <Button
                key={network}
                asChild
                variant="ghost"
                size="icon"
                className="h-11 w-11 rounded-none hover:bg-transparent [&_svg]:size-[18px]"
              >
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="transition-opacity hover:opacity-60"
                  style={{color: MUTED}}
                >
                  <Glyph />
                </a>
              </Button>
              );
            })}
          </div>
          <span aria-hidden="true" className="h-px w-full" style={{background: HAIR}} />
        </div>
        )}

        {/* gap-5, а не gap-2: обе строки ниже растягивают свои зоны нажатия
            отрицательными полями — правовые ссылки на 12 px вниз, переключатель
            языка на 8 px вверх. При зазоре в 8 px коробки налезали друг на
            друга на 12 px, и нижний край «Оферты» переключал язык вместо
            перехода. Замерено на 390 px: 43×12. Зазор в 20 px разводит их
            ровно встык. */}
        <div className="flex flex-col items-center gap-5 pb-7 pt-4 sm:pb-10">
          <div className="flex flex-wrap items-center justify-center gap-x-2 text-[11px] uppercase tracking-[0.14em]" style={{color: MUTED}}>
            {LEGAL.map((key, i) => (
              <span key={key} className="flex items-center gap-x-2">
                <Link href={`/${locale}/${key}`} className="wv-link inline-flex min-h-11 items-center"><span className="wv-link-ink">{t(key)}</span></Link>
                {i < LEGAL.length - 1 && <span aria-hidden="true" className="h-3 w-px" style={{background: HAIR}} />}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-3 text-[11px] uppercase tracking-[0.14em]" style={{color: MUTED}}>
            <span>© {new Date().getFullYear()} REINASLEO</span>
            <span aria-hidden="true" className="h-3 w-px" style={{background: HAIR}} />
            <WhiteLocaleSwitch locale={locale} />
            <span aria-hidden="true" className="hidden h-3 w-px sm:inline-block" style={{background: HAIR}} />
            <WhiteThemeSwitch variant="footer" />
          </div>
          {/* Seller identity — distance-selling rules put it on the site itself. */}
          <p className="text-center text-[10.5px] leading-relaxed" style={{color: MUTED}}>
            {tf('legalEntity')}
          </p>
        </div>
      </div>
      <WhiteCookieNotice locale={locale} />
    </footer>
    </>
  );
}
