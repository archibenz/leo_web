import type {Metadata} from 'next';
import WhiteBagShowcase from './WhiteBagShowcase';
import {getStorefront} from '../../../../lib/catalogue/fetch';
import {toCardProduct} from '../../../../lib/catalogue/select';
import {SITE_URL} from '../../../../lib/siteUrl';

// Variant 2 "White" — bag / cart showcase (pitch preview at
// /<locale>/bag). noindex. Honest empty state — no checkout backend.

type Props = {params: Promise<{locale: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  return {
    title: ru ? 'Корзина' : 'Bag',
    alternates: {canonical: `${SITE_URL}/${locale}/bag`},
    robots: {index: false, follow: false},
  };
}

export default async function WhiteBagPage({params}: Props) {
  const {locale} = await params;
  // The bag lines live in localStorage; the catalogue they are priced and
  // pictured from comes from the API, so the page hands it down.
  const {products} = await getStorefront();
  return <WhiteBagShowcase locale={locale} products={products.map(toCardProduct)} />;
}
