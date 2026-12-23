import {describe, it, expect, beforeEach, vi} from 'vitest';
import {WHITE_CATS, whiteCatLabel} from './select';
import type {WhiteProduct} from './types';
import {
  QUICK_SEARCH_SUGGESTIONS,
  buildProductSearchText,
  clearRecentSearches,
  highlightMatches,
  normalizeSearchText,
  readRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
  searchCatalogue,
  searchWhiteProducts,
  swapKeyboardLayout,
  toSearchItem,
} from './search';

const makeProduct = (overrides: Partial<WhiteProduct> & {key: number; slug: string; en: string; ru: string; cat: WhiteProduct['cat']}): WhiteProduct => ({
  id: `m-${overrides.key}`,
  descEn: '',
  descRu: '',
  compositionEn: '',
  compositionRu: '',
  careEn: '',
  careRu: '',
  image: `/images/white/products/${overrides.slug}.jpg`,
  colors: [
    {id: `wb-${overrides.key}-1`, key: 'black', hex: '#000000', en: 'Black', ru: 'Чёрный'},
  ],
  ...overrides,
});

const SAMPLE_PRODUCTS: WhiteProduct[] = [
  makeProduct({
    key: 1,
    slug: 'svitshot-oversayz',
    cat: 'knitwear',
    en: 'Oversized Sweatshirt',
    ru: 'Свитшот оверсайз',
    price: 5900,
    sale: 4900,
    nm: 200100100,
    descRu: 'Плотный футер без начёса на каждый день',
    descEn: 'Heavyweight cotton fleece sweatshirt',
    compositionRu: 'Хлопок 100%',
    compositionEn: 'Cotton 100%',
    colors: [
      {id: 'wb-1-1', key: 'black', hex: '#111111', en: 'Black', ru: 'Чёрный', nm: 200100101, price: 5900},
      {id: 'wb-1-2', key: 'burgundy', hex: '#5b1f27', en: 'Burgundy', ru: 'Бордовый', nm: 200100102, price: 6100, sale: 5200},
    ],
  }),
  makeProduct({
    key: 2,
    slug: 'plate-gipyur-midi',
    cat: 'dresses',
    en: 'Guipure Midi Dress',
    ru: 'Платье миди с гипюром',
    price: 8900,
    nm: 300200200,
    descRu: 'Вечернее платье с тонкой вставкой гипюр по лифу',
    descEn: 'Evening silhouette with guipure bodice',
    compositionRu: 'Вискоза 70%, полиэстер 30%',
    compositionEn: 'Viscose 70%, polyester 30%',
    colors: [
      {id: 'wb-2-1', key: 'ivory', hex: '#f4efe6', en: 'Ivory', ru: 'Молочный', nm: 300200201},
      {id: 'wb-2-2', key: 'emerald', hex: '#1f4e3d', en: 'Emerald', ru: 'Изумрудный', nm: 300200202},
    ],
  }),
  makeProduct({
    key: 3,
    slug: 'palto-pidzhak',
    cat: 'outerwear',
    en: 'Tailored Coat Blazer',
    ru: 'Пальто-пиджак приталенное',
    price: 12900,
    nm: 400300300,
    descRu: 'Классическое пальто с шерстью для демисезона',
    descEn: 'Structured wool blend blazer coat',
    compositionRu: 'Шерсть 65%, вискоза 35%',
    compositionEn: 'Wool 65%, viscose 35%',
    colors: [
      {id: 'wb-3-1', key: 'espresso', hex: '#3d2b24', en: 'Espresso', ru: 'Шоколадный'},
    ],
  }),
  makeProduct({
    key: 4,
    slug: 'yubka-atlasnaya',
    cat: 'skirts',
    en: 'Satin Balloon Skirt',
    ru: 'Юбка-баллон атласная',
    price: 4900,
    nm: 500400400,
    descRu: 'Лёгкий сатин и выраженный объём на талии',
    descEn: 'Soft sheen satin skirt with volume',
    compositionRu: 'Полиэстер 100%',
    compositionEn: 'Polyester 100%',
    colors: [
      {id: 'wb-4-1', key: 'red', hex: '#8b1e24', en: 'Red', ru: 'Красный', nm: 500400401},
      {id: 'wb-4-2', key: 'black', hex: '#000000', en: 'Black', ru: 'Чёрный', nm: 500400402},
    ],
  }),
  makeProduct({
    key: 5,
    slug: 'kostyum-baza',
    cat: 'tailoring',
    en: 'Everyday Suit',
    ru: 'Костюм базовый',
    descRu: 'В комплекте жакет и брюки, отлично с чёрным топом',
    descEn: 'Two-piece suit styled with guipure trim',
    compositionRu: 'Лён 50%, хлопок 50%',
    compositionEn: 'Linen 50%, cotton 50%',
    colors: [
      {id: 'wb-5-1', key: 'sand', hex: '#d8cbb8', en: 'Sand', ru: 'Песочный'},
    ],
  }),
];

