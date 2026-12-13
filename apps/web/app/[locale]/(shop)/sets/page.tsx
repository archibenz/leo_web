import type {Metadata} from 'next';
import WhiteSetsShowcase from './WhiteSetsShowcase';
import {brandMeta, localeAlternates} from '../../../../lib/openGraph';
import {getStorefront} from '../../../../lib/catalogue/fetch';
import {findProductByKey, setColour, toCardProduct} from '../../../../lib/catalogue/select';
import {getStockSnapshot, wbHasStock} from '../../../../lib/stock';

// Curated sets — ready looks assembled from the catalogue.

type Props = {params: Promise<{locale: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  const title = `${ru ? 'Сеты' : 'Sets'} · REINASLEO`;
  const description = ru
    ? 'Готовые образы из вещей коллекции REINASLEO — целиком или по отдельности.'
    : 'Ready looks assembled from the REINASLEO collection — together or piece by piece.';
  return {
    title: {absolute: title},
    description,
    robots: {index: true, follow: true},
    alternates: localeAlternates(locale, '/sets'),
    ...brandMeta({locale, path: '/sets', title, description}),
  };
}

export default async function WhiteSetsPage({params}: Props) {
  const {locale} = await params;
  const [{sets, products}, snapshot] = await Promise.all([
    getStorefront(),
    getStockSnapshot().catch(() => null),
  ]);
  const usedKeys = new Set(sets.flatMap((s) => s.items.map((it) => it.productKey)));
  const setProducts = products.filter((p) => usedKeys.has(p.key)).map(toCardProduct);
  const soldOutKeys = snapshot
    ? setProducts.filter((p) => !wbHasStock(snapshot, p.nm)).map((p) => p.key)
    : [];
  const soldOutVariantIds = snapshot
    ? sets.flatMap((set) =>
        set.items.flatMap((it) => {
          const p = findProductByKey(setProducts, it.productKey);
          if (!p) return [];
          const colour = setColour(set, p);
          return wbHasStock(snapshot, colour.nm ?? p.nm) ? [] : [colour.id];
        }),
      )
    : [];
  return (
    <WhiteSetsShowcase
      locale={locale}
      sets={sets}
      products={setProducts}
      soldOutKeys={soldOutKeys}
      soldOutVariantIds={soldOutVariantIds}
    />
  );
}
