import type {MetadataRoute} from 'next';
import {SITE_URL} from '../lib/siteUrl';
import {getStorefront} from '../lib/catalogue/fetch';

export const dynamic = 'force-dynamic';

// The White storefront lives at the locale root: the sitemap lists its routes
// (the retired /white and gradient paths 308-redirect there and stay out),
// plus the legal pages that still live at their original addresses.

const locales = ['en', 'ru'] as const;

const staticRoutes = [
  '',
  '/shop',
  '/sets',
  '/lookbook',
  '/contact',
  '/delivery',
  '/faq',
  '/care',
  '/cookies',
  '/offer',
  '/privacy',
  '/terms',
];

// hreflang cluster for a route — declares the en/ru equivalents so Google
// serves the right language and treats them as alternates, not duplicates.
const altLanguages = (route: string) => ({
  en: `${SITE_URL}/en${route}`,
  ru: `${SITE_URL}/ru${route}`,
  'x-default': `${SITE_URL}/ru${route}`,
});

const SITE_ORIGIN = new URL(SITE_URL).origin;

function toSameOriginImageUrl(src: string): string | null {
  const s = src.trim();
  if (!s || s.startsWith('//')) return null;
  try {
    const url = s.startsWith('/') ? new URL(s, SITE_URL) : new URL(s);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin === SITE_ORIGIN ? url.href : null;
  } catch {
    return null;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [];
  const {products} = await getStorefront();

  for (const locale of locales) {
    for (const route of staticRoutes) {
      entries.push({
        url: `${SITE_URL}/${locale}${route}`,
        changeFrequency: route === '' ? 'daily' : 'weekly',
        priority: route === '' ? 1.0 : 0.8,
        alternates: {languages: altLanguages(route)},
      });
    }
    for (const product of products) {
      const route = `/product/${product.slug}`;
      // Every frame the garment owns, colour albums included — image search
      // indexes the whole shoot instead of just the opening shot.
      const images = [
        product.image,
        ...(product.gallery ?? []),
        ...product.colors.flatMap((c) => [c.image, ...(c.gallery ?? [])]),
      ]
        .filter((src): src is string => Boolean(src))
        .map(toSameOriginImageUrl)
        .filter((src): src is string => Boolean(src));
      entries.push({
        url: `${SITE_URL}/${locale}${route}`,
        changeFrequency: 'weekly',
        // Garments are what people search for — rank them above the static
        // pages, below the storefront root.
        priority: 0.9,
        alternates: {languages: altLanguages(route)},
        images: [...new Set(images)],
      });
    }
  }

  return entries;
}