const SAMPLE_ITEMS = SAMPLE_PRODUCTS.map(toSearchItem);

describe('QUICK_SEARCH_SUGGESTIONS', () => {
  it('provides deduplicated RU and EN quick suggestions without duplicating category labels', () => {
    expect(QUICK_SEARCH_SUGGESTIONS.ru).toEqual([
      'Свитшот',
      'Бархат',
      'Гипюр',
      'Бомбер',
      'Чёрный',
      'Бордовый',
    ]);
    expect(QUICK_SEARCH_SUGGESTIONS.en).toEqual([
      'Sweatshirt',
      'Velvet',
      'Guipure',
      'Bomber',
      'Black',
      'Burgundy',
    ]);
    expect(QUICK_SEARCH_SUGGESTIONS.ru).toHaveLength(6);
    expect(QUICK_SEARCH_SUGGESTIONS.en).toHaveLength(6);

    const ruCategories = new Set(
      ['Все', ...WHITE_CATS.map((cat) => whiteCatLabel(cat, 'ru'))].map(normalizeSearchText),
    );
    const enCategories = new Set(
      ['All', ...WHITE_CATS.map((cat) => whiteCatLabel(cat, 'en'))].map(normalizeSearchText),
    );

    for (const suggestion of QUICK_SEARCH_SUGGESTIONS.ru) {
      expect(ruCategories.has(normalizeSearchText(suggestion))).toBe(false);
    }
    for (const suggestion of QUICK_SEARCH_SUGGESTIONS.en) {
      expect(enCategories.has(normalizeSearchText(suggestion))).toBe(false);
    }
  });
});

describe('normalizeSearchText', () => {
  it('lowercases, folds ё to е, collapses non-alphanumerics, and trims', () => {
    expect(normalizeSearchText('  Чёрный — СВИТШОТ,  №1!  ')).toBe('черный свитшот 1');
    expect(normalizeSearchText('Ёлочный  лён')).toBe('елочный лен');
    expect(normalizeSearchText('   ...---   ')).toBe('');
  });
});

describe('buildProductSearchText & toSearchItem', () => {
  it('joins descriptions, compositions, and distinct product/colour nm values', () => {
    const product = makeProduct({
      key: 99,
      slug: 'dup-nm',
      cat: 'dresses',
      en: 'Test',
      ru: 'Тест',
      nm: 123456,
      descRu: '  Мягкая   ткань ',
      descEn: 'Soft fabric',
      compositionRu: 'Шёлк 100%',
      compositionEn: '',
      colors: [
        {id: 'c1', key: 'a', hex: '#000', en: 'Black', ru: 'Чёрный', nm: 123456},
        {id: 'c2', key: 'b', hex: '#fff', en: 'White', ru: 'Белый', nm: 654321},
        {id: 'c3', key: 'c', hex: '#aaa', en: 'Grey', ru: 'Серый'},
      ],
    });
    expect(buildProductSearchText(product)).toBe('Мягкая ткань Soft fabric Шёлк 100% 123456 654321');
    const item = toSearchItem(product);
    expect(item.searchText).toBe('Мягкая ткань Soft fabric Шёлк 100% 123456 654321');
    expect('price' in item).toBe(false);
    expect('sale' in item).toBe(false);
    expect(item.nm).toBe(123456);
    expect(item.colors).toEqual([
      {en: 'Black', ru: 'Чёрный', hex: '#000', nm: 123456},
      {en: 'White', ru: 'Белый', hex: '#fff', nm: 654321},
      {en: 'Grey', ru: 'Серый', hex: '#aaa'},
    ]);
  });

  it('omits undefined optional pricing fields on item and colors', () => {
    const item = toSearchItem(SAMPLE_PRODUCTS[0]!);
    expect(item.price).toBe(5900);
    expect(item.sale).toBe(4900);
    expect(item.colors[0]).toEqual({en: 'Black', ru: 'Чёрный', hex: '#111111', price: 5900, nm: 200100101});
    expect('sale' in item.colors[0]!).toBe(false);
    expect(item.colors[1]).toEqual({en: 'Burgundy', ru: 'Бордовый', hex: '#5b1f27', price: 6100, sale: 5200, nm: 200100102});
  });
});

