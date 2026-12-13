'use client';

import {useRef, useState, type ReactNode} from 'react';
import {HAIR, INK, INK_INV, MUTED, SIGNAL} from '../../app/[locale]/wv-palette';
import {DynamicButton} from '../ui/dynamic-button';
import {uploadMedia} from './editorApi';

export function EditorLabel({children}: {children: ReactNode}) {
  return (
    <span className="mb-1.5 block text-[10px] uppercase tracking-[0.18em]" style={{color: MUTED}}>
      {children}
    </span>
  );
}

// min-h-11 — это и есть порог 44px, единственное место, где он задан для полей
// редактора. До 15.09 поля выходили 38 px: сами по себе они прощают промах
// (палец попадает в соседнее поле, а не в пустоту), но два разных порога в
// одной панели — это ровно та выборочность, из-за которой мелкие кнопки и
// заводились. Вернуть прежнюю высоту, если владелец скажет «стало длинно», —
// одно число здесь.
const inputClass =
  'w-full min-h-11 bg-[var(--wv-input-bg,#ffffff)] px-3 py-2 text-[13px] text-[var(--wv-ink,#1c1714)] outline-none transition-colors focus:border-[var(--wv-ink,#1c1714)]';

export function TextField({label, value, onChange, rows, hint, error}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  hint?: string;
  // Отказ конкретно этого поля — рядом с ним, а не общей плашкой над формой.
  // Владелец однажды вписал в «Куда ведёт» «Коллекция», получил 400 и понятия
  // не имел, что именно не так — текст сверху был по-английски и ни о чём.
  error?: string;
}) {
  const id = `wv-edit-${label.replace(/\s+/g, '-')}`;
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block">
        <EditorLabel>{label}</EditorLabel>
        {rows ? (
          <textarea
            id={id}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={inputClass}
            style={{border: `1px solid ${HAIR}`, color: INK}}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
        ) : (
          <input
            id={id}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={inputClass}
            style={{border: `1px solid ${HAIR}`, color: INK}}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
        )}
      </label>
      {hint && (
        <span className="mt-1 block text-[11px] leading-snug" style={{color: MUTED}}>
          {hint}
        </span>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[13px] leading-snug" style={{color: SIGNAL}}>
          {error}
        </p>
      )}
    </div>
  );
}

// Пустое поле цены — это ПРЕДЗАКАЗ, а не ноль: витрина показывает «Предзаказ»
// и ничего не кладёт в корзину. Поэтому '' уезжает как null, а не как 0.
export function NumberField({label, value, onChange, hint, disabled}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  hint?: string;
  // Поле не спрятано, а именно disabled — владелец обязан ВИДЕТЬ, что здесь
  // есть значение, которое сейчас ни на что не влияет (см. VariantForm,
  // manualPriceInactive), а не решить, что поле пропало или сломалось.
  disabled?: boolean;
}) {
  const id = `wv-edit-${label.replace(/\s+/g, '-')}`;
  return (
    // Хинт — СНАРУЖИ <label>, не внутри (как раньше): вложенный текст входит в
    // вычисляемое имя <label>, и getByLabelText('Цена, ₽') перестаёт находить
    // поле, как только у него появляется hint — имя становится «Цена, ₽Пусто —
    // предзаказ…» целиком. Тот же приём, что уже в TextField/DateField.
    <div>
      <label htmlFor={id} className="block">
        <EditorLabel>{label}</EditorLabel>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
          className={`${inputClass}${disabled ? ' opacity-50' : ''}`}
          style={{border: `1px solid ${HAIR}`, color: INK}}
          disabled={disabled}
        />
      </label>
      {hint && (
        <span className="mt-1 block text-[11px] leading-snug" style={{color: MUTED}}>
          {hint}
        </span>
      )}
    </div>
  );
}

