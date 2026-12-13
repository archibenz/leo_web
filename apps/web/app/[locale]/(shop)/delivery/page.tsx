import type {Metadata} from 'next';
import WhiteInfoShowcase from '../../_info/WhiteInfoShowcase';
import {brandMeta, localeAlternates} from '../../../../lib/openGraph';

// Variant 2 "White" — Delivery & returns page (pitch preview at /<locale>/delivery).
// Indexable — the White variant is the site. title.absolute opts out of the root template.

type Props = {params: Promise<{locale: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  const title = `${ru ? 'Доставка и возврат' : 'Delivery & returns'} · REINASLEO`;
  const description = ru
    ? 'Информация о статусе доставки через сайт и заказах на маркетплейсах REINASLEO.'
    : 'Information about the status of website delivery and REINASLEO marketplace orders.';
  return {
    title: {absolute: title},
    description,
    robots: {index: true, follow: true},
    alternates: localeAlternates(locale, '/delivery'),
    ...brandMeta({locale, path: '/delivery', title, description}),
  };
}

export default async function WhiteDeliveryPage({params}: Props) {
  const {locale} = await params;
  return <WhiteInfoShowcase locale={locale} ns="delivery" />;
}
