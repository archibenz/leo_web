import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import type {Locale} from '../../../../i18n';
import {brandMeta} from '../../../../lib/openGraph';
import WhiteLegalShowcase, {type LegalSection} from '../../WhiteLegalShowcase';

export async function generateMetadata({params}: {params: Promise<{locale: Locale}>}): Promise<Metadata> {
  const {locale} = await params;
  const title = locale === 'ru' ? 'Файлы cookie' : 'Cookies';
  const description = locale === 'ru' ? 'Как сайт REINASLEO использует файлы cookie и хранилище браузера.' : 'How the REINASLEO site uses cookies and browser storage.';
  return {title, description, alternates: {canonical: `/${locale}/cookies`, languages: {en: '/en/cookies', ru: '/ru/cookies'}}, ...brandMeta({locale, path: '/cookies', title: `${title} · REINASLEO`, description})};
}

export default async function CookiesPage({params}: {params: Promise<{locale: Locale}>}) {
  const {locale} = await params;
  const t = await getTranslations({locale, namespace: 'cookies'});
  return <WhiteLegalShowcase tag={t('tag')} title={t('title')} sections={t.raw('sections') as LegalSection[]} />;
}
