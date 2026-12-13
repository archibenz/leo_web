'use client';

import {useTranslations} from 'next-intl';
import {INK, MUTED, HAIR} from '../../wv-palette';
import {SOCIAL_LABELS, socialHandle, type SocialLink} from '../../../../lib/site/socials';

// Соцсети — общий список сайта (lib/site/socials.ts), тот же, что в подвале.
// До 24.09 здесь были вписаны Telegram и VK, а в подвале Instagram и Telegram.
// Почта — из «Текстов сайта» (lib/site/texts.ts): владелец меняет её в админке.
function channels(email: string, socials: readonly SocialLink[]) {
  return [
    {key: 'email', label: 'Email', value: email, href: `mailto:${email}`},
    ...socials.map((s) => ({key: s.network, label: SOCIAL_LABELS[s.network], value: socialHandle(s), href: s.href})),
  ];
}

export default function WhiteContactShowcase({
  email,
  socials,
}: {
  locale: string;
  email: string;
  socials: readonly SocialLink[];
}) {
  const t = useTranslations('white.contact');
  const tf = useTranslations('footer');

  return (
    <>

      <main id="wv-main" tabIndex={-1} style={{outline: 'none'}} className="mx-auto w-full max-w-[1400px] flex-1 px-6 py-14 sm:px-10 sm:py-28">
        <div className="grid gap-14 lg:grid-cols-[1fr_0.9fr] lg:gap-20">
          <div className="wv-rise">
            <p className="mb-7 text-[11px] uppercase tracking-[0.32em]" style={{color: MUTED}}>{t('eyebrow')}</p>
            <h1 className="font-display text-[clamp(44px,calc(3.6vw_+_30px),72px)] font-light leading-[0.95] tracking-[-0.01em]">{t('title')}</h1>
            <p className="mt-8 max-w-md text-[15px] leading-relaxed" style={{color: MUTED}}>{t('intro')}</p>
            <a href={`mailto:${email}`} className="wv-btn mt-8 inline-flex min-h-[52px] items-center justify-center px-8 text-[12px] uppercase tracking-[0.2em]">
              {t('writeEmail')}
            </a>
          </div>

          <div className="wv-rise wv-delay-1 border-t" style={{borderColor: HAIR}}>
            {channels(email, socials).map((c) => (
              <a
                key={c.key}
                href={c.href}
                target={c.key === 'email' ? undefined : '_blank'}
                rel={c.key === 'email' ? undefined : 'noopener noreferrer'}
                className="group flex min-h-[72px] flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b py-5 transition-colors"
                style={{borderColor: HAIR}}
              >
                <span className="text-[12px] uppercase tracking-[0.2em]" style={{color: MUTED}}>{c.label}</span>
                <span
                  className="min-w-0 break-all font-display text-[20px] font-light tracking-tight transition-colors group-hover:opacity-70 sm:text-[24px]"
                  style={{color: INK}}
                >
                  {c.value}
                </span>
              </a>
            ))}
          </div>
        </div>

        {/* Seller requisites — the legal identity behind the boutique. */}
        <section className="mt-20 w-full border-t pt-8 sm:mt-28" style={{borderColor: HAIR}}>
          <p className="text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>{t('requisites')}</p>
          <p className="mt-3 text-[13px] leading-relaxed" style={{color: MUTED}}>{tf('legalEntity')}</p>
        </section>
      </main>
    </>
  );
}
