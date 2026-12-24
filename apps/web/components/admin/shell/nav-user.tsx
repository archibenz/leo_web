'use client';

import {useState} from 'react';
import Link from '@/components/loading/LoadingLink';
import {useTranslations} from 'next-intl';
import {Avatar, AvatarFallback} from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {ExternalLinkIcon, LogOutIcon, UserIcon} from '@/components/icons';
import {useAuth} from '@/contexts/AuthContext';
import WhiteThemeSwitch from '@/app/[locale]/WhiteThemeSwitch';
import {profileServiceItems} from './app-shared';

const ROLE_LABEL: Record<string, string> = {
  admin: 'Администратор',
  ceo: 'Руководитель',
  manager: 'Менеджер',
  smm: 'SMM',
  member: 'Команда',
  trial: 'Триал',
};

// Профильное меню админки сайта, выровненное с Analytics NavUser:
// карточка профиля с ролью, 3-режимный Crystal Liquid Glass переключатель темы,
// служебные ссылки аналитики из общего menu.json (Настройки первыми, обычными <a>),
// переходы «На сайт» / «Мой аккаунт» через LoadingLink и выход через AuthContext.
//
// ПОЛЬЗОВАТЕЛЬ БЕРЁТСЯ ИЗ AuthContext, А НЕ ИЗ useWhiteAuth:
// обёртка админского раздела уже сходила за `/api/auth/me`, второй запрос
// упирался бы в лимит 10/мин.
export function NavUser({locale}: {locale: string}) {
  const t = useTranslations('admin');
  const {user, logout} = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);

  const rawName = user?.name?.trim() ?? '';
  const displayName =
    rawName || user?.email?.trim() || (user ? 'Аккаунт REINASLEO' : 'Гость');
  const roleLabel = user?.role ? (ROLE_LABEL[user.role] ?? user.role) : '';
  const initial = displayName.charAt(0).toUpperCase();

  const serviceLinks = user
    ? profileServiceItems
        .filter((item) => Boolean(item.href ?? item.path))
        .sort(
          (a, b) =>
            Number(b.id === 'analytics-settings') -
            Number(a.id === 'analytics-settings'),
        )
    : [];

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutFailed(false);
    try {
      const {success} = await logout();
      if (success) {
        // Полный переход очищает клиентский кеш админских страниц.
        window.location.href = `/${locale}`;
        return;
      }
      setLogoutFailed(true);
      setLoggingOut(false);
    } catch {
      setLogoutFailed(true);
      setLoggingOut(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={rawName || t('myAccount')}
          className="flex size-11 sm:size-9 items-center justify-center rounded-full hover:!transform-none active:!transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-8">
            <AvatarFallback>{initial}</AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={10}
        className="w-72 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl p-2 shadow-xl"
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-muted/35 p-2.5">
            <Avatar className="size-9 shrink-0">
              <AvatarFallback>{initial}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-foreground">
                {displayName}
              </div>
              {user?.email && user.email !== displayName ? (
                <div className="truncate text-xs text-muted-foreground">
                  {user.email}
                </div>
              ) : null}
              {roleLabel ? (
                <span className="mt-1 inline-flex max-w-full truncate rounded-full border border-border/70 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {roleLabel}
                </span>
              ) : null}
            </div>
          </div>
        </DropdownMenuLabel>
        <WhiteThemeSwitch variant="menu" className="px-0 pt-2 pb-1" />
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {serviceLinks.map((item) => {
            const href = item.href ?? item.path!;
            const isAnalytics =
              item.app === 'analytics' || href.startsWith('/analytics');
            return (
              <DropdownMenuItem
                asChild
                className="cursor-pointer rounded-lg"
                key={item.id}
              >
                {isAnalytics ? (
                  <a href={href}>
                    {item.icon}
                    {item.title}
                  </a>
                ) : (
                  <Link href={href}>
                    {item.icon}
                    {item.title}
                  </Link>
                )}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuItem asChild className="cursor-pointer rounded-lg">
            <Link href={`/${locale}`}>
              <ExternalLinkIcon aria-hidden="true" />
              {t('toSite')}
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="cursor-pointer rounded-lg">
            <Link href={`/${locale}/account`}>
              <UserIcon aria-hidden="true" />
              {t('myAccount')}
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="w-full cursor-pointer rounded-lg"
          variant="destructive"
          disabled={loggingOut}
          onSelect={(e) => {
            e?.preventDefault?.();
            void handleLogout();
          }}
        >
          <LogOutIcon aria-hidden="true" />
          {loggingOut ? 'Выход…' : t('signOut')}
        </DropdownMenuItem>
        {logoutFailed ? (
          <p role="alert" className="px-2 py-1 text-xs text-destructive">
            Выход не подтверждён. Попробуйте ещё раз.
          </p>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
