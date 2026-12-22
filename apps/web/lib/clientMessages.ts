import type {AbstractIntlMessages} from 'next-intl';

const BASE_NAMESPACES = ['common', 'errors'] as const;
const SHOP_NAMESPACES = ['common', 'errors', 'white', 'footer', 'auth'] as const;
const ADMIN_NAMESPACES = ['common', 'errors', 'admin', 'auth', 'cart'] as const;

export function pickNamespaces(
  messages: AbstractIntlMessages,
  keys: readonly string[],
): AbstractIntlMessages {
  const out: AbstractIntlMessages = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(messages, key) && messages[key] !== undefined) {
      out[key] = messages[key];
    }
  }
  return out;
}

export function pickBaseMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
  return pickNamespaces(messages, BASE_NAMESPACES);
}

export function pickShopMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
  return pickNamespaces(messages, SHOP_NAMESPACES);
}

export function pickAdminMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
  return pickNamespaces(messages, ADMIN_NAMESPACES);
}

export function pickEditorTickerMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
  const editor = messages.editor;
  if (
    typeof editor === 'object' &&
    editor !== null &&
    !Array.isArray(editor) &&
    Object.prototype.hasOwnProperty.call(editor, 'ticker') &&
    editor.ticker !== undefined
  ) {
    return {editor: {ticker: editor.ticker}};
  }
  return {};
}
