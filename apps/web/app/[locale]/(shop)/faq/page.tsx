import type {Metadata} from 'next';
import {getMessages} from 'next-intl/server';
import {headers} from 'next/headers';
import Link from '@/components/loading/LoadingLink';
import {INK, MUTED, HAIR} from '../../wv-palette';
import {brandMeta, localeAlternates} from '../../../../lib/openGraph';
import {safeJsonLd} from '../../../../lib/jsonLd';

// Variant 2 "White" — FAQ page (pitch preview at /<locale>/faq).
// Indexable — the White variant is the site. title.absolute opts out of the root template.

type Props = {params: Promise<{locale: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  const title = `${ru ? 'Частые вопросы' : 'Frequently asked questions'} · REINASLEO`;
  const description = ru
    ? 'Ответы на вопросы о размерах, заказах, доставке и возврате REINASLEO.'
    : 'Answers about sizing, orders, delivery and returns at REINASLEO.';
  return {
    title: {absolute: title},
    description,
    robots: {index: true, follow: true},
    alternates: localeAlternates(locale, '/faq'),
    ...brandMeta({locale, path: '/faq', title, description}),
  };
}

type Section = {h: string; b: string; link: string};

export default async function WhiteFaqPage({params}: Props) {
  const {locale} = await params;
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  // The questions already lived in the translations and rendered as plain text.
  // Declaring them as an FAQPage is what lets the answers surface directly in
  // the result — which is the whole point of having written them.
  const messages = (await getMessages()) as {white?: {info?: {faq?: {eyebrow: string; title: string; intro: string; sections: Section[]}}}};
  const faq = messages.white?.info?.faq;
  const sections = faq?.sections ?? [];
  const destinations = ['/shop', '/delivery', '/care', '/contact'];
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: sections.map((s) => ({
      '@type': 'Question',
      name: s.h,
      acceptedAnswer: {'@type': 'Answer', text: s.b},
    })),
  };

  return (
    <>
      {sections.length > 0 && (
        <script type="application/ld+json" nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{__html: safeJsonLd(faqJsonLd)}} />
      )}
      <main id="wv-main" tabIndex={-1} style={{outline: 'none'}} className="mx-auto w-full max-w-[1400px] flex-1 px-6 py-14 sm:px-10 sm:py-28">
        <div className="grid gap-14 lg:grid-cols-[1fr_0.9fr] lg:gap-20">
          <div className="wv-rise">
            <p className="mb-7 text-[11px] uppercase tracking-[0.32em]" style={{color: MUTED}}>{faq?.eyebrow}</p>
            <h1 className="font-display text-[clamp(44px,calc(3.6vw_+_30px),72px)] font-light leading-[0.95] tracking-[-0.01em]">{faq?.title}</h1>
            <p className="mt-8 max-w-md text-[15px] leading-relaxed" style={{color: MUTED}}>{faq?.intro}</p>
          </div>
          <div className="wv-rise wv-delay-1 border-t" style={{borderColor: HAIR}}>
            {sections.map((section, index) => (
              <details key={section.h} className="group border-b" style={{borderColor: HAIR}}>
                <summary className="flex min-h-[72px] cursor-pointer list-none items-center justify-between gap-5 py-5 text-[13px] uppercase tracking-[0.12em] [&::-webkit-details-marker]:hidden">
                  {section.h}<span aria-hidden="true" className="text-xl font-light group-open:rotate-45">+</span>
                </summary>
                <div className="max-w-lg pb-7 text-[14px] leading-relaxed" style={{color: MUTED}}>
                  <p>{section.b}</p>
                  <Link href={`/${locale}${destinations[index]}`} className="mt-4 inline-block underline underline-offset-4" style={{color: INK}}>{section.link}</Link>
                </div>
              </details>
            ))}
          </div>
        </div>
      </main>
    </>
  );
}
