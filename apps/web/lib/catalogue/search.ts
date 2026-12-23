import {whiteCatLabel} from './select';
import type {WhiteCat, WhiteProduct} from './types';

export interface WhiteSearchColor {
  en: string;
  ru: string;
  hex: string;
  price?: number;
  sale?: number;
  nm?: number;
}

export interface WhiteSearchItem {
  key: number;
  slug: string;
  cat: WhiteCat;
  en: string;
  ru: string;
  price?: number;
  sale?: number;
  nm?: number;
  image: string;
  colors: WhiteSearchColor[];
  searchText: string;
}

export type WhiteSearchMatchReason =
  | 'title'
  | 'category'
  | 'color'
  | 'article'
  | 'details'
  | 'fuzzy'
  | 'layout';

export interface WhiteSearchMatch<T extends WhiteSearchItem = WhiteSearchItem> {
  item: T;
  score: number;
  matchedBy: WhiteSearchMatchReason[];
  matchedColorIndex?: number;
}

export const QUICK_SEARCH_SUGGESTIONS: Record<'ru' | 'en', readonly string[]> = {
  ru: ['Свитшот', 'Платья', 'Гипюр', 'Верхняя одежда', 'Чёрный', 'Бордовый'],
  en: ['Sweatshirt', 'Dresses', 'Guipure', 'Outerwear', 'Black', 'Burgundy'],
};

const RECENT_SEARCHES_KEY = 'wv-recent-searches';
const MAX_RECENT_SEARCHES = 6;
const MAX_RECENT_QUERY_LENGTH = 60;
const ARTICLE_PREFIX_RE = /^\d{4,}$/;

const EN_TO_RU_BASE: Readonly<Record<string, string>> = {
  q: 'й',
  w: 'ц',
  e: 'у',
  r: 'к',
  t: 'е',
  y: 'н',
  u: 'г',
  i: 'ш',
  o: 'щ',
  p: 'з',
  '[': 'х',
  ']': 'ъ',
  a: 'ф',
  s: 'ы',
  d: 'в',
  f: 'а',
  g: 'п',
  h: 'р',
  j: 'о',
  k: 'л',
  l: 'д',
  ';': 'ж',
  "'": 'э',
  z: 'я',
  x: 'ч',
  c: 'с',
  v: 'м',
  b: 'и',
  n: 'т',
  m: 'ь',
  ',': 'б',
  '.': 'ю',
  '`': 'е',
};

const EN_TO_RU_SHIFTED: Readonly<Record<string, string>> = {
  '{': 'Х',
  '}': 'Ъ',
  ':': 'Ж',
  '"': 'Э',
  '<': 'Б',
  '>': 'Ю',
  '~': 'Е',
};

const EN_TO_RU: Record<string, string> = {...EN_TO_RU_BASE, ...EN_TO_RU_SHIFTED};
const RU_TO_EN: Record<string, string> = {ё: '`', Ё: '~'};

for (const [en, ru] of Object.entries(EN_TO_RU_BASE)) {
  if (en !== en.toUpperCase()) {
    EN_TO_RU[en.toUpperCase()] = ru.toUpperCase();
  }
  RU_TO_EN[ru] = en;
  if (ru !== ru.toUpperCase()) {
    RU_TO_EN[ru.toUpperCase()] = en.toUpperCase();
  }
}

for (const [en, ru] of Object.entries(EN_TO_RU_SHIFTED)) {
  RU_TO_EN[ru] = en;
}

export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function swapKeyboardLayout(raw: string): {text: string; swapped: boolean} {
  let latinCount = 0;
  let cyrillicCount = 0;
  for (const ch of raw) {
    if (/[a-zA-Z]/.test(ch)) latinCount += 1;
    else if (/[а-яА-ЯёЁ]/.test(ch)) cyrillicCount += 1;
  }

  if (latinCount === 0 && cyrillicCount === 0) {
    return {text: raw, swapped: false};
  }

  const map = latinCount >= cyrillicCount ? EN_TO_RU : RU_TO_EN;
  let text = '';
  for (const ch of raw) {
    text += map[ch] ?? ch;
  }

  const normOrig = normalizeSearchText(raw);
  const normSwapped = normalizeSearchText(text);
  const swapped = text !== raw && normSwapped.length > 0 && normSwapped !== normOrig;
  return {text, swapped};
}

function appendDistinctArticles(
  target: string[],
  seen: Set<string>,
  values: ReadonlyArray<number | string | undefined>,
): void {
  for (const value of values) {
    if (value == null) continue;
    const str = String(value).trim();
    if (!str || seen.has(str)) continue;
    seen.add(str);
    target.push(str);
  }
}

