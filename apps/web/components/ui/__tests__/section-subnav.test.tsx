import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { actionLinkClass, clickableKpiCardClass } from '../action-link';
import { LiquidGlassNav } from '../liquid-glass-nav';
import { SectionSubnav, StorefrontSectionNav } from '../section-subnav';
import { SegmentedControl } from '../segmented-control';

const uiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function extractAnchors(html: string): string[] {
  return html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
}

function classTokens(tag: string): string[] {
  const match = tag.match(/\bclass="([^"]*)"/);
  return match ? match[1].split(/\s+/).filter(Boolean) : [];
}

describe('SectionSubnav', () => {
  it('marks only the active item with aria-current="page" and keeps Phase 67.1 pill geometry', () => {
    const html = renderToStaticMarkup(
      <SectionSubnav
        ariaLabel="Подразделы"
        activeKey="second"
        navId="demo-subnav"
        items={[
          { key: 'first', href: '/ru/admin/first', label: 'Первый' },
          { key: 'second', href: '/ru/admin/second', label: 'Второй' },
        ]}
      />,
    );

    expect(html).toMatch(/^<nav\b[^>]*aria-label="Подразделы"/);
    const navClasses = classTokens(html);
    expect(navClasses).toContain('mb-5');
    expect(navClasses).toContain('analytics-glass-track');
    expect(navClasses).toContain('rounded-full');
    expect(navClasses).toContain('p-1');
    expect(html).toContain('data-glass-rim="true"');
    expect(html).toContain('analytics-glass-rim');
    expect(html).toContain('z-20');

    const links = extractAnchors(html);
    expect(links).toHaveLength(2);

    expect(links[0]).not.toContain('aria-current=');
    expect(links[0]).toContain('data-glass-key="first"');
    expect(links[0]).toContain('href="/ru/admin/first"');
    expect(links[0]).toContain('>Первый</a>');
    const inactiveClasses = classTokens(links[0]);
    expect(inactiveClasses).toEqual(
      expect.arrayContaining([
        'h-11',
        'sm:h-9',
        'px-4',
        'text-xs',
        'leading-none',
        'font-medium',
        'rounded-full',
        'relative',
        'z-10',
        'text-muted-foreground',
      ]),
    );
    expect(inactiveClasses).not.toContain('analytics-glass-thumb');

    expect(links[1]).toContain('aria-current="page"');
    expect(links[1]).toContain('data-glass-key="second"');
    expect(links[1]).toContain('href="/ru/admin/second"');
    expect(links[1]).toContain('>Второй</a>');
    const activeClasses = classTokens(links[1]);
    expect(activeClasses).toEqual(
      expect.arrayContaining([
        'h-11',
        'sm:h-9',
        'px-4',
        'text-xs',
        'leading-none',
        'font-medium',
        'rounded-full',
        'relative',
        'z-10',
        'analytics-glass-thumb',
        'text-foreground',
      ]),
    );
  });

  it('returns empty markup when items is empty', () => {
    const html = renderToStaticMarkup(
      <SectionSubnav ariaLabel="Пусто" activeKey="none" items={[]} />,
    );
    expect(html).toBe('');
  });

  it('allows overriding default mb-5 via className', () => {
    const html = renderToStaticMarkup(
      <SectionSubnav
        ariaLabel="Подразделы"
        activeKey="a"
        className="mb-3"
        items={[{ key: 'a', href: '/ru/admin/a', label: 'Вкладка A' }]}
      />,
    );
    const navClasses = classTokens(html);
    expect(navClasses).toContain('mb-3');
    expect(navClasses).not.toContain('mb-5');
  });

  it('applies hidden lg:inline-flex for desktopOnly and removes conflicting inline-flex', () => {
    const html = renderToStaticMarkup(
      <SectionSubnav
        ariaLabel="Разделы"
        activeKey="all"
        items={[
          { key: 'all', href: '/ru/admin/all', label: 'Все' },
          { key: 'matrix', href: '/ru/admin/matrix', label: 'Матрица', desktopOnly: true },
        ]}
      />,
    );

    const links = extractAnchors(html);
    expect(links).toHaveLength(2);

    const normalClasses = classTokens(links[0]);
    expect(normalClasses).toContain('inline-flex');
    expect(normalClasses).not.toContain('hidden');

    const desktopClasses = classTokens(links[1]);
    expect(desktopClasses).toContain('hidden');
    expect(desktopClasses).toContain('lg:inline-flex');
    expect(desktopClasses).not.toContain('inline-flex');
  });

  it('renders backLink with actionLinkClass({ size: "sm" }) inside outer wrapper without duplicating className on nav', () => {
    const html = renderToStaticMarkup(
      <SectionSubnav
        ariaLabel="Разделы"
        activeKey="a"
        className="mt-2"
        backLink={{ href: '/ru/admin/products', label: '← К товарам' }}
        items={[{ key: 'a', href: '/ru/admin/a', label: 'Вкладка A' }]}
      />,
    );

    expect(html).toMatch(/^<div\b[^>]*justify-between/);
    const wrapperClasses = classTokens(html);
    expect(wrapperClasses).toContain('mb-5');
    expect(wrapperClasses).toContain('mt-2');

    const navMatch = html.match(/<nav\b[^>]*>/);
    expect(navMatch).not.toBeNull();
    const navClasses = classTokens(navMatch![0]);
    expect(navClasses).not.toContain('mt-2');
    expect(navClasses).not.toContain('mb-5');

    const links = extractAnchors(html);
    expect(links).toHaveLength(2);
    expect(links[1]).toContain('href="/ru/admin/products"');
    expect(links[1]).toContain('>← К товарам</a>');

    const expectedBackClasses = actionLinkClass({ size: 'sm' }).split(/\s+/).filter(Boolean);
    const actualBackClasses = classTokens(links[1]);
    expect(actualBackClasses).toEqual(expect.arrayContaining(expectedBackClasses));
  });

  it('renders right slot alongside nav inside wrapper', () => {
    const html = renderToStaticMarkup(
      <SectionSubnav
        ariaLabel="Разделы"
        activeKey="a"
        items={[{ key: 'a', href: '/ru/admin/a', label: 'Вкладка A' }]}
        right={<span data-testid="right-slot">Действие</span>}
      />,
    );

    expect(html).toMatch(/^<div\b[^>]*justify-between/);
    expect(html).toContain('<span data-testid="right-slot">Действие</span>');
    expect(html).toContain('<nav');
  });
});

