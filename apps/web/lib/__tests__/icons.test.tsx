import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';

import * as Icons from '@/components/icons';
import * as ThemeIcons from '@/components/icons/theme';
import {MENU_ICONS} from '@/components/admin/shell/menu-icons';

const WEB_ROOT = join(__dirname, '..', '..');

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    if (
      entry.name === 'node_modules' ||
      entry.name === '.next' ||
      entry.name.startsWith('.next-') ||
      entry.name === '__tests__'
    ) {
      continue;
    }
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(fullPath, out);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(fullPath);
  }
  return out;
}

describe('Solar Linear icons contract (Phase 69)', () => {
  it('every runtime icon exported by @/components/icons renders valid Solar Linear SVG', () => {
    const entries = Object.entries(Icons).filter(
      ([name]) => name !== 'default' && name !== 'module.exports' && name !== '__esModule',
    ) as Array<[string, Icons.LucideIcon]>;

    expect(entries.length).toBeGreaterThan(0);

    for (const [name, Icon] of entries) {
      const html = renderToStaticMarkup(<Icon />);
      expect(html, `${name}: expected <svg root, got ${html.slice(0, 60)}`).toMatch(/^<svg\b/);
      expect(html, `${name}: missing Solar Linear data-icon`).toMatch(
        /\bdata-icon="[a-z0-9-]+-linear"/,
      );
      expect(html, `${name}: missing viewBox="0 0 24 24"`).toContain('viewBox="0 0 24 24"');
    }
  });

  it('every entry in MENU_ICONS renders valid Solar Linear SVG', () => {
    const entries = Object.entries(MENU_ICONS);
    expect(entries.length).toBeGreaterThan(0);

    for (const [key, Icon] of entries) {
      const html = renderToStaticMarkup(<Icon />);
      expect(html, `MENU_ICONS["${key}"]: expected <svg root`).toMatch(/^<svg\b/);
      expect(html, `MENU_ICONS["${key}"]: missing Solar Linear data-icon`).toMatch(
        /\bdata-icon="[a-z0-9-]+-linear"/,
      );
      expect(html, `MENU_ICONS["${key}"]: missing viewBox="0 0 24 24"`).toContain(
        'viewBox="0 0 24 24"',
      );
    }
  });

  it('every runtime icon exported by @/components/icons/theme renders valid Solar Linear SVG', () => {
    const entries = Object.entries(ThemeIcons).filter(
      ([name]) => name !== 'default' && name !== 'module.exports' && name !== '__esModule',
    ) as Array<[string, ThemeIcons.LucideIcon]>;

    expect(entries.map(([name]) => name).sort()).toEqual(['Moon', 'Sun', 'SunMoon']);

    for (const [name, Icon] of entries) {
      const html = renderToStaticMarkup(<Icon />);
      expect(html, `theme.${name}: expected <svg root, got ${html.slice(0, 60)}`).toMatch(/^<svg\b/);
      expect(html, `theme.${name}: missing Solar Linear data-icon`).toMatch(
        /\bdata-icon="[a-z0-9-]+-linear"/,
      );
      expect(html, `theme.${name}: missing viewBox="0 0 24 24"`).toContain('viewBox="0 0 24 24"');
    }
  });

  it('components/icons/index.tsx and theme.tsx have CC BY 4.0 attribution, deep-only @icons-d2/react imports, and next.config.mjs optimizes @icons-d2/react', () => {
    const allowedDeepImport = /^@icons-d2\/react\/(create-icon|icons\/[a-z0-9-]+-linear)$/;
    for (const relPath of ['components/icons/index.tsx', 'components/icons/theme.tsx']) {
      const src = readFileSync(join(WEB_ROOT, relPath), 'utf8');
      expect(src, relPath).toContain('Solar Icons by 480 Design, adapted by icons-d2');
      expect(src, relPath).toContain('CC BY 4.0');

      const codeWithoutComments = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      const specifiers = [
        ...codeWithoutComments.matchAll(/(?:\bfrom|\bimport)\s+['"]([^'"]+)['"]/g),
      ].map(([, spec]) => spec);

      expect(specifiers.length, relPath).toBeGreaterThan(0);
      expect(specifiers, relPath).not.toContain('@icons-d2/react');
      expect(specifiers, relPath).not.toContain('react');

      const invalidSpecifiers = specifiers.filter((spec) => !allowedDeepImport.test(spec));
      expect(
        invalidSpecifiers,
        `Invalid import/export specifiers in ${relPath}:\n${invalidSpecifiers.join('\n')}`,
      ).toEqual([]);
    }

    const nextConfigSrc = readFileSync(join(WEB_ROOT, 'next.config.mjs'), 'utf8');
    const optimizeBlock = nextConfigSrc.match(/optimizePackageImports\s*:\s*\[([\s\S]*?)\]/);
    expect(optimizeBlock, 'next.config.mjs must define experimental.optimizePackageImports').not.toBeNull();
    expect(optimizeBlock![1]).toMatch(/['"]@icons-d2\/react['"]/);
  });

  it('zero lucide-react imports remain across UI, admin, and WhiteThemeSwitch non-test sources', () => {
    // Per owner decision A1, storefront account components WhiteAccountShowcase.tsx
    // (app/[locale]/(shop)/account/WhiteAccountShowcase.tsx) and WhiteTelegramLink.tsx
    // (components/account/WhiteTelegramLink.tsx) remain on lucide-react and are
    // intentionally outside this scan scope.
    const scanDirs = [
      join(WEB_ROOT, 'components/ui'),
      join(WEB_ROOT, 'components/admin'),
      join(WEB_ROOT, 'app/[locale]/(admin)'),
    ];
    const files = [
      ...scanDirs.flatMap((dir) => collectSourceFiles(dir)),
      join(WEB_ROOT, 'app/[locale]/WhiteThemeSwitch.tsx'),
    ];
    expect(files.length).toBeGreaterThan(0);

    const lucidePattern = /['"]lucide-react['"]/;
    const offenders: string[] = [];

    for (const filePath of files) {
      const src = readFileSync(filePath, 'utf8');
      if (lucidePattern.test(src)) {
        offenders.push(relative(WEB_ROOT, filePath));
      }
    }

    expect(
      offenders,
      `Found remaining lucide-react imports in migrated Phase 69 scope:\n${offenders.join('\n')}`,
    ).toEqual([]);
  });
});
