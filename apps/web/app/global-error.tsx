'use client';

import './globals.css';
import {NextIntlClientProvider, type AbstractIntlMessages} from 'next-intl';
import {useEffect, useState} from 'react';
import ServerErrorTag from '../components/error/ServerErrorTag';
import {reportClientError} from '../lib/clientErrors';
import {defaultLocale, type Locale} from '../i18n-routing';

interface GlobalErrorProps {
  error: Error & {digest?: string};
  reset: () => void;
}

const FALLBACK_MESSAGES: Record<Locale, AbstractIntlMessages> = {
  ru: {
    errors: {
      serverError: {
        title: 'ателье на паузе',
        description:
          'Мастера разбирают небольшой сбой на сервере. Обычно это занимает несколько минут — попробуйте обновить страницу или вернитесь чуть позже.',
        actionRetry: 'Обновить страницу',
        actionHome: 'На главную',
      },
    },
  },
  en: {
    errors: {
      serverError: {
        title: 'atelier on pause',
        description:
          'Our craftsmen are sorting out a small server hiccup. It usually takes a few minutes — try refreshing or come back shortly.',
        actionRetry: 'Refresh page',
        actionHome: 'Go home',
      },
    },
  },
};

function inferLocaleFromPath(): Locale {
  if (typeof window !== 'undefined') {
    const first = window.location.pathname.split('/')[1];
    if (first === 'ru' || first === 'en') return first;
  }
  return defaultLocale;
}

export default function GlobalError({error, reset}: GlobalErrorProps) {
  const [locale, setLocale] = useState<Locale>(inferLocaleFromPath);
  const [messages, setMessages] = useState<AbstractIntlMessages>(() => FALLBACK_MESSAGES[inferLocaleFromPath()]);

  useEffect(() => {
    const detected = inferLocaleFromPath();
    setLocale(detected);
    setMessages(FALLBACK_MESSAGES[detected]);
    let active = true;
    import(`../messages/${detected}.json`)
      .then((m) => {
        if (!active) return;
        const loaded = m.default as AbstractIntlMessages | undefined;
        if (loaded && typeof loaded === 'object' && 'errors' in loaded) {
          setMessages(loaded);
        }
      })
      .catch(() => {
        // Keep FALLBACK_MESSAGES[detected] when locale bundle fails to load.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
      console.error('[GlobalError]', error);
    }
    // Ошибка → аналитика; серверную (с digest) уже прислал onRequestError.
    if (!error.digest) reportClientError('render', error);
  }, [error]);

  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ServerErrorTag locale={locale} onRetry={reset} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