// Скидка, % — целое (границы проверяет и подписывает вызывающая форма, см.
// VariantForm.discountPctError). Порог 44px приходит из inputClass и отдельно
// здесь больше не выставляется: пока он стоял на одном этом поле, соседние в
// той же форме оставались 38 px — это и был lw-cjzy.
//
// type="text" + inputMode="numeric", НЕ type="number": у number-инпута
// одинокий минус (первая клавиша отрицательного значения) браузер
// санитизирует ДО того, как код увидит e.target.value — оно читается пустым,
// React тут же откатывает контролируемое поле к последнему принятому числу, и
// «−1» физически не набрать (поймано на тесте отбоя отрицательной скидки).
// text этой санитизации не подвержен вовсе; числовая клавиатура на телефоне
// всё равно приходит через inputMode.
export function PercentField({label, value, onChange, hint, error}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  hint?: string;
  error?: string;
}) {
  const id = `wv-edit-${label.replace(/\s+/g, '-')}`;
  const errorId = `${id}-error`;
  // Буфер — строка, не то же самое число, что снаружи: видимое поле обязано
  // показывать РОВНО то, что напечатано, включая промежуточные состояния
  // («−», пусто), которые сами по себе ещё не число и наружу не уходят.
  // useState(() => …) — ленивый инициализатор, читает value только на монтаж:
  // PercentField размонтируется целиком при смене варианта (см. VariantForm —
  // интерстишл «читаю карточку…» между вариантами), так что чужое значение
  // сюда не протечёт без явной синхронизации.
  const [text, setText] = useState(() => String(value));

  return (
    <div>
      <label htmlFor={id} className="block">
        <EditorLabel>{label}</EditorLabel>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={text}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            if (raw === '') {
              onChange(0);
              return;
            }
            const next = Number(raw);
            // NaN — промежуточное состояние вроде одного «−»: буфер его уже
            // показывает (setText выше), а наружу ждём следующую цифру.
            if (!Number.isNaN(next)) onChange(next);
          }}
          className={inputClass}
          style={{border: `1px solid ${HAIR}`, color: INK}}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {hint && (
        <span className="mt-1 block text-[11px] leading-snug" style={{color: MUTED}}>
          {hint}
        </span>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[13px] leading-snug" style={{color: SIGNAL}}>
          {error}
        </p>
      )}
    </div>
  );
}

// 'YYYY-MM-DD', разобранная как UTC-дата и так же отформатированная —
// new Date(value) без явного времени/зоны разобрал бы её как UTC-полночь, а
// toLocaleDateString в часовом поясе западнее UTC сдвинул бы день на сутки
// назад. Тот же класс ошибки, которого TickerItem.until (lib/catalogue/types.ts)
// уже избегает, сравнивая даты строками, а не объектами Date.
function formatUntilRu(value: string): string | null {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('ru-RU', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'}).format(date);
}

// 'YYYY-MM-DD' or null — never a Date object, so the same string round-trips
// straight into the JSONB item and into the server's own regex validation.
export function DateField({label, value, onChange, hint, error}: {
  label: string;
  value: string | null;
  onChange: (next: string | null) => void;
  hint?: string;
  error?: string;
}) {
  const id = `wv-edit-${label.replace(/\s+/g, '-')}`;
  const errorId = `${id}-error`;
  // Сам пикер не трогаем — владелец его похвалил, и формат ЕГО собственного
  // popup браузер берёт из локали устройства, а не из lang страницы, нам не
  // подчиняется. Эта строка — единственное, что мы контролируем и меняем.
  const readable = value ? formatUntilRu(value) : null;
  return (
    <div>
      <label htmlFor={id} className="block">
        <EditorLabel>{label}</EditorLabel>
        <input
          id={id}
          type="date"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
          className={inputClass}
          style={{border: `1px solid ${HAIR}`, color: INK}}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </label>
      {readable && (
        <p className="mt-1 text-[13px] leading-snug" style={{color: MUTED}}>
          {readable}
        </p>
      )}
      {hint && (
        <span className="mt-1 block text-[11px] leading-snug" style={{color: MUTED}}>
          {hint}
        </span>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[13px] leading-snug" style={{color: SIGNAL}}>
          {error}
        </p>
      )}
    </div>
  );
}

// Тот же примитив, что TextField/DateField выше: подпись капителью, волосяная
// линия вместо рамки, свой текст ошибки рядом с полем. Порог 44px приходит из
// inputClass (см. WhiteLocaleSwitch.tsx, h-11/min-w-11 — тот же приём для
// локали на витрине). Нативный <select> открывается пальцем на телефоне сам,
// без дополнительного JS.
//
// aria-label дублирует то, что и так даёт обёртка <label> — не для screen
// reader (там оба пути равнозначны), а потому что вычисленное ИМЯ <select>,
// обёрнутого в <label> БЕЗ aria-label, в реальном Chromium утягивает текст
// ВСЕХ <option> внутрь (в отличие от dom-accessibility-api, которым считает
// имена jsdom/testing-library — там вычисляется чисто). Explicit aria-label
// имеет приоритет и коротит эту разницу — без него getByLabel(exact:true) в
// Playwright не находит поле, хотя те же вью-тесты на jsdom зелёные.
export function SelectField({label, value, onChange, options, hint, error}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  options: {value: string; label: string}[];
  hint?: string;
  error?: string;
}) {
  const id = `wv-edit-${label.replace(/\s+/g, '-')}`;
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="block">
        <EditorLabel>{label}</EditorLabel>
        <select
          id={id}
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputClass}
          style={{border: `1px solid ${HAIR}`, color: INK}}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {hint && (
        <span className="mt-1 block text-[11px] leading-snug" style={{color: MUTED}}>
          {hint}
        </span>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[13px] leading-snug" style={{color: SIGNAL}}>
          {error}
        </p>
      )}
    </div>
  );
}

