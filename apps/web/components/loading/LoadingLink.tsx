'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { forwardRef, useCallback, useRef, type ComponentProps } from 'react';
import { isStorefrontPath } from '@/lib/navTransition';
import { navigationTarget, useLoadingNavigation } from './PageLoadingProvider';

const PREFETCH_TTL_MS = 30_000;
const MAX_PREFETCH_ENTRIES = 64;
const prefetchCache = new Map<string, number>();

export function __resetPrefetchCacheForTests() {
  prefetchCache.clear();
}

function resolveHrefString(href: ComponentProps<typeof Link>['href']): string | null {
  if (typeof href === 'string') return href;
  if (!href || typeof href !== 'object') return null;
  const pathname = href.pathname ?? '';
  if (!pathname) return null;
  let search = '';
  if (typeof href.search === 'string') {
    search = href.search;
  } else if (href.query && typeof href.query === 'object') {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(href.query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== undefined && item !== null) params.append(key, String(item));
        }
      } else {
        params.append(key, String(value));
      }
    }
    const serialized = params.toString();
    search = serialized ? `?${serialized}` : '';
  } else if (typeof href.query === 'string' && href.query) {
    search = href.query.startsWith('?') ? href.query : `?${href.query}`;
  }
  const hash = typeof href.hash === 'string' && href.hash
    ? (href.hash.startsWith('#') ? href.hash : `#${href.hash}`)
    : '';
  if (href.protocol || href.host || href.hostname) {
    const proto = href.protocol ? (href.protocol.endsWith(':') ? href.protocol : `${href.protocol}:`) : '';
    const host = href.host ?? (href.hostname ? `${href.hostname}${href.port ? `:${href.port}` : ''}` : '');
    if (host) return `${proto}//${host}${pathname}${search}${hash}`;
    if (proto) return `${proto}${pathname}${search}${hash}`;
  }
  return `${pathname}${search}${hash}`;
}

function prefetchWithCache(target: string, router: ReturnType<typeof useRouter>) {
  if (typeof router?.prefetch !== 'function') return;
  const now = Date.now();
  const cachedAt = prefetchCache.get(target);
  if (cachedAt !== undefined && now - cachedAt < PREFETCH_TTL_MS) {
    return;
  }
  if (cachedAt !== undefined) {
    prefetchCache.delete(target);
  }
  if (prefetchCache.size >= MAX_PREFETCH_ENTRIES) {
    const oldestKey = prefetchCache.keys().next().value;
    if (oldestKey !== undefined) {
      prefetchCache.delete(oldestKey);
    }
  }
  prefetchCache.set(target, now);
  try {
    router.prefetch(target);
  } catch {
    // Prefetch is best-effort and must not interrupt pointer or focus events.
  }
}

const TrackedLoadingLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof Link>>(function TrackedLoadingLink(
  { children, href, prefetch, download, target: linkTarget, replace, scroll, onNavigate, onPointerEnter, onFocus, ...props },
  forwardedRef,
) {
  const navigate = useLoadingNavigation();
  const router = useRouter();
  const anchor = useRef<HTMLAnchorElement | null>(null);
  const ref = useCallback((element: HTMLAnchorElement | null) => {
    anchor.current = element;
    if (typeof forwardedRef === 'function') return forwardedRef(element);
    if (forwardedRef) forwardedRef.current = element;
  }, [forwardedRef]);
  const triggerPrefetch = useCallback(() => {
    if (prefetch === false || download || (linkTarget && linkTarget !== '_self') || typeof window === 'undefined') {
      return;
    }
    const rawHref = resolveHrefString(href) ?? anchor.current?.href;
    if (!rawHref) return;
    const target = navigationTarget(rawHref);
    if (!target || !isStorefrontPath(target)) return;
    prefetchWithCache(target, router);
  }, [download, href, linkTarget, prefetch, router]);
  return <Link
    {...props}
    href={href}
    prefetch={prefetch}
    download={download}
    target={linkTarget}
    replace={replace}
    scroll={scroll}
    ref={ref}
    onPointerEnter={(event) => {
      onPointerEnter?.(event);
      triggerPrefetch();
    }}
    onFocus={(event) => {
      onFocus?.(event);
      triggerPrefetch();
    }}
    onNavigate={(event) => {
      let canceled = false;
      onNavigate?.({ preventDefault() { canceled = true; event.preventDefault(); } });
      if (canceled || !navigate || !anchor.current) return;
      const resolvedHref = anchor.current.href;
      const target = navigationTarget(resolvedHref);
      if (!target) return;
      event.preventDefault();
      navigate(() => router[replace ? 'replace' : 'push'](resolvedHref, { scroll }), target);
    }}
  >{children}</Link>;
});

const LoadingLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof Link>>(function LoadingLink(props, ref) {
  const navigate = useLoadingNavigation();
  return navigate ? <TrackedLoadingLink {...props} ref={ref} /> : <Link {...props} ref={ref} />;
});

export default LoadingLink;
