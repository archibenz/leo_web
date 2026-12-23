import {useEffect, useSyncExternalStore} from 'react';
import {trackSiteEvent} from '../lib/siteEvents';

// Variant 2 "White" — client-only bag, backed by localStorage. The storefront
// portals are client-mount-gated (useWhitePortal), so there is no SSR of this
// state and no hydration mismatch. A module-level store + pub/sub keeps every
// useWhiteBag() instance on a page in sync (header count, PDP add, bag list).
// Honest demo bag: it holds the user's picks locally — there is no checkout.
// A line remembers the variant it came from (`productId = wb-<nm>`) — that is
// what checkout will be paid against in stage 4; older lines without a
// `productId` are resolved by `key + colorEn`.

const KEY = 'wv-bag';

export type WhiteBagItem = {
  id: string; // stable: `${key}-${size}-${colorEn}` so product+size+colour consolidates
  key: number;
  en: string;
  ru: string;
  price: number;
  size: string;
  colorEn: string; // chosen colourway (localised pair stored for display-independence)
  colorRu: string;
  qty: number;
  // The colourway's own row, the PDP slug and the photograph of the colour that
  // was picked. Optional because lines persisted before this existed have none
  // — the bag still renders them, just without a thumbnail or a link back.
  productId?: string;
  slug?: string;
  image?: string;
};

const lineId = (key: number, size: string, colorEn: string) => `${key}-${size}-${colorEn}`;

type BagSnapshot = {
  readonly ready: boolean;
  readonly items: readonly WhiteBagItem[];
};
const EMPTY_ITEMS: readonly WhiteBagItem[] = Object.freeze([]);
const SERVER_SNAPSHOT: BagSnapshot = Object.freeze({ready: false, items: EMPTY_ITEMS});

let items: WhiteBagItem[] = [];
let loaded = false;
let hydrated = false;
let clientSnapshot: BagSnapshot = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

function emit(): void {
  clientSnapshot = {ready: hydrated, items: [...items]};
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getClientSnapshot = () => clientSnapshot;
const getServerSnapshot = () => SERVER_SNAPSHOT;

// A separate channel for "this just went in", so the confirmation popup fires
// from the store rather than from each call site. The bag is filled from the
// product page, the card's quick add and the sets page, and a caller that
// forgot to raise the popup would be a silent bug — here there is nowhere to
// forget it.
const addListeners = new Set<(_item: WhiteBagItem) => void>();

export function subscribeWhiteBagAdds(fn: (_item: WhiteBagItem) => void): () => void {
  addListeners.add(fn);
  return () => {
    addListeners.delete(fn);
  };
}

// Normalise persisted data: legacy rows may lack qty or use old composite ids,
// and duplicates must merge into a single line keyed by product+size.
// Storage is same-origin writable — cap what we accept so a hand-edited value
// can't render an unbounded list or an Infinity total.
const MAX_LINES = 100;
const MAX_QTY = 99;
// Слаги витрины — транслитерация: строчные латинские буквы, цифры и дефис.
const SLUG = /^[a-z0-9-]+$/;

function normalise(raw: unknown): WhiteBagItem[] {
  if (!Array.isArray(raw)) return [];
  const byLine = new Map<string, WhiteBagItem>();
  for (const r of raw as WhiteBagItem[]) {
    // Drop rows without a finite price: they can't render a line total or bag
    // total and would poison both with NaN (fmt(i.price * i.qty), reduce()).
    if (r == null || typeof r.key !== 'number' || typeof r.size !== 'string' || !Number.isFinite(r.price)) continue;
    // Legacy rows (added before colour tracking) carry no colour — keep them as
    // an empty colourway so they survive the migration without merging.
    const colorEn = typeof r.colorEn === 'string' ? r.colorEn : '';
    const colorRu = typeof r.colorRu === 'string' ? r.colorRu : '';
    const en = typeof r.en === 'string' ? r.en : '';
    const ru = typeof r.ru === 'string' ? r.ru : '';
    // Rows written before the bag carried the variant have none of these; a
    // non-string is treated the same as missing rather than rendered raw.
    // Storage is hand-editable, and these two leave the module: `image` is fed to
    // next/image and `slug` becomes an href. So they are accepted only in the
    // shape the app itself writes — a same-origin path (a leading `//` is a
    // protocol-relative URL, i.e. off-origin) and a transliterated slug. A value
    // that fails drops the field, not the line: the bag still shows the garment,
    // just without a thumbnail or a link back.
    const productId = typeof r.productId === 'string' ? r.productId : undefined;
    const slug = typeof r.slug === 'string' && SLUG.test(r.slug) ? r.slug : undefined;
    const image =
      typeof r.image === 'string' && r.image.startsWith('/') && !r.image.startsWith('//') ? r.image : undefined;
    const id = lineId(r.key, r.size, colorEn);
    const qty = Number.isFinite(r.qty) && r.qty > 0 ? Math.min(Math.floor(r.qty), MAX_QTY) : 1;
    const existing = byLine.get(id);
    if (byLine.size >= MAX_LINES && !existing) continue;
    if (existing) existing.qty = Math.min(existing.qty + qty, MAX_QTY);
    else byLine.set(id, {id, key: r.key, en, ru, price: r.price, size: r.size, colorEn, colorRu, qty, productId, slug, image});
  }
  return [...byLine.values()];
}

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) items = normalise(JSON.parse(raw));
  } catch {
    /* corrupt / unavailable storage — start empty */
  }
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable — keep in-memory only */
  }
  emit();
}

