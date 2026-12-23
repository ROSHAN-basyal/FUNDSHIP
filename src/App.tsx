import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Home } from './components/Home';
import { InstallSteps } from './components/Install';
import { NewsSheet } from './components/News';
import { LendSheet } from './components/LendSheet';
import { Logo } from './components/Logo';
import { MpinSheet, PasswordSheet, SentSheet, UnlockSheet } from './components/OtherSheets';
import { PersonPage } from './components/Person';
import { RequestsPage } from './components/RequestsPage';
import { Sheet, usePresence } from './components/Sheet';
import { FirstMpin, FirstPassword, SignIn } from './components/SignIn';
import { TopBar } from './components/TopBar';
import { YouPage } from './components/You';
import { DownloadPage } from './components/DownloadPage';
import { ApiError, cachedBootstrap, getBootstrap, getSync, mutate, rememberBootstrap, request, session, unlock } from './lib/api';
import { AppProvider, useQueue, type Action, type AppContext, type Tone } from './lib/app';
import { sentAndWaiting, type Sent } from './lib/ledger';
import { useNews, type News } from './lib/news';
import { consumeBackgroundSyncCount, setActiveOfflineUser, syncQueuedPayments } from './lib/offlineQueue';
import { disableNotifications } from './lib/pwa';
import { parseRoute, useRoute } from './lib/route';
import type { Bootstrap } from './types';

const SYNC_MS = 6000;

type Toast = { id: number; message: string; tone: Tone };

function useToast() {
  const [toast, setToast] = useState<Toast>();
  const notify = useCallback((message: string, tone: Tone = 'ok') => {
    setToast({ id: Date.now() + Math.random(), message, tone });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), toast.tone === 'error' ? 6000 : 3600);
    return () => clearTimeout(timer);
  }, [toast]);
  return { toast, notify };
}

async function endSession(offline = false) {
  await setActiveOfflineUser(null).catch(() => undefined);
  unlock.clear();
  session.clear(offline);
  history.replaceState(null, '', '/');
  location.reload();
}

