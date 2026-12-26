'use client';

import type {ReactNode} from 'react';
import {NextIntlClientProvider, type AbstractIntlMessages} from 'next-intl';

// Separate client boundary for `(shop)/layout.tsx` so Next 15 Flight does not
// couple `(admin)` chunks onto public storefront routes via a shared provider ref.
export type ShopIntlProviderProps = {
  locale: string;
  messages: AbstractIntlMessages;
  children: ReactNode;
};

export function ShopIntlProvider({locale, messages, children}: ShopIntlProviderProps) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