// Re-read the bag from localStorage and broadcast — used when another tab
// mutated it (the `storage` event fires only in other tabs).
function syncFromStorage(): void {
  try {
    const raw = localStorage.getItem(KEY);
    items = raw ? normalise(JSON.parse(raw)) : [];
  } catch {
    items = [];
  }
  loaded = true;
  emit();
}

// Bind the cross-tab listener once for the page lifetime (key===null on clear).
let storageBound = false;
function ensureStorageSync(): void {
  if (storageBound || typeof window === 'undefined') return;
  storageBound = true;
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) syncFromStorage();
  });
}

export function addToWhiteBag(item: Omit<WhiteBagItem, 'id' | 'qty'>): void {
  const id = lineId(item.key, item.size, item.colorEn);
  const existing = items.find((i) => i.id === id);
  if (existing) {
    items = items.map((i) => (i.id === id ? {...i, qty: Math.min(i.qty + 1, MAX_QTY)} : i));
  } else {
    // At the cap the add is refused — and must not announce a success that did
    // not happen.
    if (items.length >= MAX_LINES) return;
    items = [...items, {...item, id, qty: 1}];
  }
  persist();
  const added = items.find((i) => i.id === id);
  if (added) for (const fn of addListeners) fn(added);
  // Tracked here, not per call site: every caller (PDP, card quick-add, sets
  // page) already funnels through this one function, and the variant id
  // travels with the item itself — no separate lookup needed.
  if (added) trackSiteEvent('add_to_cart', {productId: added.productId});
}

export function setWhiteBagQty(id: string, qty: number): void {
  const next = Math.min(Math.max(1, Math.floor(qty)), MAX_QTY);
  let changed = false;
  items = items.map((i) => {
    if (i.id !== id || i.qty === next) return i;
    changed = true;
    return {...i, qty: next};
  });
  if (changed) persist();
}

export function removeFromWhiteBag(id: string): void {
  const next = items.filter((i) => i.id !== id);
  if (next.length === items.length) return;
  items = next;
  persist();
}

export function __resetWhiteBagForTests(): void {
  items = [];
  loaded = false;
  hydrated = false;
  clientSnapshot = SERVER_SNAPSHOT;
  listeners.clear();
  addListeners.clear();
}

export function useWhiteBag() {
  const snapshot = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  useEffect(() => {
    ensureStorageSync();
    if (!hydrated || !loaded) {
      load();
      hydrated = true;
      emit();
    }
  }, []);

  return {
    ready: snapshot.ready,
    items: snapshot.items,
    count: snapshot.items.reduce((sum, i) => sum + i.qty, 0),
    add: addToWhiteBag,
    setQty: setWhiteBagQty,
    remove: removeFromWhiteBag,
  };
}
