import type {ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, it, expect, vi} from 'vitest';
import {render, screen, cleanup, waitFor, act} from '@testing-library/react';
import WhiteShowcase from './WhiteShowcase';
import {NextIntlClientProvider} from 'next-intl';
import enMessages from '../../messages/en.json';
import {STOREFRONT_FIXTURE} from '../../lib/catalogue/fixture';

// The footer's locale switch reads the router — give jsdom a stub.
vi.mock('next/navigation', () => ({
  usePathname: () => '/en',
  useSearchParams: () => new URLSearchParams(),
}));

// jsdom has no localStorage; product cards' bag/favourites hooks read it on mount.
const lsStore = new Map<string, string>();
const mockLocalStorage = {
  clear: () => lsStore.clear(),
  getItem: (k: string) => (lsStore.has(k) ? lsStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    lsStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    lsStore.delete(k);
  },
  key: (i: number) => Array.from(lsStore.keys())[i] ?? null,
  get length() {
    return lsStore.size;
  },
};
Object.defineProperty(globalThis, 'localStorage', {value: mockLocalStorage, configurable: true, writable: true});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'localStorage', {value: mockLocalStorage, configurable: true, writable: true});
}

// jsdom ships neither; the showcase portal + cards need them to mount.
class MockIntersectionObserver {
  static observers: MockIntersectionObserver[] = [];
  elements = new Set<Element>();
  constructor(private callback: IntersectionObserverCallback) {
    MockIntersectionObserver.observers.push(this);
  }
  observe(element: Element) { this.elements.add(element); }
  unobserve() {}
  disconnect() { this.elements.clear(); }
  takeRecords() {
    return [];
  }
}
function showVideo(video: Element, visible: boolean) {
  act(() => {
    for (const observer of MockIntersectionObserver.observers) {
      if (observer.elements.has(video)) observer['callback']([
        {target: video, isIntersecting: visible, intersectionRatio: visible ? 1 : 0} as IntersectionObserverEntry,
      ], observer as unknown as IntersectionObserver);
    }
  });
}
Object.defineProperty(globalThis, 'IntersectionObserver', {value: MockIntersectionObserver, configurable: true, writable: true});
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

const SF = STOREFRONT_FIXTURE;
const HERO = SF.sections.find((s) => s.layout === 'hero')!;
const SETS_TEASER = SF.sections.find((s) => s.layout === 'sets-teaser')!;
const originalConnectionDescriptor = Object.getOwnPropertyDescriptor(navigator, 'connection');

function setSaveData(value: boolean | undefined) {
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: value === undefined ? undefined : {saveData: value},
  });
}

// The storefront arrives as props from the server page, so the test hands the
// component a catalogue instead of mocking a data module.
function renderHome(over: Partial<ComponentProps<typeof WhiteShowcase>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages as never}>
      <WhiteShowcase locale="en" featured={SF.products} hero={HERO} setsTeaser={SETS_TEASER} {...over} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  MockIntersectionObserver.observers = [];
  setSaveData(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  if (originalConnectionDescriptor) {
    Object.defineProperty(navigator, 'connection', originalConnectionDescriptor);
  } else {
    delete (navigator as Navigator & {connection?: unknown}).connection;
  }
  vi.restoreAllMocks();
});