describe('swapKeyboardLayout', () => {
  it('swaps QWERTY typos into Russian and Cyrillic typos into English', () => {
    expect(swapKeyboardLayout('gkfnmt')).toEqual({text: 'платье', swapped: true});
    expect(swapKeyboardLayout('cdbnijn')).toEqual({text: 'свитшот', swapped: true});
    expect(swapKeyboardLayout('Вкуыы')).toEqual({text: 'Dress', swapped: true});
    expect(swapKeyboardLayout('12345')).toEqual({text: '12345', swapped: false});
  });
});

describe('searchCatalogue', () => {
  it('returns filtered items in catalog order when query is empty', () => {
    const all = searchCatalogue(SAMPLE_ITEMS, '   ');
    expect(all.matches.map((m) => m.item.key)).toEqual([1, 2, 3, 4, 5]);
    expect(all.matches[0]?.score).toBe(0);
    expect(all.matches[0]?.matchedBy).toEqual([]);
    expect(all.correctedQuery).toBeUndefined();

    const limited = searchCatalogue(SAMPLE_ITEMS, '', {cat: 'dresses', limit: 1});
    expect(limited.matches.map((m) => m.item.key)).toEqual([2]);
  });

  it('scores full title > word > prefix > details > fuzzy and enforces tie-break order', () => {
    const exactTitle = searchCatalogue(SAMPLE_ITEMS, 'Свитшот оверсайз');
    expect(exactTitle.matches[0]?.item.key).toBe(1);
    expect(exactTitle.matches[0]?.score).toBeGreaterThan(200);
    expect(exactTitle.matches[0]?.matchedBy).toContain('title');

    const titleVsDetails = searchCatalogue(SAMPLE_ITEMS, 'гипюр');
    // Key 2 has "гипюром" in title (prefix +36) and "гипюр" in details (+18);
    // Key 5 only mentions "guipure" in English details.
    expect(titleVsDetails.matches.map((m) => m.item.key)).toEqual([2]);

    const guipureEn = searchCatalogue(SAMPLE_ITEMS, 'guipure');
    expect(guipureEn.matches.map((m) => m.item.key)).toEqual([2, 5]);
    expect(guipureEn.matches[0]!.score).toBeGreaterThan(guipureEn.matches[1]!.score);
    expect(guipureEn.matches[1]!.matchedBy).toEqual(['details']);
  });

  it('supports multi-word AND semantics regardless of order and folds е/ё', () => {
    const forward = searchCatalogue(SAMPLE_ITEMS, 'свитшот чёрный');
    const reverse = searchCatalogue(SAMPLE_ITEMS, 'черный свитшот');
    expect(forward.matches.map((m) => m.item.key)).toEqual([1]);
    expect(reverse.matches.map((m) => m.item.key)).toEqual([1]);
    expect(forward.matches[0]?.score).toBe(reverse.matches[0]?.score);
    expect(forward.matches[0]?.matchedBy).toEqual(expect.arrayContaining(['title', 'color']));
    expect(forward.matches[0]?.matchedColorIndex).toBe(0);
  });

  it('records matchedColorIndex for secondary colorways', () => {
    const burgundy = searchCatalogue(SAMPLE_ITEMS, 'бордовый');
    expect(burgundy.matches).toHaveLength(1);
    expect(burgundy.matches[0]?.item.key).toBe(1);
    expect(burgundy.matches[0]?.matchedColorIndex).toBe(1);
    expect(burgundy.matches[0]?.matchedBy).toContain('color');

    const blackSkirt = searchCatalogue(SAMPLE_ITEMS, 'юбка черный');
    expect(blackSkirt.matches[0]?.item.key).toBe(4);
    expect(blackSkirt.matches[0]?.matchedColorIndex).toBe(1);
  });

  it('matches WB article nm exactly and by 4+ digit prefix', () => {
    const exactModel = searchCatalogue(SAMPLE_ITEMS, '300200200');
    expect(exactModel.matches[0]?.item.key).toBe(2);
    expect(exactModel.matches[0]?.matchedBy).toContain('article');

    const exactColor = searchCatalogue(SAMPLE_ITEMS, '500400402');
    expect(exactColor.matches[0]?.item.key).toBe(4);
    expect(exactColor.matches[0]?.matchedBy).toContain('article');
    expect(exactColor.matches[0]?.score).toBeGreaterThanOrEqual(90);

    const prefix = searchCatalogue(SAMPLE_ITEMS, '200100');
    expect(prefix.matches[0]?.item.key).toBe(1);
    expect(prefix.matches[0]?.matchedBy).toContain('article');

    // Too short (< 4 digits) does not trigger article prefix match.
    const shortDigits = searchCatalogue(SAMPLE_ITEMS, '200');
    expect(shortDigits.matches.every((m) => !m.matchedBy.includes('article'))).toBe(true);
  });

  it('matches categories in RU, EN, and slug', () => {
    expect(searchCatalogue(SAMPLE_ITEMS, 'Верхняя одежда').matches.map((m) => m.item.key)).toEqual([3]);
    expect(searchCatalogue(SAMPLE_ITEMS, 'outerwear').matches[0]?.matchedBy).toContain('category');
    expect(searchCatalogue(SAMPLE_ITEMS, 'tailoring').matches.map((m) => m.item.key)).toEqual([5]);
  });

  it('handles 1-edit Damerau-Levenshtein typos (substitution, deletion, insertion, transposition)', () => {
    // Substitution
    const sub = searchCatalogue(SAMPLE_ITEMS, 'свитшод');
    expect(sub.matches[0]?.item.key).toBe(1);
    expect(sub.matches[0]?.matchedBy).toContain('fuzzy');

    // Deletion (missing character)
    const del = searchCatalogue(SAMPLE_ITEMS, 'свитшт');
    expect(del.matches[0]?.item.key).toBe(1);
    expect(del.matches[0]?.matchedBy).toContain('fuzzy');

    // Insertion (extra character)
    const ins = searchCatalogue(SAMPLE_ITEMS, 'свитшоот');
    expect(ins.matches[0]?.item.key).toBe(1);
    expect(ins.matches[0]?.matchedBy).toContain('fuzzy');

    // Adjacent transposition
    const trans = searchCatalogue(SAMPLE_ITEMS, 'свтишот');
    expect(trans.matches[0]?.item.key).toBe(1);
    expect(trans.matches[0]?.matchedBy).toContain('fuzzy');

    // Short 4-char word: same first letter allowed, different first letter without transposition blocked
    const sameFirst = searchCatalogue(SAMPLE_ITEMS, 'юбку');
    expect(sameFirst.matches[0]?.item.key).toBe(4);
    expect(sameFirst.matches[0]?.matchedBy).toContain('fuzzy');

    const diffFirst = searchCatalogue(SAMPLE_ITEMS, 'обка');
    expect(diffFirst.matches).toEqual([]);

    // Detail word fuzzy fallback (+8)
    const detailFuzzy = searchCatalogue(SAMPLE_ITEMS, 'вискозу');
    expect(detailFuzzy.matches[0]?.item.key).toBe(2);
    expect(detailFuzzy.matches[0]?.matchedBy).toContain('fuzzy');
    expect(detailFuzzy.matches[0]?.score).toBe(8);
  });

  it('falls back to keyboard layout swap only when original query yields 0 matches', () => {
    const corrected = searchCatalogue(SAMPLE_ITEMS, 'gkfnmt');
    expect(corrected.correctedQuery).toBe('платье');
    expect(corrected.matches[0]?.item.key).toBe(2);
    expect(corrected.matches[0]?.matchedBy).toContain('layout');

    // Normal EN/RU queries must never trigger layout swap.
    const normalEn = searchCatalogue(SAMPLE_ITEMS, 'dress');
    expect(normalEn.correctedQuery).toBeUndefined();
    expect(normalEn.matches[0]?.item.key).toBe(2);
    expect(normalEn.matches[0]?.matchedBy).not.toContain('layout');

    const normalRu = searchCatalogue(SAMPLE_ITEMS, 'платье');
    expect(normalRu.correctedQuery).toBeUndefined();
    expect(normalRu.matches[0]?.matchedBy).not.toContain('layout');
  });
});

