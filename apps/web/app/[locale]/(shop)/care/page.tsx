import type {Metadata} from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {brandMeta, localeAlternates} from '../../../../lib/openGraph';
import {INK, MUTED, HAIR} from '../../wv-palette';

type Props = {params: Promise<{locale: string}>};

const examples = [
  {
    slug: 'lnyanoy-kostyum-s-yubkoy-maksi',
    photo: 'p-1008989269-d-X.jpg',
    ru: {
      name: 'Льняной костюм с юбкой макси',
      composition: '30% лён, 30% хлопок, 20% вискоза, 20% полиэстер',
      care: 'Деликатная стирка в холодной воде.',
    },
    en: {
      name: 'Linen suit with a maxi skirt',
      composition: '30% linen, 30% cotton, 20% viscose, 20% polyester',
      care: 'Gentle wash in cold water.',
    },
  },
  {
    slug: 'palto-pidzhak-pritalennoe',
    photo: 'p-795522033-d-Q.jpg',
    ru: {
      name: 'Пальто-пиджак приталенное',
      composition: '60% шерсть, 20% кашемир, 15% полиэстер, 5% вискоза',
      care: 'Только химчистка.',
    },
    en: {
      name: 'Fitted blazer coat',
      composition: '60% wool, 20% cashmere, 15% polyester, 5% viscose',
      care: 'Dry clean only.',
    },
  },
  {
    slug: 'svitshot-s-bantikami',
    photo: 'p-442577291-d-M.jpg',
    ru: {
      name: 'Свитшот с бантиками',
      composition: '70% хлопок, 30% полиэстер',
      care: 'Машинная стирка в холодной воде.',
    },
    en: {
      name: 'Sweatshirt with bows',
      composition: '70% cotton, 30% polyester',
      care: 'Machine wash in cold water.',
    },
  },
  {
    slug: 'yubka-karandash-s-kruzhevnym-podyubnikom',
    photo: 'p-1217814224-black-d-D.jpg',
    ru: {
      name: 'Юбка-карандаш с кружевным подъюбником',
      composition: '55% полиэстер, 40% вискоза, 5% эластан',
      care: 'Деликатная стирка при 30 °C.',
    },
    en: {
      name: 'Pencil skirt with a lace underskirt',
      composition: '55% polyester, 40% viscose, 5% elastane',
      care: 'Gentle wash at 30 °C.',
    },
  },
] as const;

export async function generateMetadata({params}: Props): Promise<Metadata> {
  const {locale} = await params;
  const ru = locale === 'ru';
  const title = `${ru ? 'Уход за вещами' : 'Garment care'} · REINASLEO`;
  const description = ru
    ? 'Составы тканей и рекомендации по уходу за конкретными моделями REINASLEO.'
    : 'Fabric composition and care instructions for individual REINASLEO pieces.';
  return {
    title: {absolute: title},
    description,
    robots: {index: true, follow: true},
    alternates: localeAlternates(locale, '/care'),
    ...brandMeta({locale, path: '/care', title, description}),
  };
}

export default async function WhiteCarePage({params}: Props) {
  const {locale} = await params;
  const language = locale === 'ru' ? 'ru' : 'en';
  const ru = language === 'ru';
  return (
    <main id="wv-main" tabIndex={-1} className="mx-auto w-full max-w-[1240px] flex-1 px-5 pb-16 pt-12 outline-none sm:px-10 sm:pb-24 sm:pt-20" style={{color: INK}}>
      <header className="max-w-[660px]">
        <h1 className="font-display text-[clamp(38px,6vw,68px)] font-light leading-none">
          {ru ? 'Уход за вещами' : 'Garment care'}
        </h1>
        <p className="mt-5 text-base leading-relaxed" style={{color: MUTED}}>
          {ru
            ? 'Перед первой стиркой проверьте вшитый ярлык. На нём указан режим ухода именно для вашей вещи, включая стирку, сушку и глажку.'
            : 'Check the sewn-in label before the first wash. It tells you how to wash, dry and iron your particular garment.'}
        </p>
      </header>

      <section aria-labelledby="care-fabrics" className="mt-10 border-t pt-6 sm:mt-14 sm:pt-8" style={{borderColor: HAIR}}>
        <h2 id="care-fabrics" className="font-display text-[28px] font-light sm:text-[36px]">
          {ru ? 'Ткани и уход за моделями' : 'Fabrics and care by style'}
        </h2>
        <ul className="mt-6 grid gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
          {examples.map((example) => {
            const detail = example[language];
            return (
              <li key={example.slug}>
                <article>
                  <Link href={`/${locale}/product/${example.slug}`} className="group block">
                    <div className="relative aspect-[4/3] overflow-hidden" style={{background: 'var(--wv-surface-alt, #f5f1eb)'}}>
                      <Image src={`/images/white/products/${example.photo}`} alt="" fill
                        sizes="(min-width: 1024px) 270px, (min-width: 640px) 45vw, 90vw"
                        className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.025]" />
                    </div>
                    <h3 className="mt-4 text-lg font-medium leading-snug group-hover:underline group-hover:underline-offset-4">
                      {detail.name}
                    </h3>
                  </Link>
                  <p className="mt-2 text-[14px] leading-relaxed" style={{color: MUTED}}>{detail.composition}</p>
                  <p className="mt-2 text-[15px] leading-relaxed">{detail.care}</p>
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="care-exact-model" className="mt-12 px-5 py-7 sm:mt-16 sm:px-8 sm:py-10" style={{background: 'var(--wv-surface, #f7f4ef)'}}>
        <h2 id="care-exact-model" className="font-display text-[28px] font-light sm:text-[36px]">
          {ru ? 'Где уточнить уход за своей вещью' : 'Find care advice for your piece'}
        </h2>
        <div className="mt-5 grid gap-5 sm:grid-cols-2 sm:gap-10">
          <div>
            <h3 className="text-base font-medium">{ru ? 'Wildberries и Ozon' : 'Wildberries and Ozon'}</h3>
            <p className="mt-2 text-[15px] leading-relaxed" style={{color: MUTED}}>
              {ru
                ? 'Откройте карточку из своего заказа. Проверьте состав и рекомендации по уходу в характеристиках и сверьтесь с ярлыком на изделии.'
                : 'Open the listing from your order. Check the material and care details in the specifications, then refer to the label on the garment.'}
            </p>
          </div>
          <div>
            <h3 className="text-base font-medium">{ru ? 'Покупка у REINASLEO' : 'Buying from REINASLEO'}</h3>
            <p className="mt-2 text-[15px] leading-relaxed" style={{color: MUTED}}>
              {ru
                ? 'Напишите менеджеру и укажите название или артикул модели. Если вещь уже у вас, приложите фото ярлыка.'
                : 'Contact us with the model name or item number. If you already have the garment, send us a photo of the care label.'}
            </p>
          </div>
        </div>
        <Link href={`/${locale}/contact`} className="wv-btn mt-6 inline-flex min-h-[48px] items-center justify-center px-6 text-xs uppercase tracking-[0.16em]">
          {ru ? 'Написать менеджеру' : 'Contact our team'}
        </Link>
      </section>
    </main>
  );
}