describe('StorefrontSectionNav', () => {
  it('renders all 4 storefront tabs with localized links and marks only current tab', () => {
    render(<StorefrontSectionNav locale="ru" current="care" />);

    const nav = screen.getByRole('navigation', { name: 'Разделы витрины' });
    expect(nav).toHaveAttribute('data-glass-hydrated', 'true');
    expect(nav.querySelector('[data-glass-rim="true"]')).toBeInTheDocument();
    expect(nav.querySelector('[data-lens-ready="true"]')).toBeInTheDocument();

    const expected = [
      { label: 'Главная', href: '/ru/admin/homepage', current: false },
      { label: 'Уход', href: '/ru/admin/care', current: true },
      { label: 'Тексты', href: '/ru/admin/texts', current: false },
      { label: 'Соцсети', href: '/ru/admin/socials', current: false },
    ] as const;

    for (const tab of expected) {
      const link = screen.getByRole('link', { name: tab.label });
      expect(link).toHaveAttribute('href', tab.href);
      if (tab.current) {
        expect(link).toHaveAttribute('aria-current', 'page');
      } else {
        expect(link).not.toHaveAttribute('aria-current');
      }
    }
  });

  it('uses provided locale across all 4 storefront routes', () => {
    render(<StorefrontSectionNav locale="en" current="socials" />);

    expect(screen.getByRole('link', { name: 'Главная' })).toHaveAttribute('href', '/en/admin/homepage');
    expect(screen.getByRole('link', { name: 'Уход' })).toHaveAttribute('href', '/en/admin/care');
    expect(screen.getByRole('link', { name: 'Тексты' })).toHaveAttribute('href', '/en/admin/texts');
    const active = screen.getByRole('link', { name: 'Соцсети' });
    expect(active).toHaveAttribute('href', '/en/admin/socials');
    expect(active).toHaveAttribute('aria-current', 'page');
  });
});