// Кадр показывается картинкой размером под палец — адрес есть, но мелко и не
// вместо кадра. Владелец один раз уже увидел галерею строками адресов файлов
// и сказал «сделай просто»; это тот самый угол, где адрес мог бы вернуться.
export function MediaThumb({src, kind, alt}: {src: string; kind: 'image' | 'video'; alt: string}) {
  if (!src) {
    return (
      <div
        className="flex h-20 w-20 shrink-0 items-center justify-center px-1 text-center text-[10px] leading-snug"
        style={{border: `1px dashed ${HAIR}`, color: MUTED}}
      >
        нет кадра
      </div>
    );
  }
  return (
    <div className="h-20 w-20 shrink-0 overflow-hidden bg-[var(--wv-surface,#ffffff)]" style={{border: `1px solid ${HAIR}`}} title={src}>
      {kind === 'video' ? (
        // muted+playsInline — не автоплей, а способ показать первый кадр
        // ролика без звука и без ухода в полноэкранный режим на iOS.
        <video src={src} muted playsInline preload="metadata" aria-label={alt} className="h-full w-full object-cover" />
      ) : (
        // Админ-превью произвольного /uploads-пути — вне allow-list next/image
        // и не влияет на LCP покупателя, поэтому обычный <img> — осознанный выбор.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className="h-full w-full object-cover" />
      )}
    </div>
  );
}