describe('searchWhiteProducts', () => {
  it('supports searchMetaByKey when card descriptions are stripped and preserves correctedQuery', () => {
    const stripped = SAMPLE_PRODUCTS.map((p) => ({
      ...p,
      descRu: '',
      descEn: '',
      compositionRu: '',
      compositionEn: '',
    }));
    const meta = {1: 'плотный футер хлопок', 2: 'вечернее платье гипюр'};
    const found = searchWhiteProducts(stripped, 'футер', meta);
    expect(found.items.map((p) => p.key)).toEqual([1]);
    expect(found.correctedQuery).toBeUndefined();

    const layout = searchWhiteProducts(stripped, 'gkfnmt', meta);
    expect(layout.items.map((p) => p.key)).toEqual([2]);
    expect(layout.correctedQuery).toBe('платье');

    const empty = searchWhiteProducts(stripped, '   ', meta, {cat: 'skirts'});
    expect(empty.items.map((p) => p.key)).toEqual([4]);
  });
});

describe('highlightMatches', () => {
  it('preserves original casing and ё while highlighting matching tokens', () => {
    expect(highlightMatches('Чёрный свитшот', 'черный')).toEqual([
      {text: 'Чёрный', match: true},
      {text: ' свитшот', match: false},
    ]);
    expect(highlightMatches('Платье с гипюром', 'гипюр пла')).toEqual([
      {text: 'Пла', match: true},
      {text: 'тье с ', match: false},
      {text: 'гипюр', match: true},
      {text: 'ом', match: false},
    ]);
  });

  it('merges overlapping token spans and handles empty inputs', () => {
    expect(highlightMatches('Свитшот', 'свит витшо')).toEqual([
      {text: 'Свитшо', match: true},
      {text: 'т', match: false},
    ]);
    expect(highlightMatches('', 'свитшот')).toEqual([]);
    expect(highlightMatches('Пальто', '')).toEqual([{text: 'Пальто', match: false}]);
    expect(highlightMatches('Пальто', 'юбка')).toEqual([{text: 'Пальто', match: false}]);
  });
});

