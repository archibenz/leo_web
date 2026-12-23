import {useEffect, useSyncExternalStore} from 'react';

// Variant 2 "White" — client-only wishlist, backed by localStorage. Mirrors
// useWhiteBag (module store + pub/sub) so every useWhiteFavourites() instance on
// a page stays in sync (header count, PDP heart, favourites list). Stores just
// the product keys; the favourites page resolves them against the catalogue it
// was handed by the API and quietly drops the ones it does not know.
// Honest: the heart persists, so a saved item is still saved after navigation.

const KEY = 'wv-favourites';

type FavouritesSnapshot = {
  readonly ready: boolean;
  readonly keys: readonly number[];
};
const EMPTY_KEYS: readonly number[] = Object.freeze([]);
const SERVER_SNAPSHOT: FavouritesSnapshot = Object.freeze({ready: false, keys: EMPTY_KEYS});

let keys: number[] = [];
let loaded = false;
let hydrated = false;
let clientSnapshot: FavouritesSnapshot = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

function emit(): void {
  clientSnapshot = {ready: hydrated, keys: [...keys]};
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

// Persisted data may be malformed (old shape, strings, duplicates) — keep only
// finite numbers, deduped, order preserved.
function normalise(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  // Same-origin storage can be hand-edited — don't accept an unbounded list.
  const MAX_KEYS = 200;
  for (const r of raw) {
    if (out.length >= MAX_KEYS) break;
    const n = typeof r === 'number' ? r : Number(r);
    if (Number.isFinite(n) && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) keys = normalise(JSON.parse(raw));
  } catch {
    /* corrupt / unavailable storage — start empty */
  }
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(keys));
  } catch {
    /* storage unavailable — keep in-memory only */
  }
  emit();
}

// Re-read favourites from localStorage and broadcast — used when another tab
// mutated them (the `storage` event fires only in other tabs).
function syncFromStorage(): void {
  try {
    const raw = localStorage.getItem(KEY);
    keys = raw ? normalise(JSON.parse(raw)) : [];
  } catch {
    keys = [];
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

export function isWhiteFavourite(key: number): boolean {
  load();
  return keys.includes(key);
}

export function toggleWhiteFavourite(key: number): void {
  if (!Number.isFinite(key)) return;
  keys = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
  persist();
}

export function removeWhiteFavourite(key: number): void {
  if (!keys.includes(key)) return;
  keys = keys.filter((k) => k !== key);
  persist();
}

export function __resetWhiteFavouritesForTests(): void {
  keys = [];
  loaded = false;
  hydrated = false;
  clientSnapshot = SERVER_SNAPSHOT;
  listeners.clear();
}

export function useWhiteFavourites() {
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
    keys: snapshot.keys,
    count: snapshot.keys.length,
    has: (key: number) => snapshot.keys.includes(key),
    toggle: toggleWhiteFavourite,
    remove: removeWhiteFavourite,
  };
}
