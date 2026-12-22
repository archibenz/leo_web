'use client';

import dynamic from 'next/dynamic';
import {useMemo} from 'react';
import {NextIntlClientProvider, useMessages, type AbstractIntlMessages} from 'next-intl';
import {defaultLocale} from '../../i18n-routing';
import type {EditorProviderProps} from './EditorProvider';

const DynamicEditorProvider = dynamic(
  () => import('./EditorProvider').then((m) => m.EditorProvider),
  {ssr: true},
);

export type LazyEditorProviderProps = EditorProviderProps & {
  editorMessages?: AbstractIntlMessages;
};

function isRecord(value: unknown): value is AbstractIntlMessages {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function LazyEditorProvider({
  editorMessages,
  locale = defaultLocale,
  children,
  ...rest
}: LazyEditorProviderProps) {
  const parentMessages = useMessages();
  const mergedMessages = useMemo<AbstractIntlMessages>(() => {
    if (!editorMessages || Object.keys(editorMessages).length === 0) return parentMessages;
    const parentEditor = isRecord(parentMessages.editor) ? parentMessages.editor : undefined;
    const extraEditor = isRecord(editorMessages.editor) ? editorMessages.editor : undefined;
    return {
      ...parentMessages,
      ...editorMessages,
      ...(parentEditor || extraEditor ? {editor: {...parentEditor, ...extraEditor}} : {}),
    };
  }, [parentMessages, editorMessages]);

  return (
    <NextIntlClientProvider locale={locale} messages={mergedMessages}>
      <DynamicEditorProvider locale={locale} {...rest}>
        {children}
      </DynamicEditorProvider>
    </NextIntlClientProvider>
  );
}