export function buildProductSearchText(
  product: Pick<WhiteProduct, 'descRu' | 'descEn' | 'compositionRu' | 'compositionEn' | 'colors' | 'nm'>,
): string {
  const parts: string[] = [];
  for (const text of [product.descRu, product.descEn, product.compositionRu, product.compositionEn]) {
    const trimmed = text?.trim();
    if (trimmed) parts.push(trimmed);
  }

  const seenArticles = new Set<string>();
  appendDistinctArticles(parts, seenArticles, [product.nm, ...product.colors.map((c) => c.nm)]);

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function toSearchItem(product: WhiteProduct): WhiteSearchItem {
  const colors: WhiteSearchColor[] = product.colors.map((c) => {
    const color: WhiteSearchColor = {
      en: c.en,
      ru: c.ru,
      hex: c.hex,
    };
    if (c.price !== undefined) color.price = c.price;
    if (c.sale !== undefined) color.sale = c.sale;
    if (c.nm !== undefined) color.nm = c.nm;
    return color;
  });

  const item: WhiteSearchItem = {
    key: product.key,
    slug: product.slug,
    cat: product.cat,
    en: product.en,
    ru: product.ru,
    image: product.image,
    colors,
    searchText: buildProductSearchText(product),
  };
  if (product.price !== undefined) item.price = product.price;
  if (product.sale !== undefined) item.sale = product.sale;
  if (product.nm !== undefined) item.nm = product.nm;
  return item;
}

function splitWords(normalized: string): string[] {
  return normalized ? normalized.split(' ').filter(Boolean) : [];
}

function withinOneEdit(a: string, b: string): {matched: boolean; transposition: boolean} {
  if (a === b) return {matched: true, transposition: false};
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return {matched: false, transposition: false};

  if (lenA === lenB) {
    let firstDiff = -1;
    let secondDiff = -1;
    for (let i = 0; i < lenA; i += 1) {
      if (a[i] === b[i]) continue;
      if (firstDiff === -1) firstDiff = i;
      else if (secondDiff === -1) secondDiff = i;
      else return {matched: false, transposition: false};
    }
    if (secondDiff === -1) return {matched: true, transposition: false};
    const isTransposition =
      secondDiff === firstDiff + 1 &&
      a[firstDiff] === b[secondDiff] &&
      a[secondDiff] === b[firstDiff];
    return {matched: isTransposition, transposition: isTransposition};
  }

  const shorter = lenA < lenB ? a : b;
  const longer = lenA < lenB ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i += 1;
      j += 1;
    } else if (!skipped) {
      skipped = true;
      j += 1;
    } else {
      return {matched: false, transposition: false};
    }
  }
  return {matched: true, transposition: false};
}

function matchesFuzzyWord(token: string, candidate: string): boolean {
  if (token.length < 4) return false;
  const edit = withinOneEdit(token, candidate);
  if (!edit.matched) return false;
  if (token.length === 4) {
    return token[0] === candidate[0] || edit.transposition;
  }
  return true;
}

function scoreFieldWords(
  token: string,
  words: readonly string[],
  texts: readonly string[],
  scores: {exact: number; prefix: number; substring: number},
): number {
  let best = 0;
  for (const word of words) {
    if (word === token) return scores.exact;
    if (word.startsWith(token) && scores.prefix > best) best = scores.prefix;
  }
  if (best < scores.substring && token.length >= 2) {
    for (const text of texts) {
      if (text.includes(token)) {
        best = scores.substring;
        break;
      }
    }
  }
  return best;
}

