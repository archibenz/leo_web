import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getStorefrontTabRank,
  isStorefrontPath,
  resolveNavDirection,
  shouldUseViewTransition,
} from '../navTransition';

beforeEach(() => {
  window.history.replaceState({}, '', '/ru');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isStorefrontPath', () => {
  it.each([
    '/',
    '/ru',
    '/en',
    '/ru/',
    '/ru/shop',
    '/en/sets',
    '/ru/lookbook',
    '/ru/favourites',
    '/ru/bag',
    '/ru/account',
    '/ru/account/orders',
    '/ru/auth/tg',
    '/ru/product',
    '/ru/product/silk-dress',
    '/ru/care',
    '/ru/contact',
    '/ru/cookies',
    '/ru/delivery',
    '/ru/faq',
    '/ru/offer',
    '/ru/privacy',
    '/ru/terms',
    '/ru/shop?cat=dresses#top',
    '/shop',
  ])('returns true for storefront path %s', (path) => {
    expect(isStorefrontPath(path)).toBe(true);
  });

  it('returns true for same-origin absolute storefront URLs', () => {
    expect(isStorefrontPath(`${window.location.origin}/ru/shop?sort=price`)).toBe(true);
  });

  it.each([
    '',
    '   ',
    '/admin',
    '/ru/admin',
    '/en/admin/',
    '/ru/admin/products',
    '/api/health',
    '/ru/api/test',
    '/_next/static/chunk.js',
    '/_vercel/insights',
    '/analytics',
    '/newsletter',
    '/preorder',
    '/ru/opengraph-image',
    '/icon',
    '/apple-icon',
    'https://example.com/ru/shop',
    '//example.com/ru/shop',
    'mailto:owner@example.com',
    'tel:+1234567890',
    'javascript:void(0)',
  ])('returns false for non-storefront path %s', (path) => {
    expect(isStorefrontPath(path)).toBe(false);
  });

  it('works without window in SSR/Node environments', () => {
    vi.stubGlobal('window', undefined);
    expect(isStorefrontPath('/ru/shop')).toBe(true);
    expect(isStorefrontPath('/ru/admin')).toBe(false);
    expect(isStorefrontPath('https://example.com/ru/shop')).toBe(false);
  });
});

describe('getStorefrontTabRank', () => {
  it.each([
    ['/ru', 0],
    ['/en/', 0],
    ['/', 0],
    ['/ru/shop', 1],
    ['/en/shop?cat=dresses#top', 1],
    ['/ru/sets', 2],
    ['/ru/lookbook', 3],
    ['/ru/favourites', 4],
    ['/ru/bag', 5],
    ['/ru/account', 6],
    ['/ru/account/orders', 6],
    ['/ru/auth/tg', 6],
    ['/ru/care', 7],
    ['/ru/contact', 7],
    ['/ru/cookies', 7],
    ['/ru/delivery', 7],
    ['/ru/faq', 7],
    ['/ru/offer', 7],
    ['/ru/privacy', 7],
    ['/ru/terms', 7],
  ])('ranks %s as %i', (path, expected) => {
    expect(getStorefrontTabRank(path)).toBe(expected);
  });

  it.each([
    '/ru/product/silk-dress',
    '/ru/product',
    '/ru/admin',
    '/api/products',
    'https://example.com/ru/shop',
    '/ru/unknown-section',
  ])('returns null for %s', (path) => {
    expect(getStorefrontTabRank(path)).toBeNull();
  });
});

