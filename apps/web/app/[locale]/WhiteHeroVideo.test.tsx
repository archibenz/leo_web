import {Fragment, type ReactNode} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {act, cleanup, render, waitFor} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import WhiteHeroVideo from './WhiteHeroVideo';

class MotionQuery extends EventTarget {
  matches = false;
}
class Observer {
  static all: Observer[] = [];
  target: Element | null = null;
  constructor(readonly callback: IntersectionObserverCallback) { Observer.all.push(this); }
  observe(target: Element) { this.target = target; }
  disconnect() { this.target = null; }
}
const motion = new MotionQuery();
let desktop = false;
const props = {source: '/portrait.mp4', desktopSource: '/landscape.mp4', nonce: 'nonce-value'};
const originalConnectionDescriptor = Object.getOwnPropertyDescriptor(navigator, 'connection');

function setSaveData(value: boolean | undefined) {
  Object.defineProperty(navigator, 'connection', {
    configurable: true,
    value: value === undefined ? undefined : {saveData: value},
  });
}

function show(video: Element, visible = true) {
  act(() => {
    for (const observer of Observer.all) if (observer.target === video) observer.callback([
      {target: video, isIntersecting: visible, intersectionRatio: visible ? 1 : 0} as IntersectionObserverEntry,
    ], observer as unknown as IntersectionObserver);
  });
}

async function flushDeferredLoad() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