function scoreItem<T extends WhiteSearchItem>(
  item: T,
  normQuery: string,
  tokens: readonly string[],
): WhiteSearchMatch<T> | null {
  const normEn = normalizeSearchText(item.en);
  const normRu = normalizeSearchText(item.ru);
  const titleTexts = [normRu, normEn];
  const titleWords = [...splitWords(normRu), ...splitWords(normEn)];

  const articles: string[] = [];
  const seenArticles = new Set<string>();
  appendDistinctArticles(articles, seenArticles, [item.nm, ...item.colors.map((c) => c.nm)]);

  const catRu = normalizeSearchText(whiteCatLabel(item.cat, 'ru'));
  const catEn = normalizeSearchText(whiteCatLabel(item.cat, 'en'));
  const catSlug = normalizeSearchText(item.cat);
  const catTexts = [catRu, catEn, catSlug];
  const catWords = [...splitWords(catRu), ...splitWords(catEn), ...splitWords(catSlug)];

  const colors = item.colors.map((c, index) => {
    const cRu = normalizeSearchText(c.ru);
    const cEn = normalizeSearchText(c.en);
    return {
      index,
      texts: [cRu, cEn],
      words: [...splitWords(cRu), ...splitWords(cEn)],
    };
  });

  const normDetails = normalizeSearchText(item.searchText);
  const detailWords = splitWords(normDetails);

  let score = 0;
  const reasons = new Set<WhiteSearchMatchReason>();
  let matchedColorIndex: number | undefined;

  if (normEn === normQuery || normRu === normQuery) {
    score += 120;
    reasons.add('title');
  }

  for (const token of tokens) {
    let tokenMatched = false;

    const titleScore = scoreFieldWords(token, titleWords, titleTexts, {
      exact: 50,
      prefix: 36,
      substring: 24,
    });
    if (titleScore > 0) {
      score += titleScore;
      reasons.add('title');
      tokenMatched = true;
    }

    let articleScore = 0;
    if (articles.some((a) => a === token)) {
      articleScore = 90;
    } else if (ARTICLE_PREFIX_RE.test(token) && articles.some((a) => a.startsWith(token))) {
      articleScore = 45;
    }
    if (articleScore > 0) {
      score += articleScore;
      reasons.add('article');
      tokenMatched = true;
    }

    const catScore = scoreFieldWords(token, catWords, catTexts, {
      exact: 32,
      prefix: 26,
      substring: 26,
    });
    if (catScore > 0) {
      score += catScore;
      reasons.add('category');
      tokenMatched = true;
    }

    let bestColorScore = 0;
    let firstMatchingColor: number | undefined;
    for (const color of colors) {
      const cScore = scoreFieldWords(token, color.words, color.texts, {
        exact: 30,
        prefix: 24,
        substring: 24,
      });
      if (cScore > 0) {
        if (firstMatchingColor === undefined) firstMatchingColor = color.index;
        if (cScore > bestColorScore) bestColorScore = cScore;
      }
    }
    if (bestColorScore > 0) {
      score += bestColorScore;
      reasons.add('color');
      if (matchedColorIndex === undefined) matchedColorIndex = firstMatchingColor;
      tokenMatched = true;
    }

    let detailScore = 0;
    if (detailWords.some((word) => word.startsWith(token))) {
      detailScore = 18;
    } else if (token.length >= 2 && normDetails.includes(token)) {
      detailScore = 14;
    }
    if (detailScore > 0) {
      score += detailScore;
      reasons.add('details');
      tokenMatched = true;
    }

    if (!tokenMatched && token.length >= 4) {
      const fuzzyTitleOrCat =
        titleWords.some((word) => matchesFuzzyWord(token, word)) ||
        catWords.some((word) => matchesFuzzyWord(token, word));

      let fuzzyColorIndex: number | undefined;
      for (const color of colors) {
        if (color.words.some((word) => matchesFuzzyWord(token, word))) {
          fuzzyColorIndex = color.index;
          break;
        }
      }

      if (fuzzyTitleOrCat || fuzzyColorIndex !== undefined) {
        score += 12;
        reasons.add('fuzzy');
        if (matchedColorIndex === undefined && fuzzyColorIndex !== undefined) {
          matchedColorIndex = fuzzyColorIndex;
        }
        tokenMatched = true;
      } else if (detailWords.some((word) => matchesFuzzyWord(token, word))) {
        score += 8;
        reasons.add('fuzzy');
        tokenMatched = true;
      }
    }

    if (!tokenMatched) return null;
  }

  const match: WhiteSearchMatch<T> = {
    item,
    score,
    matchedBy: Array.from(reasons),
  };
  if (matchedColorIndex !== undefined) match.matchedColorIndex = matchedColorIndex;
  return match;
}

function runScoredSearch<T extends WhiteSearchItem>(
  items: readonly T[],
  normQuery: string,
  tokens: readonly string[],
): WhiteSearchMatch<T>[] {
  const scored: Array<{match: WhiteSearchMatch<T>; order: number}> = [];
  for (let i = 0; i < items.length; i += 1) {
    const match = scoreItem(items[i]!, normQuery, tokens);
    if (match) scored.push({match, order: i});
  }
  scored.sort((a, b) => b.match.score - a.match.score || a.order - b.order);
  return scored.map((entry) => entry.match);
}

function applyLimit<T extends WhiteSearchItem>(
  matches: WhiteSearchMatch<T>[],
  limit?: number,
): WhiteSearchMatch<T>[] {
  if (limit === undefined) return matches;
  return matches.slice(0, Math.max(0, limit));
}

