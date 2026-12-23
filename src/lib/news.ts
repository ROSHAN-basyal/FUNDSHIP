import { useEffect, useSyncExternalStore } from 'react';

/** What `public/whats-new.json` says about the newest version. */
export type News = {
  version: string;
  title: string;
  notes: string[];
  /** This page still runs the version before it. */
  outdated: boolean;
};

const SEEN = 'fundship-news-seen';
const EVERY_MS = 15 * 60 * 1000;
const running = document.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src');
/** Someone new has nothing to catch up on. */
const usedBefore = Boolean(localStorage.getItem('fundship_last_verified_snapshot'));

let news: News | undefined;
let checkedAt = 0;
const listeners = new Set<() => void>();

function set(next: News | undefined) {
  news = next;
  for (const listener of listeners) listener();
}

async function check() {
  if (!navigator.onLine || document.visibilityState !== 'visible' || Date.now() - checkedAt < EVERY_MS) return;
  checkedAt = Date.now();
  try {
    const [page, latest] = await Promise.all([
      fetch('/', { cache: 'no-store' }).then((response) => response.text()),
      fetch('/whats-new.json', { cache: 'no-store' }).then((response) => response.json() as Promise<News>),
    ]);
    if (!latest.version || !Array.isArray(latest.notes)) return;
    const seen = localStorage.getItem(SEEN);
    if (seen === latest.version) return;
    if (seen === null && !usedBefore) localStorage.setItem(SEEN, latest.version);
    else set({ ...latest, outdated: Boolean(running && !page.includes(running)) });
  } catch { /* No connection, or nothing published. The next check tries again. */ }
}

export function newsSeen() {
  if (news) localStorage.setItem(SEEN, news.version);
  set(undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useNews() {
  useEffect(() => {
    const look = () => void check();
    look();
    document.addEventListener('visibilitychange', look);
    const timer = window.setInterval(look, EVERY_MS);
    return () => {
      document.removeEventListener('visibilitychange', look);
      clearInterval(timer);
    };
  }, []);
  return useSyncExternalStore(subscribe, () => news);
}
