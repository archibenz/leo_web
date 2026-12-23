'use client';

import * as React from 'react';
import {usePathname} from 'next/navigation';
import Link from '@/components/loading/LoadingLink';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {LiquidGlassNav} from '@/components/ui/liquid-glass-nav';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from '@/components/ui/sidebar';
import {cn} from '@/lib/utils';
import {
  CustomMenuButton,
  activeNavItemId,
  dataEntryNavigationGroups,
  platformGroups,
  platformHref,
  sharedNavigationGroups,
  sidebarWithSemanticIcons,
  storeSummaryNavigationGroups,
  type Platform,
} from './app-shared';
import {NavFooter, NavGroup} from './nav-group';
import Wordmark from './Wordmark';

export {
  dataEntryNavigationGroups,
  platformGroups,
  platformHref,
  sharedNavigationGroups,
  sidebarWithSemanticIcons,
  storeSummaryNavigationGroups,
  type Platform,
};

const PLATFORMS: ReadonlyArray<{key: Platform; label: string}> = [
  {key: 'ozon', label: 'Ozon'},
  {key: 'wb', label: 'WB'},
  {key: 'site', label: 'Сайт'},
];

const PLATFORM_KEYS: ReadonlyArray<Platform> = PLATFORMS.map((item) => item.key);

