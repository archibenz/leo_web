import type {Metadata} from 'next';
import WhiteFavouritesShowcase from './WhiteFavouritesShowcase';
import {getStorefront} from '../../../../lib/catalogue/fetch';
import {toCardProduct} from '../../../../lib/catalogue/select';
import {SITE_URL} from '../../../../lib/siteUrl';

// Variant 2 "White" — favourites / wishlist showcase (pitch preview at
// /<locale>/favourites). noindex. Saved products are held locally
// (useWhiteFavourites / localStorage) — no backend.

type Props = {params: Promise<{locale: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  return {
    title: ru ? 'Избранное' : 'Saved',
    alternates: {canonical: `${SITE_URL}/${locale}/favourites`},
    robots: {index: false, follow: false},
  };
}

export default async function WhiteFavouritesPage({params}: Props) {
  const {locale} = await params;
  // Favourites are saved keys; the garments behind them come from the API.
  const {products} = await getStorefront();
  return <WhiteFavouritesShowcase locale={locale} products={products.map(toCardProduct)} />;
}
