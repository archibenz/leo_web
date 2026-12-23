'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { resolveNavDirection, shouldUseViewTransition } from '@/lib/navTransition';
import { PageLoadingController } from './page-loading-controller';
import './page-loading.css';

const VT_CAP_MS = 420;
const DIRECTION_CLEAR_MS = 520;

type ViewTransitionLike = {
  finished?: Promise<void>;
  skipTransition?: () => void;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

function getStartViewTransition(): ((updateCallback: () => void | Promise<void>) => ViewTransitionLike) | null {
  if (typeof document === 'undefined') return null;
  const doc = document as DocumentWithViewTransition;
  return typeof doc.startViewTransition === 'function' ? doc.startViewTransition.bind(doc) : null;
}

function canStartViewTransition(fromRoute: string, targetRoute: string | null): boolean {
  if (!targetRoute || typeof document === 'undefined') return false;
  if (!('startViewTransition' in document) || typeof (document as DocumentWithViewTransition).startViewTransition !== 'function') {
    return false;
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  if (document.documentElement.dataset.drawerOpen === '1') return false;
  return shouldUseViewTransition(fromRoute, targetRoute);
}

const LoadingContext = createContext<PageLoadingController | null>(null);
const NavigationContext = createContext<((action: () => void, target: string | null) => void) | null>(null);
export const useLoadingController = () => useContext(LoadingContext);
export const useLoadingNavigation = () => useContext(NavigationContext);

export function browserRoute() {
  const search = new URLSearchParams(window.location.search).toString();
  return `${window.location.pathname}${search ? `?${search}` : ''}`;
}

export function navigationTarget(href: string) {
  const destination = new URL(href, window.location.href);
  if (destination.origin !== window.location.origin || !['http:', 'https:'].includes(destination.protocol)) return null;
  const search = destination.searchParams.toString();
  const route = `${destination.pathname}${search ? `?${search}` : ''}`;
  return route === browserRoute() ? null : route;
}

function LoadingIndicator({ controller }: { controller: PageLoadingController }) {
  const t = useTranslations('common');
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => {
    if (snapshot.phase === 'idle') return;
    const timer = window.setTimeout(() => {
      if (snapshot.phase === 'loading') controller.abort(snapshot.id);
      else controller.reset(snapshot.id);
    }, snapshot.phase === 'loading' ? 45_000 : 250);
    return () => window.clearTimeout(timer);
  }, [controller, snapshot.id, snapshot.phase]);

  if (snapshot.phase === 'idle') return null;
  return <div key={snapshot.id} data-page-loading="" data-state={snapshot.phase} role="status" aria-live="polite" aria-hidden={snapshot.phase !== 'loading'} className="page-loading"><span aria-hidden="true" className="page-loading__spinner" /><span>{t('loading')}</span></div>;
}

export function PageLoadingProvider({ children }: { children: ReactNode }) {
  const [controller] = useState(() => new PageLoadingController());
  const [pending, startTransition] = useTransition();
  const operation = useRef<number | null>(null);
  const activeTransitionSeqRef = useRef(0);
  const directionTimerRef = useRef<number | null>(null);
  const pendingWaitCleanupRef = useRef<(() => void) | null>(null);
  const activeVtRef = useRef<ViewTransitionLike | null>(null);

  const clearDirectionTimer = useCallback(() => {
    if (directionTimerRef.current !== null) {
      window.clearTimeout(directionTimerRef.current);
      directionTimerRef.current = null;
    }
  }, []);

  const cancelPendingWait = useCallback(() => {
    const prevVt = activeVtRef.current;
    activeVtRef.current = null;
    try { prevVt?.skipTransition?.(); } catch { /* ignore transition skip errors */ }
    const cleanup = pendingWaitCleanupRef.current;
    pendingWaitCleanupRef.current = null;
    cleanup?.();
  }, []);

  const scheduleDirectionClear = useCallback((seq: number) => {
    clearDirectionTimer();
    directionTimerRef.current = window.setTimeout(() => {
      directionTimerRef.current = null;
      if (activeTransitionSeqRef.current === seq && typeof document !== 'undefined') {
        delete document.documentElement.dataset.navDirection;
      }
    }, DIRECTION_CLEAR_MS);
  }, [clearDirectionTimer]);

  const armDirectionClearOnCommit = useCallback((seq: number, id: number) => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    const cleanup = () => {
      if (!active) return;
      active = false;
      unsubscribe?.();
      unsubscribe = null;
      if (pendingWaitCleanupRef.current === cleanup) {
        pendingWaitCleanupRef.current = null;
      }
    };
    const checkCommit = () => {
      if (!active) return;
      if (activeTransitionSeqRef.current !== seq) {
        cleanup();
        return;
      }
      const snap = controller.getSnapshot();
      if (snap.id > id || (snap.id === id && snap.phase !== 'loading')) {
        cleanup();
        scheduleDirectionClear(seq);
      }
    };
    pendingWaitCleanupRef.current = cleanup;
    unsubscribe = controller.subscribe(checkCommit);
    checkCommit();
  }, [controller, scheduleDirectionClear]);

  const navigate = useCallback((action: () => void, target: string | null) => {
    const fromRoute = browserRoute();
    const direction = target ? resolveNavDirection(fromRoute, target) : 'fade';
    const seq = ++activeTransitionSeqRef.current;
    cancelPendingWait();
    clearDirectionTimer();
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.navDirection = direction;
    }

    const id = controller.begin(fromRoute, target);
    operation.current = id;

    const runAction = () => {
      startTransition(() => {
        try { action(); }
        catch (error) { controller.abort(id); throw error; }
      });
    };

    if (!canStartViewTransition(fromRoute, target)) {
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.vtActive;
      }
      scheduleDirectionClear(seq);
      armDirectionClearOnCommit(seq, id);
      runAction();
      return;
    }

    const startVT = getStartViewTransition();
    if (!startVT) {
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.vtActive;
      }
      scheduleDirectionClear(seq);
      armDirectionClearOnCommit(seq, id);
      runAction();
      return;
    }

    document.documentElement.dataset.vtActive = '1';
    let vt: ViewTransitionLike | undefined;
    let callbackCalled = false;
    let capSkipped = false;

    const runWithWait = () => new Promise<void>((resolve) => {
      if (activeTransitionSeqRef.current !== seq) {
        resolve();
        return;
      }

      let settled = false;
      let capTimer: number | null = null;
      let unsubscribe: (() => void) | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (capTimer !== null) {
          window.clearTimeout(capTimer);
          capTimer = null;
        }
        unsubscribe?.();
        unsubscribe = null;
        if (pendingWaitCleanupRef.current === finish) {
          pendingWaitCleanupRef.current = null;
        }
        resolve();
      };

      const checkController = () => {
        const snap = controller.getSnapshot();
        if (snap.id > id || (snap.id === id && snap.phase !== 'loading')) {
          finish();
        }
      };

      pendingWaitCleanupRef.current = finish;
      unsubscribe = controller.subscribe(checkController);
      capTimer = window.setTimeout(() => {
        capTimer = null;
        capSkipped = true;
        if (activeVtRef.current === vt) activeVtRef.current = null;
        try { vt?.skipTransition?.(); } catch { /* ignore transition skip errors */ }
        if (activeTransitionSeqRef.current === seq) {
          if (typeof document !== 'undefined') {
            delete document.documentElement.dataset.vtActive;
          }
          scheduleDirectionClear(seq);
        }
        finish();
      }, VT_CAP_MS);

      runAction();
      checkController();
    });

    try {
      vt = startVT(() => {
        callbackCalled = true;
        return runWithWait();
      });
    } catch {
      if (activeTransitionSeqRef.current === seq) activeVtRef.current = null;
      cancelPendingWait();
      if (activeTransitionSeqRef.current === seq && typeof document !== 'undefined') {
        delete document.documentElement.dataset.vtActive;
      }
      if (!callbackCalled) runAction();
      if (activeTransitionSeqRef.current === seq) {
        scheduleDirectionClear(seq);
        armDirectionClearOnCommit(seq, id);
      }
      return;
    }

    if (activeTransitionSeqRef.current !== seq) {
      try { vt?.skipTransition?.(); } catch { /* ignore transition skip errors */ }
      return;
    }
    activeVtRef.current = vt ?? null;

    const cleanupVt = () => {
      if (activeVtRef.current === vt) activeVtRef.current = null;
      if (activeTransitionSeqRef.current !== seq) return;
      if (capSkipped) {
        if (typeof document !== 'undefined') {
          delete document.documentElement.dataset.vtActive;
        }
        return;
      }
      clearDirectionTimer();
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.vtActive;
        delete document.documentElement.dataset.navDirection;
      }
    };

    if (vt?.finished && typeof vt.finished.then === 'function') {
      vt.finished.then(cleanupVt, cleanupVt);
    } else {
      scheduleDirectionClear(seq);
    }
  }, [armDirectionClearOnCommit, cancelPendingWait, clearDirectionTimer, controller, scheduleDirectionClear]);

  useEffect(() => {
    if (!pending && operation.current !== null) controller.transitionSettled(operation.current);
  }, [controller, pending]);

  useEffect(() => {
    let lastRoute = browserRoute();
    const onPopState = () => {
      const target = browserRoute();
      if (lastRoute !== target) {
        const seq = ++activeTransitionSeqRef.current;
        cancelPendingWait();
        clearDirectionTimer();
        if (typeof document !== 'undefined') {
          delete document.documentElement.dataset.vtActive;
          document.documentElement.dataset.navDirection = resolveNavDirection(lastRoute, target, { isPopState: true });
        }
        scheduleDirectionClear(seq);
        const id = controller.begin(lastRoute, target);
        armDirectionClearOnCommit(seq, id);
      }
      lastRoute = target;
    };
    const updateRoute = () => { lastRoute = browserRoute(); };
    const unsubscribe = controller.subscribe(updateRoute);
    window.addEventListener('popstate', onPopState);
    return () => { unsubscribe(); window.removeEventListener('popstate', onPopState); };
  }, [armDirectionClearOnCommit, cancelPendingWait, clearDirectionTimer, controller, scheduleDirectionClear]);

  useEffect(() => {
    return () => {
      activeTransitionSeqRef.current += 1;
      cancelPendingWait();
      clearDirectionTimer();
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.vtActive;
        delete document.documentElement.dataset.navDirection;
      }
    };
  }, [cancelPendingWait, clearDirectionTimer]);

  return <LoadingContext.Provider value={controller}><NavigationContext.Provider value={navigate}><LoadingIndicator controller={controller} />{children}</NavigationContext.Provider></LoadingContext.Provider>;
}

export function PageContentReady({ children }: { children?: ReactNode }) {
  const controller = useLoadingController();
  const operation = controller?.getSnapshot().id;
  useLayoutEffect(() => {
    if (controller && operation !== undefined) controller.commit(operation, browserRoute());
    // A URL-only update can still contain the old server children.
  }, [controller, children]); // eslint-disable-line react-hooks/exhaustive-deps
  return children;
}

export function usePageLoading(pending: boolean) {
  const controller = useLoadingController();
  useLayoutEffect(() => {
    if (pending && controller) return controller.block(browserRoute());
  });
}

export function PageLoadingError() {
  const controller = useLoadingController();
  useLayoutEffect(() => { if (controller) controller.abort(controller.getSnapshot().id); }, [controller]);
  return null;
}