export function AppSidebar({locale}: {locale: string}) {
  const pathname = usePathname() || `/${locale}/admin`;
  const {state, isMobile, setOpenMobile} = useSidebar();
  const isCollapsedDesktop = state === 'collapsed' && !isMobile;

  // Inside /<locale>/admin, the active platform is always 'site'.
  // Clicking Ozon or WB navigates directly to /analytics/ozon or /analytics/wb.
  const selected: Platform = 'site';
  const selectedPlatformLabel = 'Сайт';

  const summaryGroups = React.useMemo(() => storeSummaryNavigationGroups(locale), [locale]);
  const siteGroups = React.useMemo(() => platformGroups(selected, locale), [locale, selected]);
  const dataEntryGroups = React.useMemo(() => dataEntryNavigationGroups(locale), [locale]);

  const activeItemId = activeNavItemId(
    [...summaryGroups, ...siteGroups, ...dataEntryGroups],
    pathname,
  );

  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar
      className={cn(
        '[&>[data-sidebar=sidebar]]:overflow-hidden [&>[data-sidebar=sidebar]]:rounded-xl [&>[data-sidebar=sidebar]]:bg-sidebar',
        '[&>[data-sidebar=sidebar]]:border [&>[data-sidebar=sidebar]]:border-sidebar-border/60',
      )}
      collapsible="icon"
      innerClassName="analytics-sidebar-theme text-sidebar-foreground"
      variant="inset"
    >
      <SidebarHeader className="gap-2.5 px-2 pb-2 pt-3.5">
        <CustomMenuButton
          asChild
          className="group/brand h-11 rounded-xl px-1.5 text-sidebar-foreground hover:bg-sidebar-accent/55"
        >
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- отдельное приложение аналитики */}
          <a
            aria-label="REINASLEO Аналитика"
            className="flex items-center gap-2.5"
            href="/analytics"
            onClick={closeMobile}
          >
            <span
              role="img"
              aria-label="REINASLEO"
              className="size-7 shrink-0 bg-current transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:group-hover/brand:scale-[1.05] motion-reduce:transition-none"
              style={{
                WebkitMask: 'url(/logos/icon-black.svg) center / contain no-repeat',
                mask: 'url(/logos/icon-black.svg) center / contain no-repeat',
              }}
            />
            <Wordmark className="sidebar-label-fade h-[22px] w-auto shrink-0 group-data-[collapsible=icon]:opacity-0" />
          </a>
        </CustomMenuButton>
      </SidebarHeader>

      <SidebarContent className="gap-0 pb-3">
        {summaryGroups.map((group) => (
          <NavGroup
            key={group.id}
            {...group}
            activeItemId={activeItemId}
            pathname={pathname}
          />
        ))}

        <div className="relative mx-2 my-1.5 h-11 shrink-0 md:h-9">
          <LiquidGlassNav
            navId="platform-switcher"
            ariaLabel="Выбор площадки"
            activeKey={selected}
            keys={PLATFORM_KEYS}
            enabled={!isCollapsedDesktop}
            inert={isCollapsedDesktop}
            className="sidebar-label-fade absolute inset-0 grid grid-cols-3 rounded-full p-1 group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0"
          >
            {PLATFORMS.map(({key, label}) => {
              const href = platformHref(key, locale);
              const isCurrent = selected === key;
              const classes = cn(
                'relative z-10 flex h-full min-h-0 min-w-0 items-center justify-center rounded-full px-1 text-xs font-medium leading-none transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring motion-reduce:transition-none',
                isCurrent
                  ? 'text-sidebar-foreground'
                  : 'text-muted-foreground hover:text-sidebar-foreground',
              );
              if (key === 'site') {
                return (
                  <Link
                    key={key}
                    href={href}
                    data-glass-key={key}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={classes}
                    onClick={closeMobile}
                  >
                    {label}
                  </Link>
                );
              }
              return (
                <a
                  key={key}
                  href={href}
                  data-glass-key={key}
                  className={classes}
                  onClick={closeMobile}
                >
                  {label}
                </a>
              );
            })}
          </LiquidGlassNav>

          <div
            inert={!isCollapsedDesktop}
            className="sidebar-divider-fade pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-data-[collapsible=icon]:pointer-events-auto group-data-[collapsible=icon]:opacity-100"
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <CustomMenuButton
                  aria-label={`Площадка: ${selectedPlatformLabel}`}
                  className="h-9 w-full justify-center rounded-xl border border-sidebar-border/75 bg-sidebar-accent/50 px-0 text-sidebar-foreground shadow-sm transition-[background-color,border-color,transform] duration-200 hover:bg-sidebar-accent active:scale-95 motion-reduce:transition-none"
                  tooltip={`Площадка: ${selectedPlatformLabel}`}
                >
                  <span className="text-[11px] font-semibold leading-none tracking-tight">
                    {selectedPlatformLabel}
                  </span>
                </CustomMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="analytics-sidebar-theme w-44 rounded-xl p-1.5"
                side="right"
                sideOffset={12}
              >
                <DropdownMenuLabel className="px-2.5 text-xs text-muted-foreground">
                  Площадка
                </DropdownMenuLabel>
                {PLATFORMS.map(({key, label}) => {
                  const href = platformHref(key, locale);
                  const isCurrent = selected === key;
                  const itemClass =
                    'min-h-8 rounded-lg px-2.5 font-medium text-sidebar-foreground/75 data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground';
                  return (
                    <DropdownMenuItem
                      asChild
                      className={itemClass}
                      data-active={isCurrent}
                      key={key}
                    >
                      {key === 'site' ? (
                        <Link
                          href={href}
                          aria-current={isCurrent ? 'page' : undefined}
                          onClick={closeMobile}
                        >
                          <span>{label}</span>
                        </Link>
                      ) : (
                        <a href={href} onClick={closeMobile}>
                          <span>{label}</span>
                        </a>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div key={selected} className="sidebar-platform-enter shrink-0">
          {siteGroups.map((group) => (
            <NavGroup
              key={group.id}
              {...group}
              activeItemId={activeItemId}
              pathname={pathname}
            />
          ))}
        </div>

        <div className="mt-auto shrink-0 border-t border-sidebar-border/40 pt-1">
          {dataEntryGroups.map((group) => (
            <NavGroup
              key={group.id}
              {...group}
              activeItemId={activeItemId}
              pathname={pathname}
            />
          ))}
        </div>
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/60 px-2 py-2.5">
        <NavFooter locale={locale} />
      </SidebarFooter>
    </Sidebar>
  );
}