describe('LiquidGlassNav & SegmentedControl', () => {
  it('LiquidGlassNav supports thumbClassName, inert, and enabled toggle', () => {
    const { rerender } = render(
      <LiquidGlassNav
        navId="platform-switcher"
        ariaLabel="Выбор площадки"
        activeKey="site"
        keys={['ozon', 'wb', 'site']}
        thumbClassName="custom-thumb"
        enabled
      >
        <button type="button" data-glass-key="ozon">Ozon</button>
        <button type="button" data-glass-key="wb">WB</button>
        <button type="button" data-glass-key="site" aria-current="page">Сайт</button>
      </LiquidGlassNav>,
    );

    const nav = screen.getByRole('navigation', { name: 'Выбор площадки' });
    const thumb = nav.querySelector('.analytics-glass-thumb');
    expect(thumb).toHaveClass('custom-thumb', 'z-20');
    expect(thumb).toHaveAttribute('data-lens-ready', 'true');
    expect(thumb).not.toHaveClass('invisible');

    rerender(
      <LiquidGlassNav
        navId="platform-switcher"
        ariaLabel="Выбор площадки"
        activeKey="site"
        keys={['ozon', 'wb', 'site']}
        enabled={false}
        inert
      >
        <button type="button" data-glass-key="ozon">Ozon</button>
        <button type="button" data-glass-key="wb">WB</button>
        <button type="button" data-glass-key="site" aria-current="page">Сайт</button>
      </LiquidGlassNav>,
    );

    expect(nav).not.toHaveAttribute('data-glass-hydrated');
    expect(thumb).toHaveClass('invisible');
    expect(thumb).not.toHaveAttribute('data-lens-ready');
  });

  it('SegmentedControl keeps font-medium across all options, supports sm/xs sizes and selection', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        navId="period-switch"
        ariaLabel="Период"
        value="week"
        onChange={onChange}
        options={[
          { value: 'day', label: 'День' },
          { value: 'week', label: 'Неделя' },
          { value: 'month', label: 'Месяц', disabled: true },
        ]}
      />,
    );

    const group = screen.getByRole('radiogroup', { name: 'Период' });
    expect(group).toHaveClass('analytics-glass-track', 'rounded-full', 'p-1');
    expect(group.querySelector('[data-glass-rim="true"]')).toBeInTheDocument();
    expect(group.querySelector('[data-lens-ready="true"]')).toBeInTheDocument();

    const dayBtn = screen.getByRole('radio', { name: 'День' });
    const weekBtn = screen.getByRole('radio', { name: 'Неделя' });
    const monthBtn = screen.getByRole('radio', { name: 'Месяц' });

    expect(dayBtn).toHaveClass('font-medium', 'min-h-11', 'sm:h-[30px]');
    expect(weekBtn).toHaveClass('font-medium', 'min-h-11', 'sm:h-[30px]');
    expect(monthBtn).toBeDisabled();

    fireEvent.click(dayBtn);
    expect(onChange).toHaveBeenCalledWith('day');

    const xsHtml = renderToStaticMarkup(
      <SegmentedControl
        ariaLabel="Вид"
        size="xs"
        value="a"
        onChange={() => {}}
        options={[
          { value: 'a', label: 'Таблица' },
          { value: 'b', label: 'График' },
        ]}
      />,
    );
    expect(xsHtml).toContain('min-h-10 sm:min-h-6 px-3 py-0.5 text-[11px]');
  });
});

