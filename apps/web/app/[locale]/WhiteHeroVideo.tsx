'use client';

import {useEffect, useRef} from 'react';

function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData === true;
}

export default function WhiteHeroVideo({source, desktopSource}: {
  source: string;
  desktopSource: string;
  nonce?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const selected = window.matchMedia('(min-width: 1024px)').matches ? desktopSource : source;
    let visible = false;
    let disposed = false;
    let readyToLoad = false;
    let revealing = false;
    let revealed = false;
    let pendingPlay = false;
    let resumeRequested = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;
    let loadListenerAttached = false;

    const isBlocked = () => motion.matches || isSaveDataEnabled();
    const prepare = () => {
      if (disposed || isBlocked()) return;
      video.preload = 'auto';
      // Avoid reassigning the same source, which restarts the request.
      if (video.getAttribute('src') !== selected) {
        video.src = selected;
        video.load();
      }
    };
    const canPlay = () =>
      !disposed && readyToLoad && visible && !isBlocked() && !revealing && document.visibilityState === 'visible';
    const updatePlayback = () => {
      if (!canPlay()) {
        video.pause();
        return;
      }
      // IntersectionObserver reports geometry, including during an opacity fade.
      if (!revealed) {
        const page = video.closest('.page-enter');
        const animations = page?.getAnimations?.().filter((animation) =>
          'animationName' in animation
          && typeof animation.animationName === 'string'
          && animation.animationName.startsWith('pageEnter')
          && animation.playState !== 'finished',
        ) ?? [];
        if (animations.length) {
          revealing = true;
          void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
            revealing = false;
            revealed = true;
            updatePlayback();
          });
          return;
        }
        revealed = true;
      }
      prepare();
      if (video.paused) {
        if (pendingPlay) {
          resumeRequested = true;
          return;
        }
        resumeRequested = false;
        const playback = video.play();
        pendingPlay = !!playback;
        void playback?.then(() => {
          pendingPlay = false;
          if (!canPlay()) video.pause();
        }).catch((error) => {
          pendingPlay = false;
          // A pause may reject after the next visibility event requested play.
          if (error?.name === 'AbortError' && resumeRequested && canPlay()) updatePlayback();
        });
      }
    };
    function clearScheduledLoad() {
      if (loadListenerAttached) {
        window.removeEventListener('load', triggerDeferredLoad);
        loadListenerAttached = false;
      }
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
    function triggerDeferredLoad() {
      if (readyToLoad || disposed) return;
      readyToLoad = true;
      clearScheduledLoad();
      prepare();
      if (visible) updatePlayback();
    }

    if (document.readyState !== 'complete') {
      loadListenerAttached = true;
      window.addEventListener('load', triggerDeferredLoad, {once: true});
      timerId = setTimeout(triggerDeferredLoad, 400);
    } else if (typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(triggerDeferredLoad);
    } else {
      timerId = setTimeout(triggerDeferredLoad, 0);
    }

    const observer = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.15);
      updatePlayback();
    }, {threshold: [0, 0.15]});
    observer.observe(video);
    document.addEventListener('visibilitychange', updatePlayback);
    motion.addEventListener('change', updatePlayback);
    return () => {
      disposed = true;
      clearScheduledLoad();
      observer.disconnect();
      document.removeEventListener('visibilitychange', updatePlayback);
      motion.removeEventListener('change', updatePlayback);
      video.pause();
    };
  }, [source, desktopSource]);

  return (
    <video
      id="wv-hero-video"
      ref={ref}
      suppressHydrationWarning
      muted
      loop
      playsInline
      preload="none"
      className="absolute inset-0 h-full w-full object-cover object-[50%_22%]"
    />
  );
}
