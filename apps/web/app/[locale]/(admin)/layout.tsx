import type {Metadata} from 'next';
import type {ReactNode} from 'react';
import {cookies} from 'next/headers';
import {getMessages} from 'next-intl/server';
import {AdminIntlProvider} from '../../../components/i18n/AdminIntlProvider';
import {AuthProvider} from '../../../contexts';
import Toaster from '../../../components/Toaster';
import AdminLayout from '../../../components/admin/AdminLayout';
import DesktopOnlyStub from '../../../components/admin/DesktopOnlyStub';
import {pickAdminMessages} from '../../../lib/clientMessages';
import {resolveInitialSidebarOpen, SIDEBAR_COOKIE_NAME} from '@/lib/nav/sidebar-layout';

export const metadata: Metadata = {
  robots: {index: false, follow: false},
};

// Админке нужны ровно два общих механизма: кто вошёл (AuthProvider) и куда
// показывать сообщения (Toaster, им пользуется тот же AuthProvider, когда
// сеанс истёк).
//
// РАНЬШЕ ЗДЕСЬ СТОЯЛ ОБЩИЙ <Providers>, И ЭТО СТОИЛО ДВУХ ЛИШНИХ ЗАПРОСОВ НА
// КАЖДЫЙ ЭКРАН. Он поднимает ещё корзину и избранное, а они при монтировании
// идут в сеть: `/api/me/cart` и `/api/me/favorites`. В админке ими не
// пользуется НИ ОДИН файл — проверено поиском, ноль вхождений `useCart` и
// `useFavorites` во всём разделе.
//
// Цена была не только в запросах. На стенде без базы корзина не отвечала, и
// поверх каждого админского экрана вставало красное «Не удалось загрузить
// корзину» — сообщение о беде, которой у владельца нет и быть не может,
// потому что он в админке ничего не покупает.
//
// ОБОЛОЧКА (боковая панель и шапка) СТОИТ ЗДЕСЬ, А НЕ В КАЖДОЙ СТРАНИЦЕ.
// Раньше все двенадцать экранов оборачивались в неё сами, и на переходе между
// разделами она ПЕРЕМОНТИРОВАЛАСЬ целиком — замерено на живом стенде: метка,
// поставленная на узел панели, перехода не переживала. Значит панель заново
// проигрывала появление, а после добавления анимации перехода мигала бы вся
// целиком вместе с содержимым.
//
// Здесь она живёт в обёртке, переживает переходы, и анимация из
// `(admin)/template.tsx` достаётся только содержимому раздела — тому, что и
// правда сменилось.
//
// МЕТКА data-admin-shell включает тёмную тему по системной (globals.css,
// html:has([data-admin-shell])). Стоит здесь, в серверном layout, а не в
// клиентской оболочке: так она есть уже в первом HTML, и пока AdminGuard
// проверяет вход, экран не мигает белым. `contents` — обёртка не рисует
// своего бокса и раскладку не трогает.
//
// ТОЛЬКО ПК (владелец 26.09): уже 1024 px вместо панели — заглушка с выходами
// на сайт и в бота (DesktopOnlyStub), панель скрыта CSS до lg. Скрыта, но
// смонтирована: так нет вспышки и не нужен JS, решающий ширину.
export default async function AdminRouteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{locale: string}>;
}) {
  const [{locale}, messages, cookieStore] = await Promise.all([params, getMessages(), cookies()]);
  const initialSidebarOpen = resolveInitialSidebarOpen(cookieStore.get(SIDEBAR_COOKIE_NAME)?.value);
  return (
    <div data-admin-shell="" className="contents">
      <AdminIntlProvider locale={locale} messages={pickAdminMessages(messages)}>
        <DesktopOnlyStub />
        <div data-admin-desktop="" className="hidden lg:contents">
          <AuthProvider>
            <AdminLayout defaultOpen={initialSidebarOpen}>{children}</AdminLayout>
            <Toaster />
          </AuthProvider>
        </div>
      </AdminIntlProvider>
    </div>
  );
}