function installLocalStorageMock(): void {
  const store = new Map<string, string>();
  const mock = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
  };
  Object.defineProperty(globalThis, 'localStorage', {value: mock, configurable: true, writable: true});
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', {value: mock, configurable: true, writable: true});
  }
}

describe('recent searches storage', () => {
  beforeEach(() => {
    installLocalStorageMock();
    vi.restoreAllMocks();
  });

  it('saves, deduplicates case-insensitively newest-first, caps at 6 and 60 chars, removes, and clears', () => {
    expect(readRecentSearches()).toEqual([]);

    saveRecentSearch('Платье');
    saveRecentSearch('Свитшот');
    saveRecentSearch('  платье  ');
    expect(readRecentSearches()).toEqual(['платье', 'Свитшот']);

    const longQuery = 'а'.repeat(80);
    saveRecentSearch(longQuery);
    expect(readRecentSearches()[0]).toHaveLength(60);

    saveRecentSearch('Юбка');
    saveRecentSearch('Пальто');
    saveRecentSearch('Костюм');
    saveRecentSearch('Шёлк');
    const capped = readRecentSearches();
    expect(capped).toHaveLength(6);
    expect(capped[0]).toBe('Шёлк');
    expect(capped).not.toContain('Свитшот');

    expect(removeRecentSearch('ПАЛЬТО')).toEqual(['Шёлк', 'Костюм', 'Юбка', 'а'.repeat(60), 'платье']);

    clearRecentSearches();
    expect(readRecentSearches()).toEqual([]);
  });

  it('handles corrupt JSON and quota/security errors safely', () => {
    window.localStorage.setItem('wv-recent-searches', '{not-json');
    expect(readRecentSearches()).toEqual([]);

    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => saveRecentSearch('Платье')).not.toThrow();
    expect(saveRecentSearch('Юбка')).toEqual(['Юбка']);

    vi.spyOn(window.localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => clearRecentSearches()).not.toThrow();
  });
});
