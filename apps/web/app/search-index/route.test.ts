import {describe, it, expect, beforeEach, vi} from 'vitest';
import {STOREFRONT_FIXTURE} from '../../lib/catalogue/fixture';
import {GET, dynamic} from './route';

const getStorefrontMock = vi.fn();

vi.mock('../../lib/catalogue/fetch', () => ({
  getStorefront: () => getStorefrontMock(),
}));

describe('GET /search-index', () => {
  beforeEach(() => {
    getStorefrontMock.mockReset();
  });

  it('forces dynamic rendering and returns compact search items with cache headers', async () => {
    expect(dynamic).toBe('force-dynamic');
    getStorefrontMock.mockResolvedValueOnce(STOREFRONT_FIXTURE);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(
      'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
    );

    const body = (await res.json()) as {items: Array<Record<string, unknown>>};
    expect(body.items).toHaveLength(STOREFRONT_FIXTURE.products.length);
    expect(body.items[0]).toMatchObject({
      key: STOREFRONT_FIXTURE.products[0]!.key,
      slug: STOREFRONT_FIXTURE.products[0]!.slug,
      cat: STOREFRONT_FIXTURE.products[0]!.cat,
      en: STOREFRONT_FIXTURE.products[0]!.en,
      ru: STOREFRONT_FIXTURE.products[0]!.ru,
      image: STOREFRONT_FIXTURE.products[0]!.image,
    });
    expect(typeof body.items[0]!['searchText']).toBe('string');
    expect((body.items[0]!['searchText'] as string).length).toBeGreaterThan(0);
    expect('descRu' in body.items[0]!).toBe(false);
    expect('careRu' in body.items[0]!).toBe(false);
  });

  it('returns 503 with empty items and no-store on storefront fetch error', async () => {
    getStorefrontMock.mockRejectedValueOnce(new Error('backend down'));

    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({items: []});
  });
});