function Shell({ data, onData }: { data: Bootstrap; onData(next: Bootstrap): void }) {
  const { route, go, back, replace } = useRoute();
  const { toast, notify } = useToast();
  const [online, setOnline] = useState(navigator.onLine);
  const queue = useQueue(data.user.id);
  const latest = useRef(data);
  latest.current = data;
  const afterUnlock = useRef<Action>(undefined);
  const userId = data.user.id;

  const announceSynced = useCallback((count: number) => {
    if (count > 0) notify(count === 1 ? 'Back online. Your saved lend was sent.' : `Back online. ${count} saved lends were sent.`);
  }, [notify]);

  useEffect(() => {
    void setActiveOfflineUser(userId).catch(() => undefined);
    void consumeBackgroundSyncCount().then(announceSynced).catch(() => undefined);
    const receive = (event: MessageEvent) => {
      if (event.data?.type === 'FUNDSHIP_SYNCED') announceSynced(Number(event.data.count) || 1);
      if (event.data?.type === 'FUNDSHIP_OPEN') go(parseRoute(String(event.data.hash || '')));
    };
    navigator.serviceWorker?.addEventListener('message', receive);
    return () => navigator.serviceWorker?.removeEventListener('message', receive);
  }, [announceSynced, go, userId]);

  useEffect(() => {
    let running = false;
    const sync = async () => {
      if (!navigator.onLine || document.visibilityState !== 'visible' || running) return;
      running = true;
      try {
        const queued = await syncQueuedPayments(userId);
        if (queued.data) onData(queued.data);
        announceSynced(queued.synced);
        const result = await getSync(Math.max(latest.current.revision || 0, queued.data?.revision || 0));
        if (result.changed) onData(result.snapshot);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) await endSession();
      } finally {
        running = false;
      }
    };
    const connected = () => { setOnline(true); void sync(); };
    const disconnected = () => setOnline(false);
    const visible = () => void sync();
    window.addEventListener('online', connected);
    window.addEventListener('offline', disconnected);
    document.addEventListener('visibilitychange', visible);
    const timer = window.setInterval(() => void sync(), SYNC_MS);
    void sync();
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', connected);
      window.removeEventListener('offline', disconnected);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [announceSynced, onData, userId]);

  // A notification can point at a request that was answered somewhere else.
  const missing = route.request && !data.payments.incoming.some((item) => item.id === route.request);
  useEffect(() => {
    if (!missing || !online) return;
    const timer = window.setTimeout(() => {
      replace({ page: 'home' });
      notify('You already answered that one.');
    }, 4000);
    return () => clearTimeout(timer);
  }, [missing, notify, online, replace]);

  const run = useCallback(async ({ path, method, body, done }: Action) => {
    if (!navigator.onLine) {
      notify('You’re offline. Try again once you’re connected.', 'error');
      return false;
    }
    try {
      onData(await mutate(path, { method, body, headers: unlock.headers() }));
      if (done) notify(done);
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await endSession();
        return false;
      }
      notify(error instanceof Error ? error.message : 'Something went wrong. Try again.', 'error');
      return false;
    }
  }, [notify, onData]);

  const runUnlocked = useCallback(async (action: Action) => {
    if (!navigator.onLine || unlock.headers()) {
      await run(action);
      return;
    }
    afterUnlock.current = action;
    go({ ...route, sheet: 'unlock', sheetId: undefined });
  }, [go, route, run]);

  const signOut = useCallback(async () => {
    // Whoever uses this phone next should not get your notifications.
    await disableNotifications().catch(() => undefined);
    // Without a connection this device still signs out, and the server hears about it later.
    const offline = await request('/auth/logout', { method: 'POST' })
      .then(() => false, (error) => error instanceof ApiError && error.network);
    await endSession(offline);
  }, []);

  const app: AppContext = useMemo(() => ({
    data, online, route, queue, go, back, replace, onData, notify, run, runUnlocked, signOut,
  }), [data, online, route, queue, go, back, replace, onData, notify, run, runUnlocked, signOut]);

  const sent = useMemo(
    () => (route.sheet === 'sent' ? sentAndWaiting(data).find((entry) => entry.key === route.sheetId) : undefined),
    [data, route.sheet, route.sheetId],
  );
  const news = useNews();
  const openSheet = useMemo(() => {
    if ((route.sheet === 'lend' || route.sheet === 'quick') && data.connections.length === 0) return undefined;
    if (route.sheet === 'sent' && !sent) return undefined;
    if (route.sheet === 'unlock' && !afterUnlock.current) return undefined;
    if (route.sheet === 'news' && !news) return undefined;
    return route.sheet ? { name: route.sheet, id: route.sheetId, sent, news } : undefined;
  }, [data.connections.length, news, route.sheet, route.sheetId, sent]);
  const { shown, leaving } = usePresence<{ name: string; id?: string; sent?: Sent; news?: News }>(openSheet);
  // A reload or an answered request can leave a sheet in the URL with nothing to show.
  useEffect(() => {
    if (route.sheet && !openSheet) replace({ page: route.page, id: route.id });
  }, [openSheet, replace, route]);

  const titles: Record<string, string> = {
    lend: 'Lend',
    quick: 'Lend',
    unlock: 'Enter your MPIN',
    sent: shown?.sent?.purpose || '',
    password: 'Change password',
    mpin: 'Change MPIN',
    install: 'Put it on your Home Screen',
    news: 'What’s new',
  };

  return (
    <AppProvider value={app}>
      <TopBar />
      {route.page === 'person' ? <PersonPage key={route.id} id={route.id!} />
        : route.page === 'requests' ? <RequestsPage />
          : route.page === 'you' ? <YouPage />
            : <Home />}
      {shown && (
        <Sheet key={`${shown.name}${shown.id || ''}`} title={titles[shown.name]} leaving={leaving} onClose={back}>
          {(shown.name === 'lend' || shown.name === 'quick') && <LendSheet personId={shown.id} quick={shown.name === 'quick'} onDone={back} />}
          {shown.name === 'unlock' && (
            <UnlockSheet
              onUnlocked={() => {
                const action = afterUnlock.current;
                back();
                if (action) void run(action);
              }}
            />
          )}
          {shown.name === 'sent' && shown.sent && <SentSheet entry={shown.sent} onDone={back} />}
          {shown.name === 'password' && <PasswordSheet onDone={back} />}
          {shown.name === 'mpin' && <MpinSheet onDone={back} />}
          {shown.name === 'install' && <InstallSteps />}
          {shown.name === 'news' && shown.news && <NewsSheet news={shown.news} onDone={back} />}
        </Sheet>
      )}
      <div className="toast-region" role={toast?.tone === 'error' ? 'alert' : 'status'}>
        {toast && <div key={toast.id} className={`toast ${toast.tone}`}>{toast.message}</div>}
      </div>
    </AppProvider>
  );
}

