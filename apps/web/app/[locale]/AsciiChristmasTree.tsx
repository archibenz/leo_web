'use client';

import {useEffect, useRef} from 'react';
import styles from './GiveawayBanner.module.css';

// Scene derived from alenpaulvarghese's ASCII Christmas Tree, revision f99dd4206120c0038ff77182d2cae358f16715b8.
// https://gist.github.com/alenpaulvarghese/92aa3c5566a7c6bf92592c8c2d645298
const POSTER = '/images/white/gist-christmas-tree-compact.jpg';
const PLACEHOLDER = 'data:image/webp;base64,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';
const VIDEO = '/videos/white/gist-christmas-tree-compact.mp4';
let savedVideo: HTMLVideoElement | null = null;

export default function AsciiChristmasTree() {
  const holderRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    // Keep the same paused player and its buffered data between dialog mounts.
    // A concurrent instance receives its own player instead of stealing it.
    const video = savedVideo && !savedVideo.parentElement ? savedVideo : document.createElement('video');
    if (!savedVideo) savedVideo = video;
    video.muted = true; video.loop = true; video.playsInline = true;
    video.setAttribute('aria-hidden', 'true');
    video.poster = POSTER;
    video.className = styles.tree;
    video.style.position = 'absolute'; video.style.inset = '0';
    const canvas = document.createElement('canvas');
    canvas.width = 200; canvas.height = 280; canvas.className = styles.tree;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.position = 'absolute'; canvas.style.inset = '0';
    canvas.style.opacity = '0'; canvas.style.transition = 'opacity 200ms ease';
    video.style.opacity = '1'; video.style.visibility = 'hidden';
    holder.appendChild(video);
    holder.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const strips: HTMLImageElement[] = [];
    let raf = 0, fallbackTimer = 0, elapsed = 0, last = 0, frame = -1;
    let loading = false, failed = false, handoff = false, finished = video.readyState >= 2 && video.currentTime > 0, destroyed = false;
    const loadStrip = (index: number) => {
      if (index >= 7 || destroyed || motion.matches || !active || loading || failed || finished) return;
      loading = true;
      const img = new Image();
      img.onload = () => { loading = false; if (destroyed) return; strips[index] = img; loadStrip(index + 1); };
      img.onerror = () => { loading = false; failed = true; };
      img.src = `/images/white/gist-christmas-tree-intro-0${index + 1}.webp`;
    };
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const rect = holder.getBoundingClientRect();
    let visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0
      && rect.top < window.innerHeight && rect.left < window.innerWidth;
    let active = false;
    let blocked = false;
    let generation = 0;
    let pendingSeek: (() => void) | null = null;
    let pendingReady: (() => void) | null = null;
    let videoFrame = 0;
    const clearHandoff = () => {
      if (pendingSeek) video.removeEventListener('seeked', pendingSeek);
      if (pendingReady) { video.removeEventListener('canplay', pendingReady); video.removeEventListener('playing', pendingReady); video.removeEventListener('seeked', pendingReady); }
      pendingSeek = null; pendingReady = null;
      if (videoFrame && 'cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(videoFrame);
      videoFrame = 0; clearTimeout(fallbackTimer);
    };
    const stop = () => { generation++; active = false; handoff = false; clearHandoff(); video.pause(); video.preload = 'none'; cancelAnimationFrame(raf); last = 0; };
    const tick = (now: number) => {
      if (!active || finished) return;
      if (last && frame >= 0 && !handoff) elapsed += Math.min(now - last, 200);
      last = now;
      const next = Math.min(41, Math.floor(elapsed * 6 / 1000));
      if (strips[Math.floor(next / 6)] && next !== frame && ctx) {
        ctx.drawImage(strips[Math.floor(next / 6)], (next % 6) * 200, 0, 200, 280, 0, 0, 200, 280);
        frame = next;
        if (canvas.style.opacity === '0') {
          canvas.style.transition = 'none'; canvas.style.opacity = '1';
          video.style.visibility = 'visible';
          requestAnimationFrame(() => { if (active && !motion.matches) canvas.style.transition = 'opacity 200ms ease'; });
        }
      } else if (!strips[Math.floor(next / 6)]) elapsed = (Math.max(0, frame) + .01) * 1000 / 6;
      if (frame < 0 && video.currentTime > .15 && !video.paused && video.readyState >= 3) { finished = true; video.style.visibility = 'visible'; return; }
      const target = frame / 6;
      const buffered = frame >= 0 && Array.from({length: video.buffered.length}, (_, i) => i)
        .some(i => video.buffered.start(i) <= target && video.buffered.end(i) >= target + .15);
      if (buffered && video.currentTime > .15 && !video.paused && !video.seeking && video.readyState >= 3 && !handoff && !blocked) {
        handoff = true;
        const attempt = generation;
        video.pause();
        const onSeeked = () => {
          pendingSeek = null;
          if (!active || attempt !== generation) return;
          const reveal = () => {
            if (!active || attempt !== generation) return;
            clearHandoff();
            finished = true; canvas.style.opacity = '0';
          };
          const denied = () => { if (active && attempt === generation) { clearHandoff(); blocked = true; handoff = false; } };
          try {
            void video.play()?.then(() => {
              if (!active || attempt !== generation) return;
              const fallback = () => {
                if (!active || attempt !== generation || video.readyState < 2 || video.seeking || video.paused) return;
                requestAnimationFrame(() => requestAnimationFrame(() => {
                  if (video.readyState >= 2 && !video.seeking && !video.paused) reveal();
                }));
              };
              pendingReady = fallback;
              video.addEventListener('canplay', fallback);
              video.addEventListener('playing', fallback);
              video.addEventListener('seeked', fallback);
              if ('requestVideoFrameCallback' in video) videoFrame = video.requestVideoFrameCallback(reveal);
              fallbackTimer = window.setTimeout(fallback, 700);
            }).catch(denied);
          } catch { denied(); }
        };
        pendingSeek = onSeeked;
        video.addEventListener('seeked', onSeeked, {once: true});
        video.currentTime = target;
      }
      raf = requestAnimationFrame(tick);
    };
    const sync = () => {
      if (!visible || document.hidden || motion.matches) {
        stop();
        if (motion.matches) {
          canvas.style.transition = 'none';
          canvas.style.opacity = '0';
          video.style.visibility = 'hidden';
          if (video.hasAttribute('src')) { video.removeAttribute('src'); video.load(); }
          finished = false; frame = -1; elapsed = 0;
        }
        return;
      }
      if (active || blocked) return;
      canvas.style.transition = 'opacity 200ms ease';
      if (finished) video.style.visibility = 'visible';
      video.preload = 'auto';
      if (!video.getAttribute('src')) video.src = VIDEO;
      active = true;
      if (ctx && !finished) loadStrip(strips.length);
      const attempt = ++generation;
      const denied = () => { if (attempt === generation) { active = false; blocked = true; } };
      try { void video.play()?.catch(denied); } catch { denied(); }
      if (!finished) raf = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    observer.observe(holder);
    document.addEventListener('visibilitychange', sync);
    motion.addEventListener('change', sync);
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motion.removeEventListener('change', sync);
      stop();
      destroyed = true; canvas.remove();
      video.remove();
    };
  }, []);
  return <div ref={holderRef} style={{position: 'relative', width: '100%', height: '100%'}}>
    {/* Static first paint remains visible even before the player is attached. */}
    {/* eslint-disable-next-line @next/next/no-img-element -- local poster is also used by the native video element. */}
    <img src={POSTER} aria-hidden="true" alt="" className={styles.tree} style={{position: 'absolute', inset: 0, backgroundImage: `url(${PLACEHOLDER})`, backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat'}} />
  </div>;
}
