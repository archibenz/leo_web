import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, cleanup, render, screen} from '@testing-library/react';
import type {ComponentType} from 'react';
let AsciiChristmasTree: ComponentType;

let callback: IntersectionObserverCallback;
let reduce = false;
let changeMotion: () => void;
const disconnect = vi.fn();
class Observer {
  constructor(cb: IntersectionObserverCallback) { callback = cb; }
  observe() {}
  disconnect() { disconnect(); }
}
function visible(isIntersecting: boolean) {
  act(() => callback([{isIntersecting} as IntersectionObserverEntry], {} as IntersectionObserver));
}

beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.resetModules();
  AsciiChristmasTree = (await import('./AsciiChristmasTree')).default;
  reduce = false; disconnect.mockReset();
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    get matches() { return reduce; }, media: '', onchange: null,
    addEventListener: (_type: string, fn: EventListenerOrEventListenerObject) => { changeMotion = fn as () => void; },
    removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: () => false,
  })));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('AsciiChristmasTree video', () => {
  it('ignores a late rejected handoff after reduced motion and resumes', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage: vi.fn()} as never);
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { callbacks.push(fn); return callbacks.length; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    class MockImage { onload: (() => void) | null = null; onerror: (() => void) | null = null; set src(_value: string) { queueMicrotask(() => this.onload?.()); } }
    vi.stubGlobal('Image', MockImage);
    let rejectHandoff!: (error: Error) => void;
    const pending = new Promise<void>((_, reject) => { rejectHandoff = reject; });
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    play.mockResolvedValueOnce().mockReturnValueOnce(pending).mockResolvedValue();
    const {container} = render(<AsciiChristmasTree />);
    const video = container.querySelector('video')!;
    Object.defineProperties(video, {readyState: {configurable: true, get: () => 3}, paused: {configurable: true, get: () => false}, buffered: {configurable: true, get: () => ({length: 1, start: () => 0, end: () => 10})}, currentTime: {configurable: true, get: () => .3, set: () => {}}});
    visible(true);
    await act(async () => {});
    act(() => callbacks.shift()!(100));
    act(() => video.dispatchEvent(new Event('seeked')));
    expect(play).toHaveBeenCalledTimes(2);
    reduce = true; act(() => changeMotion());
    await act(async () => { rejectHandoff(new DOMException('interrupted', 'AbortError')); await Promise.resolve(); });
    reduce = false; act(() => changeMotion());
    expect(play).toHaveBeenCalledTimes(3);
  });

  it('recovers a pending handoff when buffering ends after the fallback check', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage: vi.fn()} as never);
      const callbacks: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { callbacks.push(fn); return callbacks.length; });
      vi.stubGlobal('cancelAnimationFrame', vi.fn());
      class MockImage { onload: (() => void) | null = null; onerror: (() => void) | null = null; set src(_value: string) { Promise.resolve().then(() => this.onload?.()); } }
      vi.stubGlobal('Image', MockImage);
      const {container} = render(<AsciiChristmasTree />);
      const video = container.querySelector('video')!;
      let ready = 3;
      Object.defineProperties(video, {readyState: {configurable: true, get: () => ready}, paused: {configurable: true, get: () => false}, buffered: {configurable: true, get: () => ({length: 1, start: () => 0, end: () => 10})}, currentTime: {configurable: true, get: () => .3, set: () => {}}, requestVideoFrameCallback: {configurable: true, value: () => 1}, cancelVideoFrameCallback: {configurable: true, value: vi.fn()}});
      visible(true);
      await act(async () => {});
      act(() => callbacks.shift()!(100));
      await act(async () => { video.dispatchEvent(new Event('seeked')); await Promise.resolve(); });
      ready = 1;
      act(() => vi.advanceTimersByTime(700));
      expect(container.querySelector('canvas')).toHaveStyle({opacity: '1'});
      ready = 3;
      act(() => video.dispatchEvent(new Event('canplay')));
      act(() => { for (let i = 0; i < 10 && callbacks.length; i++) callbacks.shift()!(200 + i); });
      expect(container.querySelector('canvas')).toHaveStyle({opacity: '0'});
    } finally { cleanup(); vi.useRealTimers(); }
  });
  it('loads only when visible, pauses offscreen and releases the observer', () => {
    const {container, unmount} = render(<AsciiChristmasTree />);
    const video = container.querySelector('video')!;
    expect(video).not.toHaveAttribute('src');
    expect(video).toHaveAttribute('poster', '/images/white/gist-christmas-tree-compact.jpg');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    visible(true);
    expect(video).toHaveAttribute('src', '/videos/white/gist-christmas-tree-compact.mp4');
    expect(video.play).toHaveBeenCalledTimes(1);
    visible(false);
    expect(video.pause).toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it('starts a visible mounted tree immediately before the observer callback', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({width: 200, height: 250, top: 10, left: 10, right: 210, bottom: 260} as DOMRect);
    const {container} = render(<AsciiChristmasTree />);
    const video = container.querySelector('video')!;
    expect(video).toHaveAttribute('src', '/videos/white/gist-christmas-tree-compact.mp4');
    expect(video).toHaveAttribute('preload', 'auto');
    expect(video.play).toHaveBeenCalledTimes(1);
    visible(true);
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('does not load on initial measurement when offscreen or reduced', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({width: 200, height: 250, top: 5000, left: 10, right: 210, bottom: 5250} as DOMRect);
    const first = render(<AsciiChristmasTree />);
    expect(first.container.querySelector('video')).not.toHaveAttribute('src');
    first.unmount();
    reduce = true;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({width: 200, height: 250, top: 10, left: 10, right: 210, bottom: 260} as DOMRect);
    const second = render(<AsciiChristmasTree />);
    expect(second.container.querySelector('video')).not.toHaveAttribute('src');
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it('keeps the poster and never loads motion under reduced motion', () => {
    reduce = true;
    const {container} = render(<AsciiChristmasTree />);
    const video = container.querySelector('video')!;
    visible(true);
    expect(video).not.toHaveAttribute('src');
    expect(video.play).not.toHaveBeenCalled();
    reduce = false;
    act(() => changeMotion());
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('reuses the paused player on reopen without stealing a concurrent player', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({width: 200, height: 250, top: 10, left: 10, right: 210, bottom: 260} as DOMRect);
    const first = render(<AsciiChristmasTree />);
    const saved = first.container.querySelector('video')!;
    const concurrent = render(<AsciiChristmasTree />);
    expect(concurrent.container.querySelector('video')).not.toBe(saved);
    concurrent.unmount(); first.unmount();
    expect(saved.pause).toHaveBeenCalled();
    const reopened = render(<AsciiChristmasTree />);
    expect(reopened.container.querySelector('video')).toBe(saved);
  });

  it('unloads motion if reduced-motion preference turns on', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({width: 200, height: 250, top: 10, left: 10, right: 210, bottom: 260} as DOMRect);
    const {container} = render(<AsciiChristmasTree />);
    const video = container.querySelector('video')!;
    reduce = true; act(() => changeMotion());
    expect(video).not.toHaveAttribute('src');
    expect(video.load).toHaveBeenCalledOnce();
    expect(container.querySelector('img')).toHaveAttribute('src', '/images/white/gist-christmas-tree-compact.jpg');
  });

  it('pauses in a hidden tab and resumes when it is visible', () => {
    let hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({width: 200, height: 250, top: 10, left: 10, right: 210, bottom: 260} as DOMRect);
    const {container} = render(<AsciiChristmasTree />);
    const video = container.querySelector('video')!;
    expect(video.play).toHaveBeenCalledTimes(1);
    hidden = true; act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(video.pause).toHaveBeenCalled();
    hidden = false; act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it('handles rejected autoplay without a retry loop', async () => {
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    play.mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
    render(<AsciiChristmasTree />);
    visible(true);
    await act(async () => {});
    visible(false); visible(true);
    expect(play).toHaveBeenCalledTimes(1);
  });
});