describe('WhiteShowcase image-led home', () => {
  it('emits zero parser-time script, preloads default hero AVIF posters, and sets instant paint classes in SSR HTML', () => {
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={enMessages as never}>
        <WhiteShowcase locale="en" featured={SF.products} hero={HERO} setsTeaser={SETS_TEASER} nonce="test-nonce" />
      </NextIntlClientProvider>,
    );
    const hidden = document.createElement('div');
    hidden.hidden = true;
    hidden.innerHTML = html;
    document.body.append(hidden);
    try {
      const heroVideo = hidden.querySelector('#wv-hero-video')!;
      const setsVideo = hidden.querySelector('#wv-atelier video')!;
      expect(hidden.querySelector('script')).toBeNull();
      expect(heroVideo).not.toHaveAttribute('src');
      expect(heroVideo).toHaveAttribute('preload', 'none');
      expect(heroVideo.querySelector('source')).toBeNull();
      expect(load).not.toHaveBeenCalled();
      expect(play).not.toHaveBeenCalled();

      // Media-scoped AVIF preloads for default bundled hero posters.
      const preloads = Array.from(hidden.querySelectorAll('link[rel="preload"][as="image"]'));
      expect(preloads.map((el) => ({
        href: el.getAttribute('href'),
        media: el.getAttribute('media'),
        type: el.getAttribute('type'),
        fetchPriority: el.getAttribute('fetchpriority'),
      }))).toEqual([
        {
          href: '/images/white/hero-desktop.avif',
          media: '(min-width: 1024px)',
          type: 'image/avif',
          fetchPriority: 'high',
        },
        {
          href: '/images/white/hero-mark2.avif',
          media: '(max-width: 1023px)',
          type: 'image/avif',
          fetchPriority: 'high',
        },
      ]);

      // Hero paints immediately on warm placeholder without opacity-0 rise delay.
      const heroSection = hidden.querySelector('main > section')!;
      expect(heroSection.className).toContain('wv-ph');
      const h1Wrapper = hidden.querySelector('h1')!.parentElement!;
      expect(h1Wrapper.className).not.toContain('wv-rise');

      // Featured product cards render without wv-rise delay and lookbook copy omits wv-scrub.
      for (const card of Array.from(hidden.querySelectorAll('.wv-card'))) {
        expect(card.className).not.toContain('wv-rise');
      }
      expect(hidden.querySelector('.wv-scrub')).toBeNull();

      // Sets teaser exposes the compact WebP poster directly in SSR HTML.
      expect(setsVideo).toHaveAttribute('poster', '/images/white/sets-static.webp');
      expect(setsVideo).toHaveAttribute('data-poster', '/images/white/sets-static.webp');
    } finally {
      hidden.remove();
    }
  });

  it('defers hero video loading until window load event while document is still loading', async () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const {container} = renderHome();
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();

    showVideo(video, true);
    expect(video).not.toHaveAttribute('src');
    expect(video.play).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new Event('load'));
    });
    expect(video.getAttribute('src')).toBe(HERO.videoUrl);
    expect(video.preload).toBe('auto');
    expect(video.load).toHaveBeenCalledOnce();
    expect(video.play).toHaveBeenCalledOnce();
  });

  it('keeps posters without loading or playing either video under navigator.connection.saveData', async () => {
    setSaveData(true);
    const {container} = renderHome();
    const heroVideo = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    const setsVideo = container.querySelector('#wv-atelier video') as HTMLVideoElement;

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    showVideo(heroVideo, true);
    showVideo(setsVideo, true);
    await act(async () => {});

    expect(heroVideo).not.toHaveAttribute('src');
    expect(heroVideo.preload).toBe('none');
    expect(setsVideo).toHaveAttribute('poster', '/images/white/sets-static.webp');
    expect(setsVideo.preload).toBe('none');
    expect(HTMLMediaElement.prototype.load).not.toHaveBeenCalled();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it('does not start the hero before a real visibility observation after hydration', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const {container} = renderHome();
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    expect(video.currentTime).toBe(0);
    expect(play).not.toHaveBeenCalled();
  });

  it('plays only while the hero and its browser tab are visible', async () => {
    const {container} = renderHome();
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    const play = vi.mocked(video.play);
    const pause = vi.mocked(video.pause);
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    showVideo(video, true);
    await act(async () => {});
    expect(play).toHaveBeenCalledOnce();
    showVideo(video, false);
    expect(pause).toHaveBeenCalled();
    play.mockClear();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    showVideo(video, true);
    expect(play).not.toHaveBeenCalled();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await act(async () => {});
    expect(play).toHaveBeenCalledOnce();
    pause.mockClear();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(pause.mock.contexts.filter((element) => element === video)).toHaveLength(1);
  });

  it('waits for the page reveal to finish instead of playing behind its opacity animation', async () => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const {container} = renderHome();
    container.className = 'page-enter';
    const animation = {animationName: 'pageEnter', playState: 'running', finished};
    Object.defineProperty(container, 'getAnimations', {value: () => [animation]});
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    showVideo(video, true);
    expect(video.play).not.toHaveBeenCalled();
    expect(video.currentTime).toBe(0);
    animation.playState = 'finished';
    await act(async () => { finish(); });
    expect(video.play).toHaveBeenCalledOnce();
  });

  it('does not start a scrolled-away hero after the page reveal finishes', async () => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const {container} = renderHome();
    container.className = 'page-enter';
    Object.defineProperty(container, 'getAnimations', {value: () => [
      {animationName: 'pageEnter', playState: 'running', finished},
    ]});
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    showVideo(video, true);
    showVideo(video, false);
    await act(async () => { finish(); });
    expect(video.play).not.toHaveBeenCalled();
  });

  it('pauses a late play completion after unmount and disconnects its observer', async () => {
    let finish!: () => void;
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const {container, unmount} = renderHome();
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    showVideo(video, true);
    expect(video.play).toHaveBeenCalledOnce();
    unmount();
    vi.mocked(video.pause).mockClear();
    await act(async () => { finish(); });
    expect(video.pause).toHaveBeenCalledOnce();
    expect(MockIntersectionObserver.observers.some((observer) => observer.elements.has(video))).toBe(false);
  });

  it('handles blocked autoplay without a retry loop', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new DOMException('Blocked', 'NotAllowedError'));
    const {container} = renderHome();
    const video = container.querySelector('#wv-hero-video') as HTMLVideoElement;
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    showVideo(video, true);
    await act(async () => {});
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });

  it('mounts the portal with a single hero h1 and the shop CTA', async () => {
    renderHome();

    // The showcase gates on a mount effect, then portals to document.body.
    const h1 = await screen.findByRole('heading', {level: 1});
    // Assert against the section rather than a literal — the hero wording is
    // brand copy the editor rewrites; what must hold is that the h1 carries it.
    for (const line of HERO.headlineEn!.split('\n')) expect(h1.textContent ?? '').toContain(line);

    // Exactly one <h1> on the page (the hero) — the rest are h2 section heads.
    expect(screen.getAllByRole('heading', {level: 1})).toHaveLength(1);

    // The hero CTA is a real link to the shop.
    const cta = screen.getByRole('link', {name: /shop the collection/i});
    expect(cta).toHaveAttribute('href', '/en/shop');
  });

  it('renders the house line that replaced the marquee', async () => {
    renderHome();
    await waitFor(() => expect(screen.getByText(/made to underline you, not outshine you/i)).toBeInTheDocument());
  });

  it('takes the hero video and eyebrow from the section', async () => {
    const {container} = renderHome();
    await screen.findByRole('heading', {level: 1});

    // `poster` can't take a media query, so the still frame is a <picture>
    // layer instead of a video attribute — see WhiteShowcase.tsx.
    const picture = container.querySelector('picture')!;
    expect(Array.from(picture.querySelectorAll('source')).map((s) => s.getAttribute('srcset'))).toEqual([
      '/images/white/hero-desktop.avif',
      '/images/white/hero-desktop.webp',
      HERO.posterDesktopUrl,
      '/images/white/hero-mark2.avif',
      '/images/white/hero-mark2.webp',
    ]);
    expect(picture.querySelector('img')?.getAttribute('src')).toBe(HERO.posterUrl);

    // The video ships with no <source> — JS is the only thing that ever sets
    // one, on every engine (see WhiteShowcase.tsx). The shared matchMedia
    // mock above always reports narrow, so the mount effect resolves here to
    // the portrait file.
    const video = container.querySelector('#wv-hero-video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe(HERO.videoUrl));
    expect(video).not.toHaveAttribute('autoplay');

    expect(screen.getByText(HERO.eyebrowEn!)).toBeInTheDocument();
  });

  it('leaves the poster as the whole banner under reduced motion, never setting a video source', async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;

    try {
      const {container} = renderHome();
      await screen.findByRole('heading', {level: 1});
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      // No source ever gets set — there is nothing here to later pause.
      expect(container.querySelector('#wv-hero-video')).not.toHaveAttribute('src');
    } finally {
      window.matchMedia = original;
    }
  });

  it('falls back to the bundled copy and media when there is no hero section', async () => {
    const {container} = renderHome({hero: undefined, setsTeaser: undefined});
    const h1 = await screen.findByRole('heading', {level: 1});

    expect(h1.textContent ?? '').toContain(enMessages.white.landing.heroLine1);
    expect(h1.textContent ?? '').toContain(enMessages.white.landing.heroLine2);
    expect(screen.getByText(enMessages.white.landing.season)).toBeInTheDocument();
    const video = container.querySelector('#wv-hero-video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/videos/white/hero-mark2.mp4'));
    // The bundled fallback still goes through the same <picture> layer as the
    // API-driven section, not through the retired `poster` attribute.
    const picture = container.querySelector('picture')!;
    expect(Array.from(picture.querySelectorAll('source')).map((s) => s.getAttribute('srcset'))).toEqual([
      '/images/white/hero-desktop.avif',
      '/images/white/hero-desktop.webp',
      '/images/white/hero-desktop.jpg',
      '/images/white/hero-mark2.avif',
      '/images/white/hero-mark2.webp',
    ]);
    expect(picture.querySelector('img')?.getAttribute('src')).toBe('/images/white/hero-mark2.jpg');
    expect(screen.getByText(enMessages.white.sets.landingBody)).toBeInTheDocument();
  });

  it('does not emit bundled AVIF/WebP sources or preloads when custom DB posters replace the hero posters', async () => {
    const customHero = {
      ...HERO,
      posterUrl: '/uploads/custom-mobile-poster.jpg',
      posterDesktopUrl: '/uploads/custom-desktop-poster.jpg',
    };
    const {container} = renderHome({hero: customHero});
    await screen.findByRole('heading', {level: 1});
    const picture = container.querySelector('picture')!;
    expect(Array.from(picture.querySelectorAll('source')).map((s) => s.getAttribute('srcset'))).toEqual([
      '/uploads/custom-desktop-poster.jpg',
    ]);
    expect(picture.querySelector('img')?.getAttribute('src')).toBe('/uploads/custom-mobile-poster.jpg');
    expect(document.head.querySelectorAll('link[rel="preload"][as="image"]')).toHaveLength(0);
  });

  it('renders the featured pieces in the order given', async () => {
    const reversed = [...SF.products].reverse();
    const {container} = renderHome({featured: reversed});
    await screen.findByRole('heading', {level: 1});

    // Every card lays a full-cover link over its photograph, labelled with the
    // garment's name — reading them in DOM order reads the grid in order.
    const names = Array.from(container.querySelectorAll('.wv-card-link')).map((a) => a.getAttribute('aria-label'));
    expect(names).toEqual(reversed.map((p) => p.en));
  });
});
