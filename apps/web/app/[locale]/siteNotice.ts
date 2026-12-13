// Переключатель верхнего промо-баннера и модального уведомления в шапке витрины (GiveawayBanner).
// Выключен (false) после завершения новогоднего розыгрыша 07.12.2026.
// Весь код полосы, модального окна, анимации сворачивания, тестов и ассетов сохранён:
//   - app/[locale]/GiveawayBanner.tsx (логика полосы, автооткрытия, SEEN_KEY, ссылки)
//   - app/[locale]/GiveawayBanner.module.css (стили полосы, модалки и анимации)
//   - app/[locale]/AsciiChristmasTree.tsx (медиа-блок справа — можно заменить на новый)
//   - messages/{ru,en}.json → white.giveaway (тексты уведомления)
// Чтобы запустить новое уведомление на сайте:
//   1. Обнови тексты в messages/{ru,en}.json (white.giveaway), ссылку, дату и SEEN_KEY в GiveawayBanner.tsx
//      (новый SEEN_KEY нужен, чтобы модалка показалась тем, кто уже закрывал прошлый анонс).
//   2. Переключи SITE_NOTICE_BANNER_ENABLED в true и выкати релиз.
// Для простой текстовой бегущей строки без модалки на главной также доступен встроенный
// редактор витрины (/ru?edit=1 → «Бегущая строка», компонент WhiteTicker).
export const SITE_NOTICE_BANNER_ENABLED: boolean = false;