export function searchCatalogue<T extends WhiteSearchItem>(
  items: readonly T[],
  rawQuery: string,
  options?: {cat?: WhiteCat | 'all'; limit?: number},
): {matches: WhiteSearchMatch<T>[]; correctedQuery?: string} {
  const filtered =
    options?.cat && options.cat !== 'all' ? items.filter((item) => item.cat === options.cat) : items;

  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) {
    const emptyMatches = filtered.map((item) => ({
      item,
      score: 0,
      matchedBy: [] as WhiteSearchMatchReason[],
    }));
    return {
      matches: applyLimit(emptyMatches, options?.limit),
    };
  }

  const tokens = splitWords(normQuery);
  const directMatches = runScoredSearch(filtered, normQuery, tokens);
  if (directMatches.length > 0) {
    return {
      matches: applyLimit(directMatches, options?.limit),
    };
  }

  const {text: swappedText, swapped} = swapKeyboardLayout(rawQuery);
  if (swapped) {
    const swappedNorm = normalizeSearchText(swappedText);
    const swappedTokens = splitWords(swappedNorm);
    if (swappedTokens.length > 0) {
      const swappedMatches = runScoredSearch(filtered, swappedNorm, swappedTokens);
      if (swappedMatches.length > 0) {
        const tagged: WhiteSearchMatch<T>[] = swappedMatches.map((match) => ({
          ...match,
          matchedBy: match.matchedBy.includes('layout')
            ? match.matchedBy
            : [...match.matchedBy, 'layout' as const],
        }));
        return {
          matches: applyLimit(tagged, options?.limit),
          correctedQuery: swappedText.trim(),
        };
      }
    }
  }

  return {matches: []};
}

export function searchWhiteProducts(
  products: readonly WhiteProduct[],
  rawQuery: string,
  searchMetaByKey?: Readonly<Record<number, string>>,
  options?: {cat?: WhiteCat | 'all'},
): {items: WhiteProduct[]; correctedQuery?: string} {
  if (rawQuery.trim() === '') {
    const items =
      options?.cat && options.cat !== 'all'
        ? products.filter((product) => product.cat === options.cat)
        : [...products];
    return {items};
  }

  const indexed = products.map((product) => {
    const base = toSearchItem(product);
    const extraMeta = searchMetaByKey?.[product.key]?.trim();
    const searchText = extraMeta
      ? [base.searchText, extraMeta].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
      : base.searchText;
    return {...base, searchText, product};
  });

  const result = searchCatalogue(indexed, rawQuery, options);
  const items = result.matches.map((match) => match.item.product);
  return result.correctedQuery !== undefined ? {items, correctedQuery: result.correctedQuery} : {items};
}

export function highlightMatches(text: string, query: string): Array<{text: string; match: boolean}> {
  if (text === '') return [];
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return [{text, match: false}];

  const tokens = Array.from(new Set(splitWords(normQuery)));
  if (tokens.length === 0) return [{text, match: false}];

  let projected = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === 'ё' || ch === 'Ё') {
      projected += 'е';
    } else {
      const lower = ch.toLowerCase();
      projected += lower.length === 1 ? lower : ch;
    }
  }

  const spans: Array<{start: number; end: number}> = [];
  for (const token of tokens) {
    let from = 0;
    while (from < projected.length) {
      const idx = projected.indexOf(token, from);
      if (idx === -1) break;
      spans.push({start: idx, end: idx + token.length});
      from = idx + 1;
    }
  }

  if (spans.length === 0) return [{text, match: false}];

  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{start: number; end: number}> = [spans[0]!];
  for (let i = 1; i < spans.length; i += 1) {
    const current = spans[i]!;
    const prev = merged[merged.length - 1]!;
    if (current.start <= prev.end) {
      if (current.end > prev.end) prev.end = current.end;
    } else {
      merged.push(current);
    }
  }

  const parts: Array<{text: string; match: boolean}> = [];
  let cursor = 0;
  for (const span of merged) {
    if (span.start > cursor) {
      parts.push({text: text.slice(cursor, span.start), match: false});
    }
    parts.push({text: text.slice(span.start, span.end), match: true});
    cursor = span.end;
  }
  if (cursor < text.length) {
    parts.push({text: text.slice(cursor), match: false});
  }
  return parts;
}

function normalizeRecentList(values: readonly unknown[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const cleaned = value.trim().slice(0, MAX_RECENT_QUERY_LENGTH);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_RECENT_SEARCHES) break;
  }
  return result;
}

function writeRecentSearches(items: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors (private mode / quota exceeded).
  }
}

export function readRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeRecentList(parsed) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(query: string): string[] {
  const cleaned = query.trim().slice(0, MAX_RECENT_QUERY_LENGTH);
  const existing = readRecentSearches();
  if (!cleaned) return existing;
  const next = normalizeRecentList([cleaned, ...existing]);
  writeRecentSearches(next);
  return next;
}

export function removeRecentSearch(query: string): string[] {
  const target = query.trim().slice(0, MAX_RECENT_QUERY_LENGTH).toLowerCase();
  const next = readRecentSearches().filter((entry) => entry.toLowerCase() !== target);
  writeRecentSearches(next);
  return next;
}

export function clearRecentSearches(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Ignore storage errors.
  }
}
