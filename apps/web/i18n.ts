import type {AbstractIntlMessages} from 'next-intl';
import {getRequestConfig} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {defaultLocale, locales, type Locale} from './i18n-routing';
import {applyTextEdits, getSiteTexts, type SiteTextEdits} from './lib/site/texts';

// Re-export for use in components
export {defaultLocale, locales, type Locale} from './i18n-routing';

const MAX_TEXT_EDIT_CACHE_SIZE = 4;
const editedMessagesCache = new Map<string, AbstractIntlMessages>();

function getEditedMessages(
  base: AbstractIntlMessages,
  edits: SiteTextEdits | null,
  locale: Locale,
): AbstractIntlMessages {
  if (!edits || !edits.texts || Object.keys(edits.texts).length === 0) {
    return base;
  }

  const cacheKey = `${locale}:${JSON.stringify(edits.texts)}`;
  const cached = editedMessagesCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const merged = applyTextEdits(base, edits, locale);
  if (editedMessagesCache.size >= MAX_TEXT_EDIT_CACHE_SIZE) {
    const oldestKey = editedMessagesCache.keys().next().value;
    if (oldestKey !== undefined) {
      editedMessagesCache.delete(oldestKey);
    }
  }
  editedMessagesCache.set(cacheKey, merged);
  return merged;
}

export default getRequestConfig(async ({requestLocale}) => {
  // Validate that the incoming locale parameter is valid
  const locale = await requestLocale;
  
  if (!locale || !locales.includes(locale as Locale)) {
    notFound();
  }

  // «Тексты сайта»: правки владельца поверх перевода (lib/site/texts.ts).
  // Только белый список ключей; не подошедшая правка — исходный текст.
  const base = (await import(`./messages/${locale}.json`)).default as unknown as AbstractIntlMessages;
  return {
    locale,
    messages: getEditedMessages(base, await getSiteTexts(), locale as Locale)
  };
});
