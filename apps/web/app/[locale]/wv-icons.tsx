import {INK, SIGNAL} from './wv-palette';

// Shared White icon helpers. The brand heart/cart assets in /public/icons are
// filled with the gradient's cream (#F2E6D8) and would be invisible on white, so
// White surfaces can render them as CSS masks filled with a chosen colour
// (default: currentColor). The heart uses its brand artwork across the header,
// cards and product pages.

function maskStyle(src: string) {
  return {
    WebkitMaskImage: `url(${src})`,
    maskImage: `url(${src})`,
    WebkitMaskRepeat: 'no-repeat' as const,
    maskRepeat: 'no-repeat' as const,
    WebkitMaskPosition: 'center' as const,
    maskPosition: 'center' as const,
    WebkitMaskSize: 'contain' as const,
    maskSize: 'contain' as const,
  };
}

export function MaskIcon({src, className, color}: {src: string; className?: string; color?: string}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block ${className ?? ''}`}
      style={{backgroundColor: color ?? 'currentColor', ...maskStyle(src)}}
    />
  );
}

// Favourite toggle heart: faceted brand outline (ink) when not saved, solid
// brand heart (signal) when saved — same two assets the gradient favourite uses.
// Opacity/dim is left to the calling button (which already owns the not-saved
// dim + hover-brighten). Saving pops the heart once (reduced-motion kills it).
export function WhiteFavHeart({filled, size = 18, fillColor = SIGNAL}: {filled: boolean; size?: number; fillColor?: string}) {
  return (
    <span
      // Remount on save so the pop keyframe replays for every new save.
      key={filled ? 'saved' : 'idle'}
      aria-hidden="true"
      className={`inline-block ${filled ? 'wv-pop' : ''}`}
      style={{
        width: size,
        height: size,
        backgroundColor: filled ? fillColor : INK,
        ...maskStyle(filled ? '/icons/heart-filled.svg' : '/icons/heart.svg'),
      }}
    />
  );
}


// A hairline arrow for links that go somewhere — the collection, the shop.
// Drawn rather than typed so the shaft can grow out of nothing on hover while
// the head steps forward: the movement is the whole idea, a full arrow sitting
// still reads as decoration. `back` mirrors it for the return journey.
// Animation lives in globals.css under .wv-arrow-link so reduced-motion can
// neutralise it in one place.
export function WhiteArrow({back = false, size = 13}: {back?: boolean; size?: number}) {
  return (
    <svg
      aria-hidden="true"
      // align-middle so the arrow sits on the middle of the type it follows
      // rather than on the baseline, which is where an svg lands by default —
      // it matters wherever the arrow is used inline instead of inside a flex.
      className="wv-arrow inline-block shrink-0 overflow-visible align-middle"
      width={size * 2}
      height={size}
      viewBox="0 0 26 13"
      fill="none"
      style={back ? {transform: 'scaleX(-1)'} : undefined}
    >
      <path className="wv-arrow-shaft" d="M0 6.5h21" stroke="currentColor" strokeWidth="1" />
      <path className="wv-arrow-head" d="M16.5 1.5 21.5 6.5 16.5 11.5" stroke="currentColor" strokeWidth="1" strokeLinecap="square" />
    </svg>
  );
}

export function WhiteExternalArrow({className}: {className?: string}) {
  return (
    <svg className={className} aria-hidden="true" focusable="false" width="13" height="13" viewBox="0 0 16 16" fill="none">
      <path d="M3.5 12.5L12.5 3.5M4.5 3.5H12.5V11.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Footer glyphs use the same fine line as links on the storefront.
export function WhiteInstagramGlyph({size = 17}: {size?: number}) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.75" />
      <circle cx="17.6" cy="6.4" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function WhiteTelegramGlyph({size = 17}: {size?: number}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinejoin="round"
    >
      <path d="M21.5 2.5 14.8 21.5 11 13 2.5 9.2Z" />
      <path d="M21.5 2.5 11 13" />
    </svg>
  );
}

// VK — третья сеть, с 24.09 в общем списке соцсетей (lib/site/socials.ts).
// Та же волосяная линия: рамка-скругление, как у Instagram, и буквы «VK»
// контуром, а не сплошной знак.
export function WhiteVkGlyph({size = 17}: {size?: number}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <path d="M6.5 8.5 9 15.5 11.5 8.5" />
      <path d="M13.5 8.5v7M17.5 8.5l-4 3.5 4 3.5" />
    </svg>
  );
}

// The addon the auth-5 form keeps: Efferd sets an @ inside the e-mail field
// through its InputGroup primitive. The primitive is not here (a bordered,
// rounded box is not the White field), the mark is — same hairline as the rest
// of this file, 1px and no fill.
export function WhiteAtGlyph({size = 15}: {size?: number}) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5.2a2.8 2.8 0 0 0 5.5.8A9.5 9.5 0 1 0 18 20.4" />
    </svg>
  );
}

// The header bag uses a fine stroke to pair with the faceted favourite heart.
export function WhiteBagGlyph({count, size = 18}: {count: number; size?: number}) {
  return (
    <span aria-hidden="true" className="relative inline-flex items-center justify-center" style={{width: size, height: size}}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={INK}
        strokeWidth="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4.2 8.5h15.6l2 14H2.2l2-14Z" />
        <path d="M7.5 10V6.5a4.5 4.5 0 0 1 9 0V10" />
      </svg>
      {count > 0 && (
        <span className="absolute left-1/2 top-[65%] -translate-x-1/2 -translate-y-1/2 font-display text-[8px] font-medium leading-none tabular-nums" style={{color: INK}}>
          {count > 9 ? '9+' : count}
        </span>
      )}
    </span>
  );
}

export function WhiteCloseIcon({size = 14, className}: {size?: number; className?: string}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="square"
      aria-hidden="true"
      className={className ? `block shrink-0 ${className}` : 'block shrink-0'}
    >
      <path d="M3 3 13 13" />
      <path d="M13 3 3 13" />
    </svg>
  );
}
