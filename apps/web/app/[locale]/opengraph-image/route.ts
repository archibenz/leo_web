import {ImageResponse} from 'next/og';
import {renderOgCard, loadOgFonts, OG_SIZE} from '../../../lib/ogCard';
import {locales} from '../../../i18n';

export const runtime = 'nodejs';
export const dynamic = 'force-static';

export function generateStaticParams() {
  return locales.map((locale) => ({locale}));
}

export async function GET(_request: Request, {params}: {params: Promise<{locale: string}>}) {
  const {locale} = await params;
  const fonts = await loadOgFonts();
  return new ImageResponse(renderOgCard(locale), {...OG_SIZE, fonts});
}
