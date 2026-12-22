// @vitest-environment node
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {AbstractIntlMessages} from 'next-intl';
import {describe, expect, it} from 'vitest';
import enMessages from '../../messages/en.json';
import ruMessages from '../../messages/ru.json';
import {
  pickAdminMessages,
  pickBaseMessages,
  pickEditorTickerMessages,
  pickNamespaces,
  pickShopMessages,
} from '../clientMessages';

const ru = ruMessages as unknown as AbstractIntlMessages;
const en = enMessages as unknown as AbstractIntlMessages;
const webRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

const TEST_FILE_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const SOURCE_FILE_RE = /\.[jt]sx?$/;
const USE_TRANSLATIONS_RE = /\buseTranslations\(\s*(['"`])([^'"`]+)\1\s*\)/g;

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
}

function collectSourceFiles(target: string): string[] {
  const abs = resolve(webRoot, target);
  const stats = statSync(abs);
  if (stats.isFile()) {
    return SOURCE_FILE_RE.test(abs) && !TEST_FILE_RE.test(abs) ? [abs] : [];
  }

  const files: string[] = [];
  for (const entry of readdirSync(abs, {withFileTypes: true})) {
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      files.push(...collectSourceFiles(join(target, entry.name)));
      continue;
    }
    if (SOURCE_FILE_RE.test(entry.name) && !TEST_FILE_RE.test(entry.name)) {
      files.push(resolve(abs, entry.name));
    }
  }
  return files;
}

function collectLocaleRootFiles(): string[] {
  const localeDir = resolve(webRoot, 'app/[locale]');
  const files: string[] = [];
  for (const entry of readdirSync(localeDir, {withFileTypes: true})) {
    if (!entry.isFile() || TEST_FILE_RE.test(entry.name)) continue;
    if ((entry.name.startsWith('White') && entry.name.endsWith('.tsx')) || entry.name === 'GiveawayBanner.tsx') {
      files.push(resolve(localeDir, entry.name));
    }
  }
  return files;
}

function collectNamespaceUsages(
  files: readonly string[],
  excluded: readonly string[] = [],
): Array<{file: string; namespace: string; root: string}> {
  const usages: Array<{file: string; namespace: string; root: string}> = [];
  for (const file of files) {
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const match of code.matchAll(USE_TRANSLATIONS_RE)) {
      const rawNs = match[2];
      if (!rawNs || excluded.includes(rawNs)) continue;
      const staticPrefix = rawNs.includes('${') ? rawNs.slice(0, rawNs.indexOf('${')) : rawNs;
      const root = staticPrefix.split('.')[0];
      if (!root) continue;
      usages.push({
        file: relative(webRoot, file),
        namespace: rawNs,
        root,
      });
    }
  }
  return usages;
}

