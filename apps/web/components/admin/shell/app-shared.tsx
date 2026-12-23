'use client';

import * as React from 'react';
import type {ReactNode} from 'react';
import {
  Activity,
  ArrowLeftRight,
  Calculator,
  ChartLine,
  ChartNoAxesColumn,
  ChartNoAxesCombined,
  ClipboardList,
  Funnel,
  Hash,
  LayoutDashboard,
  Megaphone,
  Package,
  ReceiptText,
  RotateCcw,
  Ruler,
  SettingsIcon,
  ShoppingBag,
  Store,
  Truck,
  WalletCards,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import {cn} from '@/lib/utils';
import {SidebarMenuButton, useSidebar} from '@/components/ui/sidebar';
import {
  DATA_ENTRY_IDS,
  MENU,
  MENU_FOOTER,
  PROFILE_SERVICE_SECTION_ID,
  STORE_SUMMARY_IDS,
  menuHref,
  menuTitle,
  type MenuApp,
  type MenuNode,
} from '@/lib/nav/menu';
import {orderPlatformSectionItems} from '@/lib/nav/sidebar-layout';
import {MENU_ICONS} from './menu-icons';

export type Platform = 'ozon' | 'wb' | 'site';

export type SidebarNavItem = {
  id: string;
  title: string;
  app: MenuApp;
  kind: 'link' | 'action';
  /** Full path (`/analytics/...` or `/${locale}/admin/...`). */
  path?: string;
  /** Resolved href (`/analytics/...` or `/${locale}/admin/...`), kept in sync with `path`. */
  href?: string;
  icon?: ReactNode;
  subItems?: SidebarNavItem[];
  match?: 'exact' | 'prefix';
};

export type SidebarNavGroup = {
  id: string;
  label: string;
  items: SidebarNavItem[];
  /** Semantic section icon; leaf destinations keep their own icons. */
  icon?: ReactNode;
  /** Collapsible section when true; non-folding uppercase heading when false/omitted. */
  fold?: boolean;
  /** Initial expanded state for collapsible sections; active route always opens. */
  defaultOpen?: boolean;
  /** Emphasized section («Весь магазин»). */
  emphasis?: boolean;
};

export function CustomMenuButton({
  className,
  tooltip,
  ...props
}: React.ComponentProps<typeof SidebarMenuButton>) {
  // No tooltips on mobile: hidden Radix tooltip layer previously intercepted
  // Escape before the mobile drawer sheet could close.
  const {isMobile} = useSidebar();
  const tooltipProps = tooltip
    ? typeof tooltip === 'string'
      ? {children: tooltip}
      : tooltip
    : undefined;

  return (
    <SidebarMenuButton
      tooltip={
        isMobile || !tooltipProps
          ? undefined
          : {
              ...tooltipProps,
              className: cn('analytics-sidebar-theme', tooltipProps.className),
            }
      }
      className={cn(
        'min-h-11 gap-2.5 rounded-xl px-[11px] text-sm font-normal text-sidebar-foreground/75 md:min-h-9',
        '[&>span]:whitespace-nowrap [&>span:last-child]:text-clip [&>svg]:size-[18px] [&>svg]:stroke-[1.7] [&>svg]:text-muted-foreground',
        'hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
        'data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground data-[active=true]:shadow-[inset_0_1px_0_hsl(var(--sh-foreground)/0.06)] data-[active=true]:[&>svg]:text-sidebar-accent-foreground',
        'transition-[background-color,color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100',
        className,
      )}
      {...props}
    />
  );
}

const STORE_SUMMARY_ID_SET = new Set<string>(STORE_SUMMARY_IDS);
const DATA_ENTRY_ID_SET = new Set<string>(DATA_ENTRY_IDS);

const SETTINGS_IDS = new Set([
  'service-digests',
  'service-taxes',
  'service-metrics',
  'service-sources',
  'service-access',
  'service-errors',
]);

const SIDEBAR_ICONS: Record<string, LucideIcon> = {
  'ozon-dashboard': LayoutDashboard,
  'wb-dashboard': LayoutDashboard,
  'site-dashboard': LayoutDashboard,
  'site-visits': ChartLine,
  'ozon-native-rnp': Activity,
  'ozon-rnp-ads': Megaphone,
  'wb-book-rnp': Activity,
  'ozon-book-rnp': Activity,
  'ozon-native-cashflow': ArrowLeftRight,
  'wb-finance-cashflow': ArrowLeftRight,
  'ozon-pnl': ChartNoAxesCombined,
  'wb-finance-summary': ChartNoAxesCombined,
  'ozon-native-unit': Calculator,
  'wb-finance-unit': Calculator,
  'wb-finance-realization': ReceiptText,
  'summary-figures': Hash,
  'summary-home': ChartNoAxesColumn,
  'ozon-products': Package,
  'wb-products': Package,
  'site-products': Package,
  'ozon-warehouses': Warehouse,
  'ozon-supplies': Truck,
  'ozon-sizes': Ruler,
  'wb-sizes': Ruler,
  'site-inventory': Warehouse,
  'site-storefront': Store,
  'ozon-funnel': Funnel,
  'wb-funnel': Funnel,
  'ozon-orders': ShoppingBag,
  'wb-supplies': Truck,
  'wb-finance-returns': RotateCcw,
  'data-entry-costs': WalletCards,
  'data-entry-operating-expenses': ReceiptText,
};

function toItem(node: MenuNode, locale: string): SidebarNavItem | null {
  const Icon = node.icon ? MENU_ICONS[node.icon] : undefined;
  const icon = Icon ? <Icon aria-hidden="true" /> : undefined;
  if (node.kind === 'action') {
    return {
      id: node.id,
      title: menuTitle(node.title, locale),
      app: node.app,
      kind: 'action',
      icon,
    };
  }
  const href = menuHref(node, locale);
  if (!href) return null;
  const subItems = (node.children ?? [])
    .map((child) => toItem(child, locale))
    .filter((item): item is SidebarNavItem => item !== null);
  return {
    id: node.id,
    title: menuTitle(node.title, locale),
    app: node.app,
    kind: 'link',
    path: href,
    href,
    icon,
    match: node.match,
    subItems: subItems.length ? subItems : undefined,
  };
}

/** Child items for a split-chevron parent link, suppressing any duplicate child matching the parent's own target. */
export function effectiveSplitSubItems(
  item: SidebarNavItem,
  subs: SidebarNavItem[] | undefined,
): SidebarNavItem[] {
  if (!subs?.length) return [];
  const parentTarget = item.href ?? item.path;
  if (!parentTarget) return subs;
  return subs.filter((sub) => (sub.href ?? sub.path) !== parentTarget);
}

/** Matches only site routes inside the site admin shell; analytics destinations never highlight here. */
export function navItemMatches(item: SidebarNavItem, pathname: string): boolean {
  if (item.app !== 'site' || item.kind !== 'link') return false;
  const target = item.href ?? item.path;
  if (!target) return false;
  const base = target.split('#')[0];
  if (item.match === 'exact') return pathname === base;
  return pathname === base || pathname.startsWith(`${base}/`);
}

/** Picks the longest matching link across sidebar groups; keeps the parent on equal-length match (e.g. `site-storefront` vs suppressed `site-homepage`). */
export function activeNavItemId(
  groups: SidebarNavGroup[],
  pathname: string,
): string | undefined {
  let selected: SidebarNavItem | undefined;
  let selectedLen = -1;
  for (const group of groups) {
    for (const item of group.items) {
      const candidates = [
        ...(item.kind === 'link' && (item.href || item.path) ? [item] : []),
        ...(item.subItems ?? []),
      ];
      for (const candidate of candidates) {
        const target = candidate.href ?? candidate.path;
        if (target && navItemMatches(candidate, pathname) && target.length > selectedLen) {
          selected = candidate;
          selectedLen = target.length;
        }
      }
    }
  }
  return selected?.id;
}

export function buildNavGroups(locale = 'ru'): SidebarNavGroup[] {
  return MENU.map((section) => ({
    id: section.id,
    label: menuTitle(section.title, locale),
    fold: section.fold,
    emphasis: section.emphasis,
    items: section.items
      .map((node) => toItem(node, locale))
      .filter((item): item is SidebarNavItem => item !== null)
      .flatMap((item) => {
        if (item.id === 'service-books') return [];
        if (item.id === 'wb-books' || item.id === 'ozon-books') {
          return (item.subItems ?? []).filter(
            (child) => child.id === 'wb-book-rnp' || child.id === 'ozon-book-rnp',
          );
        }
        return [item];
      }),
  }));
}

export const navGroups: SidebarNavGroup[] = buildNavGroups('ru');

export const settingsNavItems: SidebarNavItem[] =
  navGroups
    .find((group) => group.id === PROFILE_SERVICE_SECTION_ID)
    ?.items.filter((item) => SETTINGS_IDS.has(item.id)) ?? [];

export const settingsNavItem: SidebarNavItem = {
  id: 'analytics-settings',
  title: 'Настройки',
  app: 'analytics',
  kind: 'link',
  path: '/analytics/settings',
  href: '/analytics/settings',
  match: 'prefix',
  icon: <SettingsIcon aria-hidden="true" />,
};

/** «Служебное» items moved out of the sidebar body into the NavUser profile menu. */
export const profileServiceItems: SidebarNavItem[] = [
  ...(navGroups
    .find((group) => group.id === PROFILE_SERVICE_SECTION_ID)
    ?.items.filter((item) => !SETTINGS_IDS.has(item.id)) ?? []),
  settingsNavItem,
];

export function buildSidebarNavGroups(locale = 'ru'): SidebarNavGroup[] {
  const raw = buildNavGroups(locale);
  const leaves = raw.flatMap((group) =>
    group.items.flatMap((item) => (item.subItems?.length ? item.subItems : [item])),
  );
  const summarySection = MENU.find((section) => section.id === 'summary');
  const siteGroups = raw
    .filter((group) => group.id === 'site')
    .map((group) => ({...group, fold: true}));

  return [
    {
      id: 'summary',
      label: summarySection ? menuTitle(summarySection.title, locale) : 'Весь магазин',
      fold: false,
      emphasis: true,
      items: leaves.filter(
        (item) => STORE_SUMMARY_ID_SET.has(item.id) || DATA_ENTRY_ID_SET.has(item.id),
      ),
    },
    {
      id: 'ozon',
      label: 'Ozon',
      fold: true,
      defaultOpen: true,
      items: leaves.filter((item) => item.id.startsWith('ozon-')),
    },
    ...siteGroups,
    {
      id: 'wb',
      label: 'WB',
      fold: true,
      items: leaves.filter((item) => item.id.startsWith('wb-')),
    },
  ];
}

export const sidebarNavGroups: SidebarNavGroup[] = buildSidebarNavGroups('ru');

export function buildFooterNavLinks(locale = 'ru'): SidebarNavItem[] {
  return MENU_FOOTER.map((node) => toItem(node, locale)).filter(
    (item): item is SidebarNavItem => item !== null,
  );
}

export const footerNavLinks: SidebarNavItem[] = buildFooterNavLinks('ru');

export function sidebarWithSemanticIcons(groups: SidebarNavGroup[]): SidebarNavGroup[] {
  const adapt = (item: SidebarNavItem): SidebarNavItem => {
    const Icon = SIDEBAR_ICONS[item.id];
    return {
      ...item,
      icon: Icon ? <Icon aria-hidden="true" size={16} strokeWidth={1.75} /> : item.icon,
      subItems: item.subItems?.map(adapt),
    };
  };
  return groups.map((group) => ({...group, items: group.items.map(adapt)}));
}

export function storeSummaryNavigationGroups(locale = 'ru'): SidebarNavGroup[] {
  const visual = sidebarWithSemanticIcons(buildSidebarNavGroups(locale));
  const common = visual.find((group) => group.id === 'summary');
  if (!common) return [];
  const summarySection = MENU.find((section) => section.id === 'summary');
  return [
    {
      ...common,
      id: 'summary',
      label: summarySection ? menuTitle(summarySection.title, locale) : 'Весь магазин',
      fold: false,
      emphasis: true,
      items: common.items.filter((item) => STORE_SUMMARY_ID_SET.has(item.id)),
    },
  ].filter((group) => group.items.length > 0);
}

export function dataEntryNavigationGroups(locale = 'ru'): SidebarNavGroup[] {
  const visual = sidebarWithSemanticIcons(buildSidebarNavGroups(locale));
  const common = visual.find((group) => group.id === 'summary');
  if (!common) return [];
  const dataEntrySection = MENU.find((section) => section.id === 'data-entry');
  return [
    {
      id: 'shared-data-entry',
      label: dataEntrySection ? menuTitle(dataEntrySection.title, locale) : 'Ввод данных',
      fold: false,
      icon: <ClipboardList aria-hidden="true" size={16} strokeWidth={1.75} />,
      items: common.items.filter((item) => DATA_ENTRY_ID_SET.has(item.id)),
    },
  ].filter((group) => group.items.length > 0);
}

export function sharedNavigationGroups(locale = 'ru'): SidebarNavGroup[] {
  return [...storeSummaryNavigationGroups(locale), ...dataEntryNavigationGroups(locale)];
}

function sectionFor(item: SidebarNavItem): string {
  if (/dashboard|funnel|visits/.test(item.id)) return 'Аналитика';
  if (/rnp/.test(item.id)) return 'РНП';
  if (/products|sizes|orders|supplies|warehouses|inventory|storefront|edit/.test(item.id)) {
    return 'Товары и поставки';
  }
  return 'Финансы';
}

const SECTION_ICONS: Record<string, LucideIcon> = {
  'Аналитика': ChartNoAxesColumn,
  'Финансы': ChartNoAxesCombined,
  'Товары и поставки': Package,
  'РНП': Activity,
};

export function platformGroups(platform: Platform, locale = 'ru'): SidebarNavGroup[] {
  const visual = sidebarWithSemanticIcons(buildSidebarNavGroups(locale));
  const group = visual.find((item) => item.id === platform);
  if (!group) return [];
  return (['Аналитика', 'Финансы', 'Товары и поставки', 'РНП'] as const)
    .map((label) => {
      const Icon = SECTION_ICONS[label];
      return {
        id: `${platform}-${label}`,
        label,
        fold: false,
        icon: <Icon aria-hidden="true" size={16} strokeWidth={1.75} />,
        items: orderPlatformSectionItems(
          platform,
          label,
          group.items.filter((item) => sectionFor(item) === label),
        ),
      };
    })
    .filter((section) => section.items.length > 0);
}

export function platformHref(platform: Platform, locale = 'ru'): string {
  if (platform === 'ozon') return '/analytics/ozon';
  if (platform === 'wb') return '/analytics/wb';
  return `/${locale}/admin/products`;
}
