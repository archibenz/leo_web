'use client';

import {useEffect, useRef} from 'react';

function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (navigator as Navigator & {connection?: {saveData?: boolean}}).connection?.saveData === true;
}

function isEffectivelyVisible(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none') return false;
    if (style.visibility && style.visibility !== 'visible') return false;
    if (style.opacity !== '' && Number(style.opacity) < 0.99) return false;
  }
  return true;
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
    let visibilityTimerId: ReturnType<typeof setTimeout> | null = null;
    let visibilityObserver: MutationObserver | null = null;
    let loadListenerAttached = false;

    const isBlocked = () => motion.matches || isSaveDataEnabled();
    const clearVisibilityWait = () => {
      if (visibilityTimerId !== null) {
        clearTimeout(visibilityTimerId);
        visibilityTimerId = null;
      }
      if (visibilityObserver) {
        visibilityObserver.disconnect();
        visibilityObserver = null;
      }
    };
    const scheduleVisibilityWait = () => {
      if (disposed || visibilityTimerId !== null) return;
      if (typeof MutationObserver !== 'undefined') {
        visibilityObserver = new MutationObserver(() => {
          if (isEffectivelyVisible(video)) updatePlayback();
        });
        for (let node: HTMLElement | null = video; node; node = node.parentElement) {
          visibilityObserver.observe(node, {attributes: true, attributeFilter: ['style', 'class', 'hidden']});
        }
        if (document.head) {
          visibilityObserver.observe(document.head, {childList: true, subtree: true});
        }
      }
      visibilityTimerId = setTimeout(() => {
        visibilityTimerId = null;
        updatePlayback();
      }, 50);
    };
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
        clearVisibilityWait();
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
          clearVisibilityWait();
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
      // Ancestor display:none / visibility:hidden / opacity:0 (without .page-enter)
      // must hold playback at time=0 until the hero is actually visible.
      if (!isEffectivelyVisible(video)) {
        video.pause();
        clearVisibilityWait();
        scheduleVisibilityWait();
        return;
      }
      clearVisibilityWait();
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
          if (!canPlay()) {
            video.pause();
          } else if (!isEffectivelyVisible(video)) {
            video.pause();
            clearVisibilityWait();
            scheduleVisibilityWait();
          }
        }).catch((error) => {
          pendingPlay = false;
          // A pause may reject after the next visibility event requested play.
          if (error?.name === 'AbortError' && resumeRequested && canPlay() && isEffectivelyVisible(video)) updatePlayback();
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
      clearVisibilityWait();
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