describe('clientMessages', () => {
  it('pickNamespaces copies only existing defined requested top-level keys', () => {
    const picked = pickNamespaces(
      {common: {ok: 'OK'}, missing: undefined as unknown as string, admin: {title: 'Admin'}},
      ['common', 'missing', 'nonexistent'],
    );
    expect(picked).toEqual({common: {ok: 'OK'}});
    expect(Object.keys(picked)).toEqual(['common']);
  });

  it.each([
    ['ru', ru],
    ['en', en],
  ])('pickBaseMessages keeps only common and errors (%s)', (_locale, messages) => {
    const picked = pickBaseMessages(messages);
    expect(Object.keys(picked).sort()).toEqual(['common', 'errors']);
    for (const omitted of ['white', 'footer', 'auth', 'admin', 'cart', 'privacy', 'terms', 'offer', 'cookies', 'home', 'account', 'editor']) {
      expect(picked).not.toHaveProperty(omitted);
    }
  });

  it.each([
    ['ru', ru],
    ['en', en],
  ])('pickShopMessages keeps storefront namespaces and omits heavy unused ones (%s)', (_locale, messages) => {
    const picked = pickShopMessages(messages);
    expect(Object.keys(picked).sort()).toEqual(['auth', 'common', 'errors', 'footer', 'white']);
    for (const omitted of ['admin', 'privacy', 'terms', 'offer', 'cookies', 'home', 'account', 'editor']) {
      expect(picked).not.toHaveProperty(omitted);
    }
  });

  it('keeps serialized Russian shop messages under 35 KB', () => {
    const bytes = Buffer.byteLength(JSON.stringify(pickShopMessages(ru)), 'utf8');
    expect(bytes).toBeLessThan(35_000);
  });

  it.each([
    ['ru', ru],
    ['en', en],
  ])('pickAdminMessages keeps admin namespaces and omits storefront/legal ones (%s)', (_locale, messages) => {
    const picked = pickAdminMessages(messages);
    expect(Object.keys(picked).sort()).toEqual(['admin', 'auth', 'cart', 'common', 'errors']);
    for (const omitted of ['white', 'privacy', 'home']) {
      expect(picked).not.toHaveProperty(omitted);
    }
  });

  it.each([
    ['ru', ru, ruMessages.editor.ticker],
    ['en', en, enMessages.editor.ticker],
  ])('pickEditorTickerMessages returns only editor.ticker (%s)', (_locale, messages, expectedTicker) => {
    const picked = pickEditorTickerMessages(messages);
    expect(picked).toEqual({editor: {ticker: expectedTicker}});
    expect(Object.keys(picked)).toEqual(['editor']);
    expect(Object.keys(picked.editor as AbstractIntlMessages)).toEqual(['ticker']);
  });

  it('pickEditorTickerMessages returns empty object when editor.ticker is missing or malformed', () => {
    expect(pickEditorTickerMessages({})).toEqual({});
    expect(pickEditorTickerMessages({editor: 'invalid'})).toEqual({});
    expect(pickEditorTickerMessages({editor: null as unknown as AbstractIntlMessages})).toEqual({});
    expect(pickEditorTickerMessages({editor: [] as unknown as AbstractIntlMessages})).toEqual({});
    expect(pickEditorTickerMessages({editor: {workspace: {title: 'x'}}})).toEqual({});
    expect(pickEditorTickerMessages({editor: {ticker: undefined as unknown as AbstractIntlMessages}})).toEqual({});
  });

  it('covers every static useTranslations root used by the shop tree', () => {
    const shopFiles = [
      ...collectSourceFiles('app/[locale]/(shop)'),
      ...collectSourceFiles('app/[locale]/_info'),
      ...collectLocaleRootFiles(),
      ...collectSourceFiles('components/account'),
      ...collectSourceFiles('components/editor'),
      ...collectSourceFiles('components/error'),
      ...collectSourceFiles('components/loading'),
      ...collectSourceFiles('components/ui'),
    ];
    const usages = collectNamespaceUsages(shopFiles, ['editor.ticker']);
    expect(usages.length).toBeGreaterThan(0);

    for (const [locale, messages] of [['ru', ru], ['en', en]] as const) {
      const slice = pickShopMessages(messages);
      const missing = usages.filter(({root}) => !Object.prototype.hasOwnProperty.call(slice, root));
      expect(missing, `Missing shop namespaces in ${locale}`).toEqual([]);
    }
  });

  it('covers every static useTranslations root used by the admin tree', () => {
    const adminFiles = [
      ...collectSourceFiles('app/[locale]/(admin)'),
      ...collectSourceFiles('components/admin'),
      ...collectSourceFiles('components/Toaster.tsx'),
    ];
    const usages = collectNamespaceUsages(adminFiles);
    expect(usages.length).toBeGreaterThan(0);

    for (const [locale, messages] of [['ru', ru], ['en', en]] as const) {
      const slice = pickAdminMessages(messages);
      const missing = usages.filter(({root}) => !Object.prototype.hasOwnProperty.call(slice, root));
      expect(missing, `Missing admin namespaces in ${locale}`).toEqual([]);
    }
  });
});
