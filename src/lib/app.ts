import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Bootstrap } from '../types';
import { listQueuedPayments, QUEUE_CHANGED_EVENT, type QueuedPayment } from './offlineQueue';
import type { Route } from './route';

export type Tone = 'ok' | 'error';
export type Action = { path: string; method?: string; body?: unknown; done?: string };

export type AppContext = {
  data: Bootstrap;
  online: boolean;
  route: Route;
  queue: QueuedPayment[];
  go(next: Route): void;
  back(): void;
  replace(next: Route): void;
  onData(next: Bootstrap): void;
  notify(message: string, tone?: Tone): void;
  /** Sends a change, updates the screen, and reports failures. */
  run(action: Action): Promise<boolean>;
  /** Same as run, but asks for the MPIN first when it was not entered lately. */
  runUnlocked(action: Action): Promise<void>;
  signOut(): Promise<void>;
};

const Context = createContext<AppContext | null>(null);
export const AppProvider = Context.Provider;

export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error('useApp must be used inside AppProvider.');
  return value;
}

/** Lends written offline that have not reached the server yet. */
export function useQueue(userId: string) {
  const [items, setItems] = useState<QueuedPayment[]>([]);
  const refresh = useCallback(() => {
    void listQueuedPayments(userId).then(setItems).catch(() => setItems([]));
  }, [userId]);
  useEffect(() => {
    refresh();
    window.addEventListener(QUEUE_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(QUEUE_CHANGED_EVENT, refresh);
  }, [refresh]);
  return items;
}
