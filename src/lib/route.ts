import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export type SheetName = 'lend' | 'quick' | 'unlock' | 'sent' | 'password' | 'mpin' | 'install' | 'news';
export type Route = {
  page: 'home' | 'person' | 'requests' | 'you';
  /** Person shown on the person page. */
  id?: string;
  /** Request to bring forward on Home, from a notification. */
  request?: string;
  sheet?: SheetName;
  sheetId?: string;
};

const SHEETS: SheetName[] = ['lend', 'quick', 'unlock', 'sent', 'password', 'mpin', 'install', 'news'];

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const [page, id] = path.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  const [sheet, sheetId] = query.split('=');
  return {
    page: page === 'you' || page === 'requests' || (page === 'person' && id) ? page : 'home',
    ...(page === 'person' && id ? { id } : {}),
    ...(page === 'request' && id ? { request: id } : {}),
    ...(SHEETS.includes(sheet as SheetName)
      ? { sheet: sheet as SheetName, ...(sheetId ? { sheetId: decodeURIComponent(sheetId) } : {}) }
      : {}),
  };
}

export function formatRoute(route: Route) {
  const path = route.page === 'person'
    ? `/person/${encodeURIComponent(route.id || '')}`
    : route.page === 'you' || route.page === 'requests'
      ? `/${route.page}`
      : route.request
        ? `/request/${encodeURIComponent(route.request)}`
        : '/';
  const sheet = route.sheet ? `?${route.sheet}${route.sheetId ? `=${encodeURIComponent(route.sheetId)}` : ''}` : '';
  return `#${path}${sheet}`;
}

const depth = () => Number(history.state?.depth || 0);
const samePage = (a: Route, b: Route) => a.page === b.page && a.id === b.id;

/**
 * Every page and sheet lives in the URL, so the browser or phone Back button
 * closes what is on top instead of leaving the app.
 */
export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  const current = useRef(route);
  const homeScroll = useRef(0);

  const show = useCallback((next: Route, animate = true) => {
    const from = current.current;
    current.current = next;
    if (samePage(from, next)) {
      setRoute(next);
      return;
    }
    if (from.page === 'home') homeScroll.current = window.scrollY;
    const change = () => {
      flushSync(() => setRoute(next));
      window.scrollTo(0, next.page === 'home' && !next.request ? homeScroll.current : 0);
    };
    if (!animate || !('startViewTransition' in document) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      change();
      return;
    }
    document.documentElement.dataset.direction = next.page === 'home' ? 'back' : 'forward';
    const transition = document.startViewTransition(change);
    // A second navigation simply replaces the animation that is still running.
    transition.ready.catch(() => undefined);
    transition.finished.catch(() => undefined);
  }, []);

  useEffect(() => {
    history.scrollRestoration = 'manual';
    // A back swipe already moved the page. Doing it again would look like a stutter.
    const restore = (event: PopStateEvent) => show(parseRoute(location.hash), !event.hasUAVisualTransition);
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [show]);

  const go = useCallback((next: Route) => {
    if (current.current.request && !samePage(current.current, next)) {
      // The highlighted request did its job. Coming back should be plain Home.
      history.replaceState(history.state, '', formatRoute({ page: 'home' }));
    }
    history.pushState({ depth: depth() + 1 }, '', formatRoute(next));
    show(next);
  }, [show]);

  const replace = useCallback((next: Route) => {
    history.replaceState(history.state, '', formatRoute(next));
    show(next);
  }, [show]);

  const back = useCallback(() => {
    if (depth() > 0) {
      history.back();
      return;
    }
    // Opened straight from a link: there is no app history to go back to.
    const { page, id, sheet } = current.current;
    replace(sheet ? { page, id } : { page: 'home' });
  }, [replace]);

  return { route, go, back, replace };
}