beforeEach(() => {
  Observer.all = [];
  motion.matches = false;
  desktop = false;
  setSaveData(undefined);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', (query: string) => query.includes('reduced-motion') ? motion : {matches: desktop});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  if (originalConnectionDescriptor) {
    Object.defineProperty(navigator, 'connection', originalConnectionDescriptor);
  } else {
    delete (navigator as Navigator & {connection?: unknown}).connection;
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('WhiteHeroVideo', () => {
  it('renders zero parser-time script in SSR HTML and keeps preload="none" without src', () => {
    const html = renderToString(<WhiteHeroVideo {...props} />);
    const container = document.createElement('div');
    container.innerHTML = html;
    const video = container.querySelector('video')!;
    expect(container.querySelector('script')).toBeNull();
    expect(video.id).toBe('wv-hero-video');
    expect(video).not.toHaveAttribute('src');
    expect(video).not.toHaveAttribute('autoplay');
    expect(video.getAttribute('preload')).toBe('none');
    expect(video.querySelector('source')).toBeNull();
  });

  it.each([false, true])('defers loading until window load event when document.readyState !== complete, desktop=%s', async (wide) => {
    desktop = wide;
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    expect(video).not.toHaveAttribute('src');
    expect(video.preload).toBe('none');
    expect(video.load).not.toHaveBeenCalled();

    // Even if IntersectionObserver reports visible before load, poster gets priority.
    show(video);
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new Event('load'));
    });
    expect(video.getAttribute('src')).toBe(wide ? '/landscape.mp4' : '/portrait.mp4');
    expect(video.preload).toBe('auto');
    expect(video.load).toHaveBeenCalledOnce();
    expect(video.play).toHaveBeenCalledOnce();
  });

  it('triggers the 400ms safety timeout when document is still loading and window load does not fire', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;

    act(() => { vi.advanceTimersByTime(399); });
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(1); });
    expect(video.getAttribute('src')).toBe('/portrait.mp4');
    expect(video.preload).toBe('auto');
    expect(video.load).toHaveBeenCalledOnce();
    expect(video.play).not.toHaveBeenCalled();

    // A late window load event must not trigger a duplicate load().
    act(() => { window.dispatchEvent(new Event('load')); });
    expect(video.load).toHaveBeenCalledOnce();
  });

  it('cleans up pending load listener and safety timeout on unmount', () => {
    vi.useFakeTimers();
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    const {container, unmount} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    unmount();

    act(() => {
      window.dispatchEvent(new Event('load'));
      vi.advanceTimersByTime(500);
    });
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('defers loading via requestAnimationFrame when document.readyState === complete', () => {
    vi.useFakeTimers();
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(20); });
    expect(video.getAttribute('src')).toBe('/portrait.mp4');
    expect(video.preload).toBe('auto');
    expect(video.load).toHaveBeenCalledOnce();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('falls back to setTimeout(0) when document.readyState === complete and requestAnimationFrame is unavailable', () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    vi.stubGlobal('requestAnimationFrame', undefined);
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(0); });
    expect(video.getAttribute('src')).toBe('/portrait.mp4');
    expect(video.preload).toBe('auto');
    expect(video.load).toHaveBeenCalledOnce();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('downloads no video for reduced motion, both before and after hydration', async () => {
    motion.matches = true;
    const container = document.createElement('div');
    container.innerHTML = renderToString(<WhiteHeroVideo {...props} />);
    document.body.append(container);
    const video = container.querySelector('video')!;
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, <WhiteHeroVideo {...props} />); });
    try {
      await flushDeferredLoad();
      show(video);
      expect(video).not.toHaveAttribute('src');
      expect(video.preload).toBe('none');
      expect(video.load).not.toHaveBeenCalled();
      expect(video.play).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
    }
  });

  it('downloads no video when navigator.connection.saveData is true', async () => {
    setSaveData(true);
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    await flushDeferredLoad();
    show(video);
    await act(async () => {});
    expect(video).not.toHaveAttribute('src');
    expect(video.preload).toBe('none');
    expect(video.load).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('hydrates cleanly and starts playback only once visible after deferred load', async () => {
    desktop = true;
    const container = document.createElement('div');
    container.innerHTML = renderToString(<WhiteHeroVideo {...props} />);
    document.body.append(container);
    const video = container.querySelector('video')!;
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(container, <WhiteHeroVideo {...props} />); });
    try {
      expect(container.querySelector('video')).toBe(video);
      await waitFor(() => expect(video.getAttribute('src')).toBe('/landscape.mp4'));
      expect(video.load).toHaveBeenCalledOnce();
      expect(video.play).not.toHaveBeenCalled();
      show(video);
      await act(async () => {});
      expect(video.play).toHaveBeenCalledOnce();
      expect(video.load).toHaveBeenCalledOnce();
    } finally {
      act(() => root.unmount());
    }
  });

  it('reacts to motion preference changes without starting offscreen', async () => {
    motion.matches = true;
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    await flushDeferredLoad();
    show(video);
    motion.matches = false;
    act(() => motion.dispatchEvent(new Event('change')));
    await act(async () => {});
    expect(video.play).toHaveBeenCalledOnce();
    motion.matches = true;
    vi.mocked(video.pause).mockClear();
    act(() => motion.dispatchEvent(new Event('change')));
    expect(video.pause).toHaveBeenCalledOnce();
    show(video, false);
    motion.matches = false;
    act(() => motion.dispatchEvent(new Event('change')));
    expect(video.play).toHaveBeenCalledOnce();
  });

  it('does not issue duplicate play requests and pauses a late completion offscreen', async () => {
    let finish!: () => void;
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/portrait.mp4'));
    show(video);
    show(video);
    expect(video.play).toHaveBeenCalledOnce();
    show(video, false);
    vi.mocked(video.pause).mockClear();
    await act(async () => { finish(); });
    expect(video.pause).toHaveBeenCalledOnce();
  });

  it('resumes once when visibility returns before the interrupted play rejects', async () => {
    let reject!: (reason: DOMException) => void;
    vi.mocked(HTMLMediaElement.prototype.play)
      .mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; }))
      .mockRejectedValue(new DOMException('Interrupted again', 'AbortError'));
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/portrait.mp4'));
    show(video);
    show(video, false);
    show(video);
    expect(video.play).toHaveBeenCalledOnce();
    await act(async () => { reject(new DOMException('Paused', 'AbortError')); });
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it.each(['NotAllowedError', 'NotSupportedError'])('does not retry %s after a pending visibility request', async (name) => {
    let reject!: (reason: DOMException) => void;
    vi.mocked(HTMLMediaElement.prototype.play)
      .mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; }));
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/portrait.mp4'));
    show(video);
    show(video, false);
    show(video);
    await act(async () => { reject(new DOMException('Cannot play', name)); });
    expect(video.play).toHaveBeenCalledOnce();
  });

  it('keeps a still fallback when visibility observation is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const {container} = render(<WhiteHeroVideo {...props} />);
    await flushDeferredLoad();
    const video = container.querySelector('video')!;
    expect(video).not.toHaveAttribute('src');
    expect(video.load).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('keeps the selected cut when the viewport changes during the visit', async () => {
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    desktop = true;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/portrait.mp4'));
    show(video);
    await act(async () => {});
    expect(video.getAttribute('src')).toBe('/portrait.mp4');
    expect(video.load).toHaveBeenCalledOnce();
  });

  it('accepts older play implementations that return no promise', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockReturnValue(undefined as unknown as Promise<void>);
    const {container} = render(<WhiteHeroVideo {...props} />);
    const video = container.querySelector('video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/portrait.mp4'));
    expect(() => show(video)).not.toThrow();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  });

  it('binds the controller to the replacement video when an editor adds its wrapper', async () => {
    const Wrapper = ({editing, children}: {editing: boolean; children: ReactNode}) =>
      editing ? <div data-editable>{children}</div> : <Fragment>{children}</Fragment>;
    const {container, rerender} = render(<Wrapper editing={false}><WhiteHeroVideo {...props} /></Wrapper>);
    const original = container.querySelector('video')!;
    await waitFor(() => expect(original.getAttribute('src')).toBe('/portrait.mp4'));
    show(original);
    await act(async () => {});
    rerender(<Wrapper editing><WhiteHeroVideo {...props} /></Wrapper>);
    const replacement = container.querySelector('video')!;
    expect(replacement).not.toBe(original);
    expect(Observer.all.some((observer) => observer.target === original)).toBe(false);
    vi.mocked(replacement.play).mockClear();
    await waitFor(() => expect(replacement.getAttribute('src')).toBe('/portrait.mp4'));
    show(replacement);
    await act(async () => {});
    expect(replacement.play).toHaveBeenCalledOnce();
    expect(replacement.getAttribute('src')).toBe('/portrait.mp4');
  });

  it('holds video.play() at time=0 behind an ancestor opacity:0 until opacity becomes 1', async () => {
    const {container, getByTestId} = render(
      <div data-testid="hero-hold" style={{opacity: '0'}}>
        <WhiteHeroVideo {...props} />
      </div>,
    );
    const hold = getByTestId('hero-hold');
    const video = container.querySelector('video')!;
    await waitFor(() => expect(video.getAttribute('src')).toBe('/portrait.mp4'));
    expect(video.load).toHaveBeenCalledOnce();

    show(video);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 75));
    });
    expect(video.play).not.toHaveBeenCalled();
    expect(video.currentTime).toBe(0);

    await act(async () => {
      hold.style.opacity = '1';
    });
    await waitFor(() => expect(video.play).toHaveBeenCalledOnce());
    expect(video.load).toHaveBeenCalledOnce();
    expect(video.currentTime).toBe(0);
  });
});
