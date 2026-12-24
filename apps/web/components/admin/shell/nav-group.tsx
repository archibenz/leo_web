'use client';

import * as React from 'react';
import {usePathname} from 'next/navigation';
import {ChevronRightIcon} from '@/components/icons';
import Link from '@/components/loading/LoadingLink';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar';
import {cn} from '@/lib/utils';
import {
  CustomMenuButton,
  buildFooterNavLinks,
  effectiveSplitSubItems,
  navItemMatches,
  type SidebarNavGroup,
  type SidebarNavItem,
} from './app-shared';
import {EditModeMenuItem} from './nav-edit-mode';

/** Keeps manual section/branch state across navigations while opening automatically for an active route. */
function useFollowOpen(
  activeNow: boolean,
  pathname: string,
  initiallyOpen = false,
): [boolean, (open: boolean) => void] {
  const [open, setOpen] = React.useState(initiallyOpen || activeNow);
  React.useEffect(() => {
    if (activeNow) setOpen(true);
  }, [activeNow, pathname]);
  return [open, setOpen];
}

export type NavGroupProps = SidebarNavGroup & {
  activeItemId?: string;
  pathname?: string;
};

export function NavGroup({
  id,
  label,
  items,
  icon,
  fold,
  emphasis,
  defaultOpen,
  activeItemId,
  pathname: pathnameProp,
}: NavGroupProps) {
  const routePathname = usePathname() || '';
  const pathname = pathnameProp ?? routePathname;
  const {state, isMobile} = useSidebar();

  const matches = (item: SidebarNavItem) => navItemMatches(item, pathname);

  const sectionActive = items.some(
    (item) =>
      item.id === activeItemId ||
      matches(item) ||
      (item.subItems?.some((sub) => sub.id === activeItemId || matches(sub)) ?? false),
  );
  const [open, setOpen] = useFollowOpen(sectionActive, pathname, defaultOpen ?? false);

  if (items.length === 0) {
    return null;
  }

  // Collapsed desktop icon rail for folding sections opens a flyout menu so
  // folded sections stay reachable. Mobile drawer always renders the full tree.
  if (fold && state === 'collapsed' && !isMobile) {
    const linkItems = items.filter((item) => item.kind !== 'action');
    if (linkItems.length === 0) return null;
    return (
      <SidebarGroup className="px-2 py-1.5" data-section={id} data-emphasis={emphasis ? '' : undefined}>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <CustomMenuButton
                  aria-label={`${label}: открыть раздел`}
                  className={cn(
                    !icon && label.length <= 4 && 'justify-center !px-0',
                    sectionActive && 'text-sidebar-foreground',
                  )}
                  tooltip={label}
                >
                  {icon ??
                    (label.length <= 4 ? (
                      <span className="text-[10px] font-semibold">{label}</span>
                    ) : (
                      linkItems[0]?.icon
                    ))}
                </CustomMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="analytics-sidebar-theme w-60 rounded-xl p-1.5"
                side="right"
                sideOffset={12}
              >
                <DropdownMenuLabel className="px-2.5 text-xs text-muted-foreground">
                  {label}
                </DropdownMenuLabel>
                {linkItems.map((item) => {
                  const effectiveSubs = effectiveSplitSubItems(item, item.subItems);
                  const suppressedSubs = (item.subItems ?? []).filter(
                    (sub) => !effectiveSubs.some((eff) => eff.id === sub.id),
                  );
                  const hasOwnLink = Boolean(item.href || item.path);
                  const isSubActive = (sub: SidebarNavItem) =>
                    activeItemId !== undefined ? sub.id === activeItemId : matches(sub);
                  const itemSelfActive =
                    (activeItemId !== undefined ? item.id === activeItemId : matches(item)) ||
                    suppressedSubs.some(isSubActive);

                  if (effectiveSubs.length > 0) {
                    return (
                      <DropdownMenuGroup key={item.id}>
                        {hasOwnLink ? (
                          <DropdownMenuItem
                            asChild
                            className="min-h-8 rounded-lg px-2.5 text-sidebar-foreground/75 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:text-muted-foreground"
                            data-active={itemSelfActive}
                          >
                            <NavLinkTo
                              aria-current={itemSelfActive ? 'page' : undefined}
                              item={item}
                            >
                              {item.icon}
                              <span>{item.title}</span>
                            </NavLinkTo>
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuLabel className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted-foreground">
                            {item.title}
                          </DropdownMenuLabel>
                        )}
                        {effectiveSubs.map((leaf) => {
                          const leafActive = isSubActive(leaf);
                          return (
                            <DropdownMenuItem
                              asChild
                              className={cn(
                                'min-h-8 rounded-lg px-2.5 text-sidebar-foreground/75 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:text-muted-foreground',
                                hasOwnLink && 'pl-4',
                              )}
                              data-active={leafActive}
                              key={leaf.id}
                            >
                              <NavLinkTo
                                aria-current={leafActive ? 'page' : undefined}
                                item={leaf}
                              >
                                {leaf.icon}
                                <span>{leaf.title}</span>
                              </NavLinkTo>
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuGroup>
                    );
                  }

                  return (
                    <DropdownMenuGroup key={item.id}>
                      <DropdownMenuItem
                        asChild
                        className="min-h-8 rounded-lg px-2.5 text-sidebar-foreground/75 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:text-muted-foreground"
                        data-active={itemSelfActive}
                      >
                        <NavLinkTo
                          aria-current={itemSelfActive ? 'page' : undefined}
                          item={item}
                        >
                          {item.icon}
                          <span>{item.title}</span>
                        </NavLinkTo>
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    );
  }

  const menu = (
    <SidebarMenu className={fold ? 'gap-1 py-0.5' : 'gap-1'}>
      {items.map((item) => (
        <NavItem
          activeItemId={activeItemId}
          item={item}
          key={item.id}
          matches={matches}
          pathname={pathname}
        />
      ))}
    </SidebarMenu>
  );

  if (!fold) {
    return (
      <SidebarGroup
        className="px-2 py-2"
        data-section={id}
        data-emphasis={emphasis ? '' : undefined}
      >
        {label && (
          <SidebarGroupLabel className="relative h-7 px-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80">
            <span className="sidebar-label-fade truncate group-data-[collapsible=icon]:opacity-0">
              {label}
            </span>
            <span
              aria-hidden="true"
              className="sidebar-divider-fade pointer-events-none absolute inset-x-2.5 top-1/2 h-px -translate-y-1/2 bg-sidebar-border/70 opacity-0 group-data-[collapsible=icon]:opacity-100"
            />
          </SidebarGroupLabel>
        )}
        {menu}
      </SidebarGroup>
    );
  }

  return (
    <Collapsible className="group/section" onOpenChange={setOpen} open={open}>
      <SidebarGroup
        className="px-2 py-1.5"
        data-section={id}
        data-emphasis={emphasis ? '' : undefined}
      >
        <SidebarGroupLabel
          asChild
          className="h-11 px-2 text-xs font-semibold tracking-wide text-muted-foreground transition-colors hover:text-sidebar-foreground md:h-7"
        >
          <CollapsibleTrigger className="flex w-full items-center gap-2">
            <span
              aria-hidden="true"
              className="text-sidebar-foreground/70 [&>svg]:size-4"
            >
              {icon ?? items[0]?.icon}
            </span>
            {label}
            <ChevronRightIcon className="ml-auto !size-3.5 transition-transform duration-200 group-data-[state=open]/section:rotate-90" />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent className="analytics-nav-reveal -mx-1 px-1" inert={!open}>
          {menu}
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

function NavItem({
  item,
  matches,
  pathname,
  activeItemId,
}: {
  item: SidebarNavItem;
  matches: (item: SidebarNavItem) => boolean;
  pathname: string;
  activeItemId?: string;
}) {
  if (item.kind === 'action') {
    return item.id === 'site-edit' ? <EditModeMenuItem /> : null;
  }

  return (
    <NavLinkItem
      activeItemId={activeItemId}
      item={item}
      matches={matches}
      pathname={pathname}
    />
  );
}

function NavLinkItem({
  item,
  matches,
  pathname,
  activeItemId,
}: {
  item: SidebarNavItem;
  matches: (item: SidebarNavItem) => boolean;
  pathname: string;
  activeItemId?: string;
}) {
  const subs = item.subItems;
  const effectiveSubs = effectiveSplitSubItems(item, subs);
  const suppressedSubs = (subs ?? []).filter(
    (sub) => !effectiveSubs.some((eff) => eff.id === sub.id),
  );
  const hasOwnLink = Boolean(item.href || item.path);
  const isSplitExpandable = hasOwnLink && effectiveSubs.length > 0;
  const isSubActive = (sub: SidebarNavItem) =>
    activeItemId !== undefined ? sub.id === activeItemId : matches(sub);
  const subActive = effectiveSubs.some(isSubActive);
  const suppressedSelfActive = suppressedSubs.some(isSubActive);
  const itemSelfActive =
    (activeItemId !== undefined ? item.id === activeItemId : matches(item)) ||
    suppressedSelfActive;
  const currentSection = itemSelfActive || subActive;
  const [open, setOpen] = useFollowOpen(
    isSplitExpandable ? subActive : currentSection,
    pathname,
  );

  return (
    <Collapsible asChild className="group/collapsible" onOpenChange={setOpen} open={open}>
      <SidebarMenuItem>
        {isSplitExpandable ? (
          <>
            <div className="relative flex items-center">
              <CustomMenuButton
                asChild
                className={cn(
                  'pr-9',
                  subActive &&
                    !itemSelfActive &&
                    'text-sidebar-foreground [&>svg]:text-sidebar-foreground/80',
                )}
                isActive={itemSelfActive}
                tooltip={item.title}
              >
                <NavLinkTo
                  aria-current={itemSelfActive ? 'page' : undefined}
                  item={item}
                >
                  {item.icon}
                  <span className="sidebar-label-fade group-data-[collapsible=icon]:opacity-0">
                    {item.title}
                  </span>
                </NavLinkTo>
              </CustomMenuButton>
              <CollapsibleTrigger asChild>
                <button
                  aria-expanded={open}
                  aria-label={
                    open
                      ? `Свернуть вложенные вкладки «${item.title}»`
                      : `Раскрыть вложенные вкладки «${item.title}»`
                  }
                  className={cn(
                    'analytics-sidebar-expand sidebar-label-fade absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0',
                    !itemSelfActive && 'hover:bg-sidebar-accent',
                    (itemSelfActive || subActive) && 'text-sidebar-foreground/80',
                  )}
                  data-parent-active={itemSelfActive ? 'true' : 'false'}
                  data-sidebar-expand={item.id}
                  type="button"
                >
                  <ChevronRightIcon className="size-3.5 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 motion-reduce:transition-none" />
                </button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent className="analytics-nav-reveal -mx-1 px-1" inert={!open}>
              <SidebarMenuSub className="mx-0 -mr-1 ml-2.5 translate-x-0 gap-0.5 border-l-0 px-1 pb-1 pt-0.5">
                {effectiveSubs.map((subItem) => {
                  const active = isSubActive(subItem);
                  return (
                    <SidebarMenuSubItem key={subItem.id}>
                      <SidebarMenuSubButton
                        asChild
                        className="analytics-sidebar-nav-item translate-x-0 rounded-xl px-2.5 text-sidebar-foreground/70 transition-[background-color,color,box-shadow] duration-200 hover:bg-sidebar-accent/70 data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground motion-reduce:transition-none md:h-8 [&>span:last-child]:text-clip"
                        isActive={active}
                      >
                        <NavLinkTo
                          aria-current={active ? 'page' : undefined}
                          item={subItem}
                        >
                          <span>{subItem.title}</span>
                        </NavLinkTo>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  );
                })}
              </SidebarMenuSub>
            </CollapsibleContent>
          </>
        ) : effectiveSubs.length > 0 ? (
          <>
            <CollapsibleTrigger asChild>
              <CustomMenuButton
                className={
                  currentSection
                    ? 'text-sidebar-foreground [&>svg]:text-sidebar-foreground/80'
                    : undefined
                }
                tooltip={item.title}
              >
                {item.icon}
                <span className="sidebar-label-fade group-data-[collapsible=icon]:opacity-0">
                  {item.title}
                </span>
                <ChevronRightIcon className="sidebar-label-fade ml-auto !size-3.5 transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 group-data-[collapsible=icon]:opacity-0" />
              </CustomMenuButton>
            </CollapsibleTrigger>
            <CollapsibleContent className="analytics-nav-reveal -mx-1 px-1" inert={!open}>
              <SidebarMenuSub className="mx-0 -mr-1 ml-2.5 translate-x-0 gap-0.5 border-l-0 px-1 pb-1 pt-0.5">
                {effectiveSubs.map((subItem) => {
                  const active = isSubActive(subItem);
                  return (
                    <SidebarMenuSubItem key={subItem.id}>
                      <SidebarMenuSubButton
                        asChild
                        className="analytics-sidebar-nav-item translate-x-0 rounded-xl px-2.5 text-sidebar-foreground/70 transition-[background-color,color,box-shadow] duration-200 hover:bg-sidebar-accent/70 data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground motion-reduce:transition-none md:h-8 [&>span:last-child]:text-clip"
                        isActive={active}
                      >
                        <NavLinkTo
                          aria-current={active ? 'page' : undefined}
                          item={subItem}
                        >
                          <span>{subItem.title}</span>
                        </NavLinkTo>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  );
                })}
              </SidebarMenuSub>
            </CollapsibleContent>
          </>
        ) : (
          <CustomMenuButton asChild isActive={itemSelfActive} tooltip={item.title}>
            <NavLinkTo
              aria-current={itemSelfActive ? 'page' : undefined}
              item={item}
            >
              {item.icon}
              <span className="sidebar-label-fade group-data-[collapsible=icon]:opacity-0">
                {item.title}
              </span>
            </NavLinkTo>
          </CustomMenuButton>
        )}
      </SidebarMenuItem>
    </Collapsible>
  );
}

/** Site links use `LoadingLink` (Next client router); analytics links use plain `<a>` (separate app on `/analytics`). */
const NavLinkTo = React.forwardRef<
  HTMLAnchorElement,
  {item: SidebarNavItem; children: React.ReactNode} & Omit<React.ComponentProps<'a'>, 'href'>
>(function NavLinkTo({item, children, onClick, ...props}, ref) {
  const {isMobile, setOpenMobile} = useSidebar();
  const handleClick: React.MouseEventHandler<HTMLAnchorElement> = (event) => {
    onClick?.(event);
    if (
      isMobile &&
      !event.defaultPrevented &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.shiftKey &&
      (!props.target || props.target === '_self')
    ) {
      setOpenMobile(false);
    }
  };
  const target = item.href ?? item.path ?? '#';
  if (item.app === 'site') {
    return (
      <Link ref={ref} href={target} {...props} onClick={handleClick}>
        {children}
      </Link>
    );
  }
  return (
    <a ref={ref} href={target} {...props} onClick={handleClick}>
      {children}
    </a>
  );
});

/** Bottom sidebar footer links («На сайт»). */
export function NavFooter({locale}: {locale: string}) {
  const items = React.useMemo(() => buildFooterNavLinks(locale), [locale]);
  if (items.length === 0) return null;
  return (
    <SidebarMenu>
      {items.map((item) => (
        <SidebarMenuItem key={item.id}>
          <CustomMenuButton asChild tooltip={item.title}>
            <NavLinkTo
              data-footer={item.id}
              data-testid={item.id}
              item={item}
            >
              {item.icon}
              <span className="sidebar-label-fade group-data-[collapsible=icon]:opacity-0">
                {item.title}
              </span>
            </NavLinkTo>
          </CustomMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
