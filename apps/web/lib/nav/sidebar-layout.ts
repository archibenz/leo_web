export const SIDEBAR_COOKIE_NAME = 'sidebar_state';

export function parseSidebarCookieValue(value: string | null | undefined): boolean | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return null;
}

export function readSidebarCookie(cookieHeader: string | null | undefined): boolean | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== SIDEBAR_COOKIE_NAME) continue;
    return parseSidebarCookieValue(part.slice(idx + 1));
  }
  return null;
}

export function resolveInitialSidebarOpen(cookieValue: string | null | undefined): boolean {
  return parseSidebarCookieValue(cookieValue) ?? true;
}

export const OZON_GOODS_MENU_ORDER = [
  'ozon-products',
  'ozon-warehouses',
] as const;

const OZON_GOODS_MENU_RANK = new Map<string, number>(
  OZON_GOODS_MENU_ORDER.map((id, index) => [id, index]),
);

export function orderPlatformSectionItems<T extends {id: string}>(
  platform: string,
  sectionLabel: string,
  items: readonly T[],
): T[] {
  if (platform !== 'ozon' || sectionLabel !== 'Товары и поставки') {
    return [...items];
  }
  return items
    .map((item, index) => ({
      item,
      index,
      rank: OZON_GOODS_MENU_RANK.get(item.id) ?? OZON_GOODS_MENU_ORDER.length,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({item}) => item);
}
