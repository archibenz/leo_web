import {describe, it, expect, vi, afterEach} from 'vitest';
import {SITE_URL} from '../../lib/siteUrl';
import {STOREFRONT_FIXTURE} from '../../lib/catalogue/fixture';

const getStorefront = vi.fn();
vi.mock('../../lib/catalogue/fetch', () => ({
  getStorefront: () => getStorefront(),
}));

import sitemap from '../sitemap';

afterEach(() => {
  getStorefront.mockReset();
});

describe('sitemap', () => {
  it('omits fake lastModified, includes /cookies, adds x-default hreflang, and restricts images to SITE_URL origin', async () => {
    const sampleProduct = {
      ...STOREFRONT_FIXTURE.products[0]!,
      image: '/images/white/products/p-795522033-Q.jpg',
      gallery: [
        `${SITE_URL}/uploads/ok.jpg`,
        'https://images.unsplash.com/photo-1234',
        'https://evil.example/leak.jpg',
        '//cdn.evil.example/proto.jpg',
      ],
    };
    getStorefront.mockResolvedValue({products: [sampleProduct], sets: [], sections: []});

    const entries = await sitemap();

    expect(entries.every((e) => e.lastModified === undefined)).toBe(true);
    expect(entries.some((e) => e.url === `${SITE_URL}/ru/cookies`)).toBe(true);
    expect(entries.some((e) => e.url === `${SITE_URL}/en/cookies`)).toBe(true);

    const shopRu = entries.find((e) => e.url === `${SITE_URL}/ru/shop`)!;
    expect(shopRu.alternates?.languages).toEqual({
      en: `${SITE_URL}/en/shop`,
      ru: `${SITE_URL}/ru/shop`,
      'x-default': `${SITE_URL}/ru/shop`,
    });

    const productEn = entries.find((e) => e.url === `${SITE_URL}/en/product/${sampleProduct.slug}`)!;
    expect(productEn.alternates?.languages).toEqual({
      en: `${SITE_URL}/en/product/${sampleProduct.slug}`,
      ru: `${SITE_URL}/ru/product/${sampleProduct.slug}`,
      'x-default': `${SITE_URL}/ru/product/${sampleProduct.slug}`,
    });
    expect(productEn.images).toBeDefined();
    for (const img of productEn.images!) {
      expect(new URL(img).origin).toBe(new URL(SITE_URL).origin);
    }
    expect(productEn.images).not.toContain('https://images.unsplash.com/photo-1234');
    expect(productEn.images).not.toContain('https://evil.example/leak.jpg');
  });
});
