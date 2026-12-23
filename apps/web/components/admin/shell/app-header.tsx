'use client';

import {usePathname} from 'next/navigation';
import {Separator} from '@/components/ui/separator';
import {findActiveMenuId, menuTitle, siteLinks} from '@/lib/nav/menu';
import {AppBreadcrumbs} from './app-breadcrumbs';
import {CustomSidebarTrigger} from './custom-sidebar-trigger';
import {MenuIcon} from './menu-icons';
import {NavUser} from './nav-user';

export function AppHeader({locale}: {locale: string}) {
  const pathname = usePathname() || `/${locale}/admin`;
  const activeId = findActiveMenuId(pathname, locale);
  const match = activeId ? siteLinks().find((node) => node.id === activeId) : undefined;
  const active = match
    ? {title: menuTitle(match.title, locale), icon: <MenuIcon name={match.icon} />}
    : null;

  return (
    <header className="sticky top-0 z-50 flex h-auto min-h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center justify-between gap-2 border-b bg-background px-4 py-1.5 pt-[env(safe-area-inset-top)] sm:h-14 sm:py-0 md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <CustomSidebarTrigger />
        <Separator
          className="mr-2 hidden h-4 data-[orientation=vertical]:self-center sm:block"
          orientation="vertical"
        />
        <div className="min-w-0 truncate">
          <AppBreadcrumbs page={active} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <NavUser locale={locale} />
      </div>
    </header>
  );
}