describe('actionLinkClass & clickableKpiCardClass', () => {
  it('uses Variant B depth surface classes for default tone and semantic destructive tokens with shadow-none for attention tone', () => {
    const defaultSm = actionLinkClass();
    expect(defaultSm).toContain('analytics-control');
    expect(defaultSm).toContain('analytics-depth-btn');
    expect(defaultSm).toContain('analytics-depth-btn-surface');
    expect(defaultSm).not.toContain('analytics-depth-btn-grouped');
    expect(defaultSm).not.toContain('shadow-none');
    expect(defaultSm).not.toContain('bg-secondary/75');
    expect(defaultSm).not.toContain('hover:bg-ui-accent');
    expect(defaultSm).toContain('min-h-9');
    expect(defaultSm).toContain('hover:text-ui-accent-foreground');
    expect(defaultSm).not.toContain('group-hover:');

    const groupedXs = actionLinkClass({ size: 'xs', withinGroup: true });
    expect(groupedXs).toContain('min-h-8');
    expect(groupedXs).toContain('analytics-depth-btn');
    expect(groupedXs).toContain('analytics-depth-btn-surface');
    expect(groupedXs).toContain('analytics-depth-btn-grouped');
    expect(groupedXs).not.toContain('shadow-none');
    expect(groupedXs).not.toContain('bg-secondary/75');
    expect(groupedXs).not.toContain('group-hover:bg-ui-accent');
    expect(groupedXs).toContain('group-hover:text-ui-accent-foreground');

    const attention = actionLinkClass({ tone: 'amber', size: 'xs' });
    expect(attention).toContain('border-destructive/45');
    expect(attention).toContain('bg-destructive/10');
    expect(attention).toContain('text-foreground');
    expect(attention).toContain('shadow-none');
    expect(attention).not.toContain('analytics-depth-btn');
    expect(attention).not.toMatch(/amber-\d+/);

    const attentionGrouped = actionLinkClass({ tone: 'warning', withinGroup: true });
    expect(attentionGrouped).toContain('shadow-none');
    expect(attentionGrouped).toContain('group-hover:border-destructive/70');
    expect(attentionGrouped).toContain('group-hover:bg-destructive/15');
    expect(attentionGrouped).not.toContain('analytics-depth-btn');
    expect(attentionGrouped).not.toMatch(/amber-\d+/);
  });

  it('clickableKpiCardClass includes required interaction tokens and optional extra class', () => {
    const base = clickableKpiCardClass();
    expect(base.split(/\s+/)).toEqual(
      expect.arrayContaining([
        'group',
        'flex',
        'min-w-0',
        'rounded-xl',
        'focus-visible:outline-none',
        'focus-visible:ring-2',
        'focus-visible:ring-ring',
        '[&>*]:w-full',
        '[&>*]:transition-colors',
        'hover:[&>*]:border-foreground/30',
      ]),
    );

    expect(clickableKpiCardClass('custom-kpi-class').split(/\s+/)).toContain('custom-kpi-class');
  });
});

describe('Wave 2 primitives source hygiene', () => {
  const OWNED_FILES = [
    'liquid-glass-nav.tsx',
    'segmented-control.tsx',
    'section-subnav.tsx',
    'action-link.ts',
    'popover.tsx',
    'report-help.tsx',
  ] as const;

  const BARE_ACCENT =
    /(?<![-\w])(?:[a-z[\]&>_:=.-]*:)?(?:bg|text|border|ring|from|to|via|fill|stroke|outline|divide)-accent\b/;
  const RAW_TAILWIND_PALETTE =
    /\b(?:bg|text|border|from|to|via|ring|fill|stroke|outline|divide)-(?:white|black|(?:red|green|blue|gray|zinc|neutral|slate|stone|amber|yellow|emerald|rose|orange|lime|teal|cyan|sky|indigo|violet|purple|fuchsia|pink)-\d{2,3})\b/;

  it.each(OWNED_FILES)('%s has no dark:, no bare accent, no raw Tailwind palette, and no bare English a11y labels', (file) => {
    const source = readFileSync(resolve(uiDir, file), 'utf8');
    expect(source).not.toMatch(/\bdark:/);
    expect(source).not.toMatch(BARE_ACCENT);
    expect(source).not.toMatch(RAW_TAILWIND_PALETTE);
    expect(source).not.toMatch(/aria-label="[A-Za-z][^"]*"/);
    expect(source).not.toMatch(/className="sr-only">[A-Za-z][^<]*</);
  });

  it('keeps section-subnav.tsx RSC-safe without "use client"', () => {
    const source = readFileSync(resolve(uiDir, 'section-subnav.tsx'), 'utf8');
    expect(source).not.toMatch(/['"]use client['"]/);
  });
});