describe('resolveNavDirection', () => {
  it('resolves lateral forward transitions along tab rank', () => {
    expect(resolveNavDirection('/ru', '/ru/shop')).toBe('forward');
    expect(resolveNavDirection('/ru/shop', '/ru/sets')).toBe('forward');
    expect(resolveNavDirection('/ru/sets', '/ru/lookbook')).toBe('forward');
    expect(resolveNavDirection('/ru/lookbook', '/ru/favourites')).toBe('forward');
    expect(resolveNavDirection('/ru/favourites', '/ru/bag')).toBe('forward');
    expect(resolveNavDirection('/ru/bag', '/ru/account')).toBe('forward');
    expect(resolveNavDirection('/ru/account', '/ru/faq')).toBe('forward');
  });

  it('resolves lateral backward transitions along tab rank', () => {
    expect(resolveNavDirection('/ru/faq', '/ru/account')).toBe('backward');
    expect(resolveNavDirection('/ru/account', '/ru/bag')).toBe('backward');
    expect(resolveNavDirection('/ru/bag', '/ru/favourites')).toBe('backward');
    expect(resolveNavDirection('/ru/shop', '/ru')).toBe('backward');
  });

  it('resolves drill-in and drill-back for product and nested routes', () => {
    expect(resolveNavDirection('/ru/shop', '/ru/product/silk-dress')).toBe('drill-in');
    expect(resolveNavDirection('/ru', '/ru/product/coat')).toBe('drill-in');
    expect(resolveNavDirection('/ru/product/silk-dress', '/ru/shop')).toBe('drill-back');
    expect(resolveNavDirection('/ru/product/silk-dress', '/ru/bag')).toBe('drill-back');
    expect(resolveNavDirection('/ru/account', '/ru/account/orders')).toBe('drill-in');
    expect(resolveNavDirection('/ru/account/orders', '/ru/account')).toBe('drill-back');
    expect(resolveNavDirection('/ru/product', '/ru/product/silk-dress')).toBe('drill-in');
    expect(resolveNavDirection('/ru/product/silk-dress', '/ru/product')).toBe('drill-back');
  });

  it('handles product-to-product navigation with and without popstate', () => {
    expect(resolveNavDirection('/ru/product/a', '/ru/product/b')).toBe('forward');
    expect(resolveNavDirection('/ru/product/a', '/ru/product/b', { isPopState: true })).toBe('drill-back');
  });

  it('returns fade for identical pathnames, locale switches, or non-storefront paths', () => {
    expect(resolveNavDirection('/ru/shop', '/ru/shop?cat=dresses')).toBe('fade');
    expect(resolveNavDirection('/ru/shop/', '/ru/shop#top')).toBe('fade');
    expect(resolveNavDirection('/ru/shop', '/en/shop')).toBe('fade');
    expect(resolveNavDirection('/ru/shop', '/en/shop', { isPopState: true })).toBe('backward');
    expect(resolveNavDirection('/ru/shop', '/ru/admin')).toBe('fade');
    expect(resolveNavDirection('/ru/admin', '/ru/shop')).toBe('fade');
    expect(resolveNavDirection('/ru/shop', 'https://example.com/ru/sets')).toBe('fade');
    expect(resolveNavDirection('/ru/unknown-a', '/ru/unknown-b')).toBe('fade');
    expect(resolveNavDirection('/ru/unknown-a', '/ru/unknown-b', { isPopState: true })).toBe('backward');
  });
});

describe('shouldUseViewTransition', () => {
  it('returns true only when both URLs are storefront paths with different pathnames', () => {
    expect(shouldUseViewTransition('/ru', '/ru/shop')).toBe(true);
    expect(shouldUseViewTransition('/ru/shop', '/ru/product/silk-dress')).toBe(true);
    expect(shouldUseViewTransition('/ru/shop', '/en/shop')).toBe(true);
    expect(shouldUseViewTransition('/ru/account', '/ru/account/orders')).toBe(true);
  });

  it('returns false for query, hash, or trailing-slash-only changes', () => {
    expect(shouldUseViewTransition('/ru/shop', '/ru/shop?cat=dresses')).toBe(false);
    expect(shouldUseViewTransition('/ru/shop?cat=a', '/ru/shop?cat=b')).toBe(false);
    expect(shouldUseViewTransition('/ru/shop', '/ru/shop#details')).toBe(false);
    expect(shouldUseViewTransition('/ru/shop', '/ru/shop/')).toBe(false);
  });

  it('returns false when either path is non-storefront or external', () => {
    expect(shouldUseViewTransition('/ru/shop', '/ru/admin')).toBe(false);
    expect(shouldUseViewTransition('/ru/admin', '/ru/shop')).toBe(false);
    expect(shouldUseViewTransition('/ru/shop', '/api/health')).toBe(false);
    expect(shouldUseViewTransition('/ru/shop', '/_next/static/chunk.js')).toBe(false);
    expect(shouldUseViewTransition('/ru/shop', 'https://example.com/ru/sets')).toBe(false);
  });
});
