'use client';

import type {ReactNode} from 'react';
import {NextIntlClientProvider, type AbstractIntlMessages} from 'next-intl';

// Separate client boundary for `[locale]/layout.tsx` so Next 15 Flight does not
// merge this layout's client-reference manifest with `(shop)` or `(admin)`.
export type LocaleIntlProviderProps = {
  locale: string;
  messages: AbstractIntlMessages;
  children: ReactNode;
};

export function LocaleIntlProvider({locale, messages, children}: LocaleIntlProviderProps) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
