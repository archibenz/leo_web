'use client';

import {useCallback, useEffect, useState} from 'react';
import {cn} from '@/lib/utils';
import {readSidebarCookie} from '@/lib/nav/sidebar-layout';
// TooltipProvider отдельно не нужен: SidebarProvider оборачивает в него сам
// (components/ui/sidebar.tsx) — ради подсказок у значков свёрнутой панели.
import {SidebarInset, SidebarProvider} from '@/components/ui/sidebar';
import {AppHeader} from './app-header';
import {AppSidebar} from './app-sidebar';

// Оболочка админки — блок `app-shell-7` из реестра Efferd, парный к
// `dashboard-7`, который выбрал владелец.
//
// СВОЙ ФОН ЗДЕСЬ ОБЯЗАТЕЛЕН, ЭТО НЕ ОФОРМЛЕНИЕ.
// Белый фон витрине даёт правило `body:has(.wv-root)` в globals.css — оно же
// гасит зерно и виньетку прежней тёмной темы. Админка рендерится ВНЕ
// `.wv-root`, поэтому без собственного фона она встала бы на старую подложку,
// и владелец в третий раз сказал бы «почему всё ещё тёмное». Отсюда
// `bg-background` на корне: он читает --sh-background — белый, а на тёмном
// устройстве тёмный (globals.css, data-admin-shell).
export function AppShell({
  children,
  locale,
  defaultOpen,
}: {
  children: React.ReactNode;
  locale: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState<boolean>(() => defaultOpen ?? true);
  const [sidebarAnimated, setSidebarAnimated] = useState(false);

  useEffect(() => {
    if (defaultOpen !== undefined) return;
    const saved = readSidebarCookie(typeof document !== 'undefined' ? document.cookie : null);
    if (saved !== null) {
      setOpen(saved);
    }
  }, [defaultOpen]);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => setSidebarAnimated(true));
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, []);

  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next);
  }, []);

  return (
    <div className="bg-background text-foreground overflow-hidden">
      <SidebarProvider
        defaultOpen={defaultOpen}
        open={open}
        onOpenChange={handleOpenChange}
        data-sidebar-animated={sidebarAnimated ? 'true' : undefined}
        className={cn(
          'h-svh w-full',
          '[--sidebar-animation-duration:240ms]',
          '[--sidebar-animation-ease:cubic-bezier(0.22,1,0.36,1)]',
        )}
      >
        <AppSidebar locale={locale} />
        <SidebarInset
          className={cn(
            // min-w-0: без него flex-элемент не уже своего содержимого, и широкая
            // полоса распирала панель за край экрана на 1280.
            'relative min-w-0 !shadow-sm md:border md:peer-data-[variant=inset]:!rounded-xl',
            'md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0',
          )}
        >
          <AppHeader locale={locale} />
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 md:p-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
