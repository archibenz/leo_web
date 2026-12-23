import {describe, expect, it} from 'vitest';
import {MENU} from '../menu';
import {
  OZON_GOODS_MENU_ORDER,
  orderPlatformSectionItems,
  parseSidebarCookieValue,
  readSidebarCookie,
  resolveInitialSidebarOpen,
  SIDEBAR_COOKIE_NAME,
} from '../sidebar-layout';

describe('sidebar-layout', () => {
  it('parseSidebarCookieValue и resolveInitialSidebarOpen открывают панель по умолчанию, кроме явного false', () => {
    expect(SIDEBAR_COOKIE_NAME).toBe('sidebar_state');
    expect(parseSidebarCookieValue('true')).toBe(true);
    expect(parseSidebarCookieValue('TRUE')).toBe(true);
    expect(parseSidebarCookieValue('false')).toBe(false);
    expect(parseSidebarCookieValue(' FALSE ')).toBe(false);
    expect(parseSidebarCookieValue('invalid')).toBeNull();
    expect(parseSidebarCookieValue('')).toBeNull();
    expect(parseSidebarCookieValue(null)).toBeNull();
    expect(parseSidebarCookieValue(undefined)).toBeNull();

    expect(resolveInitialSidebarOpen(undefined)).toBe(true);
    expect(resolveInitialSidebarOpen(null)).toBe(true);
    expect(resolveInitialSidebarOpen('')).toBe(true);
    expect(resolveInitialSidebarOpen('invalid')).toBe(true);
    expect(resolveInitialSidebarOpen('true')).toBe(true);
    expect(resolveInitialSidebarOpen('TRUE')).toBe(true);
    expect(resolveInitialSidebarOpen('false')).toBe(false);
    expect(resolveInitialSidebarOpen('FALSE')).toBe(false);
  });

  it('readSidebarCookie строго разбирает cookie sidebar_state', () => {
    expect(readSidebarCookie('foo=1; sidebar_state=false; bar=2')).toBe(false);
    expect(readSidebarCookie('sidebar_state=true')).toBe(true);
    expect(readSidebarCookie('other=1; another=true')).toBeNull();
    expect(readSidebarCookie('sidebar_state=invalid')).toBeNull();
    expect(readSidebarCookie('')).toBeNull();
    expect(readSidebarCookie(null)).toBeNull();
    expect(readSidebarCookie(undefined)).toBeNull();
  });

  it('orderPlatformSectionItems задаёт порядок Ozon «Товары и поставки» и не меняет WB/прочие разделы', () => {
    expect([...OZON_GOODS_MENU_ORDER]).toEqual(['ozon-products', 'ozon-warehouses']);

    const ozonGoods = [
      {id: 'ozon-products'},
      {id: 'ozon-extra-1'},
      {id: 'ozon-warehouses'},
      {id: 'ozon-extra-2'},
    ];
    const snapshot = ozonGoods.map((x) => x.id);

    expect(orderPlatformSectionItems('ozon', 'Товары и поставки', ozonGoods).map((x) => x.id)).toEqual([
      'ozon-products',
      'ozon-warehouses',
      'ozon-extra-1',
      'ozon-extra-2',
    ]);
    expect(ozonGoods.map((x) => x.id)).toEqual(snapshot);

    const wbGoods = [{id: 'wb-products'}, {id: 'wb-sizes'}, {id: 'wb-supplies'}];
    expect(orderPlatformSectionItems('wb', 'Товары и поставки', wbGoods).map((x) => x.id)).toEqual([
      'wb-products',
      'wb-sizes',
      'wb-supplies',
    ]);

    const siteGoods = [{id: 'site-products'}, {id: 'site-inventory'}];
    expect(orderPlatformSectionItems('site', 'Товары и поставки', siteGoods).map((x) => x.id)).toEqual([
      'site-products',
      'site-inventory',
    ]);

    expect(orderPlatformSectionItems('ozon', 'Финансы', ozonGoods).map((x) => x.id)).toEqual(snapshot);

    const ozonSection = MENU.find((s) => s.id === 'ozon');
    expect(ozonSection).toBeDefined();
    const ozonLeaves = (ozonSection?.items ?? []).flatMap((item) => {
      if (item.id === 'ozon-books') {
        return (item.children ?? []).filter((child) => child.id === 'ozon-book-rnp');
      }
      return item.children?.length ? item.children : [item];
    });
    const ozonGoodsLeaves = ozonLeaves.filter((item) =>
      /products|sizes|orders|supplies|warehouses|inventory|storefront/.test(item.id),
    );
    expect(orderPlatformSectionItems('ozon', 'Товары и поставки', ozonGoodsLeaves).map((x) => x.id)).toEqual([
      'ozon-products',
      'ozon-warehouses',
    ]);
  });
});