export function MediaField({label, value, kind, onChange, onUploadingChange}: {
  label: string;
  value: string | undefined;
  kind: 'image' | 'video';
  onChange: (next: string | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    onUploadingChange?.(true);
    setError(null);
    try {
      onChange(await uploadMedia(file, kind));
    } catch (e) {
      // Текст отказа приходит с бэкенда («пришлите в телеграм» и прочее) —
      // здесь его не сочиняем заново.
      setError(e instanceof Error ? e.message : 'не загрузилось');
    } finally {
      setBusy(false);
      onUploadingChange?.(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div>
      <EditorLabel>{label}</EditorLabel>
      <div className="flex items-start gap-3">
        <MediaThumb src={value ?? ''} kind={kind} alt={label} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {/* Путь режется С НАЧАЛА, а не с конца, и это главное. Многоточие в
              конце съедает ровно то, что человеку нужно — имя файла: владелец
              видел «/videos/wh…» и не мог понять, какой ролик стоит. Папка
              усыхает, имя файла остаётся целым всегда.
              break-all здесь по-прежнему нельзя: посимвольный перенос длинного
              пути растягивал строку и утаскивал кнопки вниз (та же беда
              ловилась в GalleryField, см. её комментарий).
              Своего title здесь НЕТ, и это не забывчивость: полный путь уже
              висит на обёртке миниатюры рядом (MediaThumb). Второй такой же
              сделал бы на одну вещь два одинаковых title — и сразу сломал
              локатор в 15-admin-media, поймано прогоном. */}
          <p data-media-path className="flex min-w-0 items-baseline text-[11px]" style={{color: MUTED}}>
            {value ? (
              <>
                <span className="truncate">{value.slice(0, value.lastIndexOf('/') + 1)}</span>
                <span className="shrink-0">{value.slice(value.lastIndexOf('/') + 1)}</span>
              </>
            ) : (
              'не задано'
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <EditorButton onClick={() => input.current?.click()} busy={busy}>
              {busy ? 'загружаю…' : 'Заменить'}
            </EditorButton>
            {value && (
              <EditorButton tone="quiet" onClick={() => onChange(null)}>
                Убрать
              </EditorButton>
            )}
          </div>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept={kind === 'video' ? 'video/mp4,video/webm' : 'image/jpeg,image/png'}
        className="hidden"
        aria-label={label}
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {error && (
        <p role="alert" className="mt-2 text-[12px] leading-snug" style={{color: SIGNAL}}>
          {error}
        </p>
      )}
    </div>
  );
}

// Телефон и десктоп — РЯДОМ и подписаны, не два одинаковых MediaField друг
// под другом без объяснения. У секций (герой, тизер сетов) уже есть обе
// версии в данных — не показать их вместе значит заставить владельца
// держать в голове, какое поле для какого экрана.
export function MediaPairField({label, kind, phone, desktop}: {
  label: string;
  kind: 'image' | 'video';
  phone: {value: string | undefined; onChange: (next: string | null) => void; onUploadingChange?: (uploading: boolean) => void};
  desktop: {value: string | undefined; onChange: (next: string | null) => void; onUploadingChange?: (uploading: boolean) => void};
}) {
  return (
    <div>
      <EditorLabel>{label}</EditorLabel>
      {/* БЕЗ sm:grid-cols-2, и это не упрощение. Точка `sm` спрашивает про
          ОКНО, а вопрос был про КОНТЕЙНЕР: панель правки на большом экране —
          рейка в 360 px, и окно шире 640 делает колонку УЖЕ, чем на телефоне.
          Замерено 18.09 на 1440: колонка под содержимое 66 px, кнопка
          «Заменить» шириной 113 — торчит за свою колонку на 47 px и наезжает
          на превью соседней, правая обрезается краем панели на 31 px. Ровно
          это владелец и сфотографировал: «ЗАМЕНИ» вместо «ЗАМЕНИТЬ».
          На телефоне правило не срабатывало никогда, то есть не помогало
          нигде. */}
      <div className="flex flex-col gap-3">
        <MediaField label="Телефон" kind={kind} {...phone} />
        <MediaField label="Десктоп" kind={kind} {...desktop} />
      </div>
    </div>
  );
}

export function EditorButton({children, onClick, disabled, busy = false, tone = 'plain', type = 'button'}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'plain' | 'solid' | 'quiet' | 'signal';
  type?: 'button' | 'submit';
}) {
  // ОДИН размер, и выбора между размерами больше нет.
  //
  // Раньше здесь стоял size='sm' | 'touch': порог 44px применили только к
  // кадрам галереи, остальным кнопкам оставили 35 px с пометкой «не тот
  // масштаб задачи». Замер 15.09 показал, чем это кончилось: «Вверх / Вниз /
  // Убрать» у кадров — 44, те же самые кнопки у строк бегущей строки — 35.
  // Один жест, две соседние панели, разный размер.
  //
  // Правило, которое соблюдают выборочно, — это не правило. Убранный выбор
  // стоит дороже поднятых пикселей: новая кнопка редактора больше НЕ МОЖЕТ
  // родиться мелкой, потому что размер ей взять неоткуда, кроме как отсюда.
  const base =
    'inline-flex min-h-11 items-center justify-center px-4 py-2 text-[13px] uppercase tracking-[0.12em] transition-colors disabled:opacity-45';
  if (tone === 'solid' && typeof children === 'string') {
    return (
      <DynamicButton type={type} onClick={onClick} disabled={disabled} state={busy ? 'pending' : 'idle'} className="min-h-11 py-2">
        {children}
      </DynamicButton>
    );
  }
  const style =
    tone === 'solid'
      ? {background: INK, color: INK_INV, border: `1px solid ${INK}`}
      : tone === 'signal'
        ? {background: 'transparent', color: SIGNAL, border: `1px solid ${SIGNAL}`}
        : tone === 'quiet'
          ? {background: 'transparent', color: MUTED, border: `1px solid ${HAIR}`}
          : {background: 'transparent', color: INK, border: `1px solid ${INK}`};
  return (
    <button type={type} onClick={onClick} disabled={disabled || busy} aria-busy={busy} className={base} style={style}>
      {children}
    </button>
  );
}
