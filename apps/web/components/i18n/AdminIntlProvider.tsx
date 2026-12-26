'use client';

import type {ReactNode} from 'react';
import {NextIntlClientProvider, type AbstractIntlMessages} from 'next-intl';

// Separate client boundary for `(admin)/layout.tsx` so Next 15 Flight does not
// leak admin layout or Radix chunks onto public `(shop)` storefront routes.
export type AdminIntlProviderProps = {
  locale: string;
  messages: AbstractIntlMessages;
  children: ReactNode;
};

export function AdminIntlProvider({locale, messages, children}: AdminIntlProviderProps) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
