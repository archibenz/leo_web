import {INK, MUTED, HAIR} from './wv-palette';
import {WhiteExternalArrow} from './wv-icons';

export type LegalSection = {heading: string; body: string; href?: string; linkLabel?: string};

export default function WhiteLegalShowcase({
  tag,
  title,
  lastUpdated,
  sections,
}: {
  tag: string;
  title: string;
  lastUpdated?: string;
  sections: LegalSection[];
}) {
  return (
    <main id="wv-main" tabIndex={-1} style={{outline: 'none'}} className="mx-auto w-full max-w-[960px] flex-1 px-5 pb-16 pt-10 sm:px-10 sm:pb-24 sm:pt-20">
      <div className="mx-auto w-full max-w-[70ch]">
        <header className="wv-rise pb-8 sm:pb-11">
          <p className="mb-4 text-[11px] uppercase tracking-[0.18em]" style={{color: MUTED}}>{tag}</p>
          <h1 className="break-words font-display text-[clamp(32px,calc(2.8vw_+_22px),52px)] font-light leading-[1.08] tracking-[-0.01em]">{title}</h1>
          {lastUpdated ? <p className="mt-5 text-[13px] leading-relaxed" style={{color: MUTED}}>{lastUpdated}</p> : null}
        </header>

        <div className="wv-rise wv-delay-1 border-t" style={{borderColor: HAIR}}>
          {sections.map((s) => (
            <section key={s.heading} className="border-b py-6 sm:py-8" style={{borderColor: HAIR}}>
              <h2 className="break-words text-[17px] font-medium leading-[1.45]" style={{color: INK}}>{s.heading}</h2>
              <p className="mt-3 break-words text-[16px] leading-[1.75]" style={{color: MUTED}}>{s.body}</p>
              {s.href && s.linkLabel ? (
                <a href={s.href} target="_blank" rel="noopener noreferrer" style={{color: INK}} className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-[14px] underline underline-offset-4">
                  <span>{s.linkLabel}</span>
                  <WhiteExternalArrow className="shrink-0" />
                </a>
              ) : null}
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