function Fundship() {
  const initial = useMemo(() => (session.exists() ? cachedBootstrap() : null), []);
  const [data, setData] = useState<Bootstrap | null>(initial);
  const [forgotten] = useState(session.mayBeForgotten);
  const [loading, setLoading] = useState(forgotten || (session.exists() && !initial));
  const [error, setError] = useState('');
  // Kept in memory for the forced password change that follows a first sign-in.
  const typedPassword = useRef('');

  const accept = useCallback((next: Bootstrap) => {
    // A slow background sync must not undo a change that was just saved.
    setData((current) => {
      if (current && current.user.id === next.user.id && next.revision < current.revision) return current;
      return rememberBootstrap(next);
    });
  }, []);

  const load = useCallback(async () => {
    setError('');
    try {
      accept(await getBootstrap());
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) session.clear();
      setError(reason instanceof Error ? reason.message : 'Couldn’t load your account.');
    } finally {
      setLoading(false);
    }
  }, [accept]);

  useEffect(() => {
    if (session.exists() && !initial) void load();
  }, [initial, load]);

  useEffect(() => {
    if (session.endedOffline()) {
      const heard = () => { if (session.endedOffline()) session.clear(); };
      void request('/auth/logout', { method: 'POST' })
        .then(heard, (reason) => { if (reason instanceof ApiError && !reason.network) heard(); });
      return;
    }
    if (!forgotten) return;
    // New here, or forgotten by Safari. Nobody waits long for the answer.
    const patience = window.setTimeout(() => setLoading(false), 2500);
    void getBootstrap().then((next) => { if (!session.exists()) accept(next); }, () => undefined).finally(() => {
      clearTimeout(patience);
      setLoading(false);
    });
    return () => clearTimeout(patience);
  }, [accept, forgotten]);

  if (loading) return <div className="splash" role="status" aria-label="Loading"><Logo size={56} /></div>;
  if (!data && session.exists()) {
    return (
      <main className="entry">
        <Logo size={44} />
        <h1>Couldn’t open your account</h1>
        <p className="entry-note" role="alert">{error}</p>
        <button type="button" className="button" onClick={() => { setLoading(true); void load(); }}>Try again</button>
      </main>
    );
  }
  if (!data) {
    return (
      <SignIn
        key={error}
        message={error}
        onSignedIn={async (password) => {
          typedPassword.current = password;
          await load();
        }}
      />
    );
  }
  if (data.user.mustChangePassword) return <FirstPassword initialPassword={typedPassword.current} onDone={load} />;
  if (data.user.hasMpin === false) return <FirstMpin onDone={load} />;
  return <Shell data={data} onData={accept} />;
}

export default function App() {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/download' ? <DownloadPage /> : <Fundship />;
}
