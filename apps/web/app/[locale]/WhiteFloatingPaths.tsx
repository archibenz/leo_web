'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import {INK} from './wv-palette';
import {SITE_THEME_EVENT} from '../../lib/theme/siteTheme';

// Плавающие линии на странице входа (блок auth-5). Геометрия кривых взята из
// блока дословно. Вместо CSS-анимации stroke-dashoffset + opacity на десятках
// SVG-<path> (которая в Chrome/Chromium на macOS с Skia Graphite/Metal срывала
// тайлы композитора всей страницы) движение рисуется на одном <canvas> с тем же
// viewBox 696×316. На SSR, при prefers-reduced-motion, на узких экранах и при
// недоступном 2D-контексте остаётся статичный <svg>.

const COUNT = 36;
const VIEW_W = 696;
const VIEW_H = 316;
const FRAME_MS = 33;

interface PathSpec {
  id: number;
  d: string;
  p0x: number;
  p0y: number;
  c2x: number;
  c2y: number;
  p1x: number;
  p1y: number;
  c3x: number;
  c3y: number;
  p2x: number;
  p2y: number;
  length: number;
  opacity: number;
  width: number;
  duration: number;
  delay: number;
}

function cubicLength(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  steps = 24,
): number {
  let len = 0;
  let px = x0;
  let py = y0;
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const u = 1 - t;
    const nx = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
    const ny = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
    len += Math.hypot(nx - px, ny - py);
    px = nx;
    py = ny;
  }
  return len;
}

function buildPaths(position: number): PathSpec[] {
  return Array.from({length: COUNT}, (_, i) => {
    const p0x = -(380 - i * 5 * position);
    const p0y = -(189 + i * 6);
    const c2x = -(312 - i * 5 * position);
    const c2y = 216 - i * 6;
    const p1x = 152 - i * 5 * position;
    const p1y = 343 - i * 6;
    const c3x = 616 - i * 5 * position;
    const c3y = 470 - i * 6;
    const p2x = 684 - i * 5 * position;
    const p2y = 875 - i * 6;
    const d = `M${p0x} ${p0y}C${p0x} ${p0y} ${c2x} ${c2y} ${p1x} ${p1y}C${c3x} ${c3y} ${p2x} ${p2y} ${p2x} ${p2y}`;
    const length =
      cubicLength(p0x, p0y, p0x, p0y, c2x, c2y, p1x, p1y) +
      cubicLength(p1x, p1y, c3x, c3y, p2x, p2y, p2x, p2y);

    return {
      id: i,
      d,
      p0x,
      p0y,
      c2x,
      c2y,
      p1x,
      p1y,
      c3x,
      c3y,
      p2x,
      p2y,
      length,
      opacity: 0.12 + i * 0.022,
      width: 0.5 + i * 0.03,
      duration: 20 + (i % 11),
      delay: -(i * 0.9),
    };
  });
}

