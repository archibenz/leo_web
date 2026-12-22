import type {Metadata} from 'next';
import type {AbstractIntlMessages} from 'next-intl';
import {getMessages} from 'next-intl/server';
import {headers} from 'next/headers';
import {brandMeta, localeAlternates} from '../../../lib/openGraph';
import {toShopGridProduct} from '../../../lib/catalogue/select';
import {storefrontForViewer, wantsEditing} from '../../../lib/catalogue/viewer';
import {LazyEditorProvider} from '../../../components/editor/LazyEditorProvider';
import EditorUnavailable from '../../../components/editor/EditorUnavailable';
import WhiteShowcase from '../WhiteShowcase';

// The White storefront home — the site's landing page.

// `?edit=1` — режим правки. Параметр делает страницу динамической, что для
// витрины ничего не меняет: она и так рендерится на каждый запрос (layout
// ждёт headers() ради CSP-нонса).
type Props = {params: Promise<{locale: string}>; searchParams: Promise<Record<string, string | string[] | undefined>>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  const title = ru ? 'REINASLEO — Премиальная женская одежда' : 'REINASLEO — Premium womenswear';
  // The snippet a search result shows. It has to carry the categories people
  // actually type and then say something a shopper can act on — the old line
  // spent half its length on a mood.
  const description = ru
    ? 'REINASLEO — премиальная женская одежда: платья, пальто, костюмы, жилеты. Натуральные ткани, посадка по фигуре, доставка по России.'
    : 'REINASLEO — premium womenswear: dresses, coats, tailoring, vests. Natural cloth, a fit that follows the body, delivery across Russia.';
  return {
    title: {absolute: title},
    description,
    robots: {index: true, follow: true},
    alternates: localeAlternates(locale, ''),
    ...brandMeta({locale, path: '', title, description}),
  };
}

export default async function WhiteVariantPage({params, searchParams}: Props) {
  const {locale} = await params;
  const resolvedSearchParams = await searchParams;
  // Публичное чтение идёт через снимок, предпросмотр — никогда: решает одна
  // функция, и обе дороги внутри неё не смешиваются.
  const [nonce, view] = await Promise.all([
    headers().then((h) => h.get('x-nonce') ?? undefined),
    storefrontForViewer(wantsEditing(resolvedSearchParams)),
  ]);
  if (view.storefront === null) return <EditorUnavailable plainHref={`/${locale}`} reason={view.previewError} />;
  const {products, sections} = view.storefront;
  // The edit and the two media blocks are the database's to order now — a piece
  // joins the home page by getting a featuredOrder, not by editing this file.
  const featured = products.filter((p) => p.featuredOrder != null).sort((a, b) => a.featuredOrder! - b.featuredOrder!);
  const hero = sections.find((s) => s.layout === 'hero');
  const setsTeaser = sections.find((s) => s.layout === 'sets-teaser');
  const ticker = sections.find((s) => s.layout === 'ticker');
  const showcase = <WhiteShowcase locale={locale} featured={featured.map(toShopGridProduct)} hero={hero} setsTeaser={setsTeaser} ticker={ticker} nonce={nonce} />;
  if (!view.editing && !view.wantsEdit) return showcase;
  const allMessages = await getMessages();
  const editorNs = (allMessages as Record<string, unknown>)?.editor;
  const tickerNs = editorNs && typeof editorNs === 'object' ? (editorNs as Record<string, unknown>).ticker : undefined;
  const editorMessages = tickerNs ? ({editor: {ticker: tickerNs}} as unknown as AbstractIntlMessages) : undefined;
  return (
    <LazyEditorProvider
      editing={view.editing}
      wantsEdit={view.wantsEdit}
      brokenDrafts={view.storefront.brokenDrafts}
      locale={locale}
      products={view.editing ? products : []}
      editorMessages={editorMessages}
    >
      {showcase}
    </LazyEditorProvider>
  );
}