export default function WhiteFloatingPaths({position}: {position: number}) {
  const paths = useMemo(() => buildPaths(position), [position]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasActive, setCanvasActive] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const desktopMq = window.matchMedia('(min-width: 1024px)');
    const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');

    let ctx: CanvasRenderingContext2D | null = null;
    let rafId = 0;
    let inView = true;
    let lastDraw = -FRAME_MS;
    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let path2ds: Path2D[] | null = null;
    const readStroke = () => window.getComputedStyle(wrap).getPropertyValue('--wv-ink').trim() || '#1c1714';
    let strokeColor = readStroke();

    const shouldRun = () => desktopMq.matches && !reduceMq.matches;

    const ensureContext = () => {
      if (ctx) return ctx;
      try {
        ctx = canvas.getContext('2d');
      } catch {
        ctx = null;
      }
      if (ctx && typeof Path2D !== 'undefined' && !path2ds) {
        path2ds = paths.map((p) => new Path2D(p.d));
      }
      return ctx;
    };

    const syncSize = () => {
      const rect = wrap.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextW <= 0 || nextH <= 0) return false;
      if (nextW !== cssW || nextH !== cssH || nextDpr !== dpr) {
        cssW = nextW;
        cssH = nextH;
        dpr = nextDpr;
        canvas.width = Math.max(1, Math.round(cssW * dpr));
        canvas.height = Math.max(1, Math.round(cssH * dpr));
      }
      return true;
    };

    const draw = (nowMs: number) => {
      const c = ensureContext();
      if (!c || !syncSize()) return;

      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, canvas.width, canvas.height);

      const scale = Math.min(cssW / VIEW_W, cssH / VIEW_H);
      const offsetX = (cssW - VIEW_W * scale) / 2;
      const offsetY = (cssH - VIEW_H * scale) / 2;
      c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
      c.strokeStyle = strokeColor;
      c.lineCap = 'butt';

      const nowSec = nowMs * 0.001;
      for (let i = 0; i < paths.length; i++) {
        const p = paths[i];
        const raw = (nowSec - p.delay) % p.duration;
        const progress = (raw < 0 ? raw + p.duration : raw) / p.duration;
        const wave = progress < 0.5 ? 0.3 + progress * 0.6 : 0.6 - (progress - 0.5) * 0.6;
        c.globalAlpha = p.opacity * wave;
        c.lineWidth = p.width;
        c.setLineDash([p.length * 0.8, p.length * 0.2]);
        c.lineDashOffset = -progress * p.length;
        if (path2ds) {
          c.stroke(path2ds[i]);
        } else {
          c.beginPath();
          c.moveTo(p.p0x, p.p0y);
          c.bezierCurveTo(p.p0x, p.p0y, p.c2x, p.c2y, p.p1x, p.p1y);
          c.bezierCurveTo(p.c3x, p.c3y, p.p2x, p.p2y, p.p2x, p.p2y);
          c.stroke();
        }
      }
      c.setLineDash([]);
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (nowMs: number) => {
      rafId = 0;
      if (!shouldRun() || document.hidden || !inView) return;
      if (nowMs - lastDraw >= FRAME_MS) {
        lastDraw = nowMs;
        draw(nowMs);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const syncActive = () => {
      if (!shouldRun()) {
        stopLoop();
        setCanvasActive(false);
        return;
      }
      const c = ensureContext();
      if (!c) {
        stopLoop();
        setCanvasActive(false);
        return;
      }
      setCanvasActive(true);
      if (!document.hidden && inView) {
        lastDraw = -FRAME_MS;
        draw(performance.now());
        if (!rafId) rafId = window.requestAnimationFrame(tick);
      } else {
        stopLoop();
      }
    };

    const refreshStroke = () => {
      strokeColor = readStroke();
      if (shouldRun() && ensureContext() && !document.hidden && inView) draw(performance.now());
    };
    const onVisibility = () => syncActive();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (shouldRun() && ensureContext() && !document.hidden && inView) {
          draw(performance.now());
        }
      });
      ro.observe(wrap);
    }

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((entries) => {
        inView = entries[0]?.isIntersecting ?? true;
        syncActive();
      });
      io.observe(wrap);
    }

    const schemeMq = window.matchMedia('(prefers-color-scheme: dark)');
    const themeObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(refreshStroke)
      : null;
    themeObserver?.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'data-theme-time']});

    desktopMq.addEventListener('change', syncActive);
    reduceMq.addEventListener('change', syncActive);
    schemeMq.addEventListener?.('change', refreshStroke);
    window.addEventListener(SITE_THEME_EVENT, refreshStroke);
    document.addEventListener('visibilitychange', onVisibility);
    syncActive();

    return () => {
      stopLoop();
      ro?.disconnect();
      io?.disconnect();
      themeObserver?.disconnect();
      desktopMq.removeEventListener('change', syncActive);
      reduceMq.removeEventListener('change', syncActive);
      schemeMq.removeEventListener?.('change', refreshStroke);
      window.removeEventListener(SITE_THEME_EVENT, refreshStroke);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [paths]);

  return (
    <div ref={wrapRef} className="pointer-events-none absolute inset-0" aria-hidden="true">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={canvasActive ? 'absolute inset-0 h-full w-full' : 'hidden'}
      />
      <svg
        className={canvasActive ? 'hidden' : 'absolute inset-0 h-full w-full'}
        viewBox="0 0 696 316"
        fill="none"
        aria-hidden="true"
        focusable="false"
        style={{color: INK}}
      >
        {paths.map((path) => (
          <path
            className="wv-path"
            d={path.d}
            key={path.id}
            stroke="currentColor"
            strokeOpacity={path.opacity}
            strokeWidth={path.width}
          />
        ))}
      </svg>
    </div>
  );
}
