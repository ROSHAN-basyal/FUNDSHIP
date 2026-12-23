import type { Bootstrap, User } from '../types';
import { isWebKit } from './browser';

const TOKEN_KEY = 'sajilo_token';
const SIGNED_IN_KEY = 'fundship_signed_in';
const SESSION_EXPIRY_KEY = 'fundship_session_expires_at';
const SIGNED_OUT_KEY = 'fundship_signed_out';
const SNAPSHOT_KEY = 'fundship_last_verified_snapshot';
const API_ROOT = import.meta.env.VITE_API_URL || '/api';

/**
 * The browser session is an HTTP-only cookie. TOKEN_KEY only exists on devices
 * that signed in before that change; it is exchanged on the first request.
 */
export const session = {
  get: () => localStorage.getItem(TOKEN_KEY),
  exists: () => {
    const expiry = Number(localStorage.getItem(SESSION_EXPIRY_KEY) || 0);
    if (expiry && expiry <= Date.now()) return false;
    return localStorage.getItem(SIGNED_IN_KEY) === '1' || Boolean(localStorage.getItem(TOKEN_KEY));
  },
  /**
   * Safari forgets everything a site saved after a week without a visit, but
   * keeps the sign-in cookie. Then only the server knows. Someone who signed
   * out here is never signed in again this way.
   */
  mayBeForgotten: () => isWebKit && !session.exists() && !localStorage.getItem(SIGNED_OUT_KEY),
  /** Signing out did not reach the server, so its cookie still works. */
  endedOffline: () => localStorage.getItem(SIGNED_OUT_KEY) === 'offline',
  start: (expiresAt?: string) => {
    localStorage.removeItem(SIGNED_OUT_KEY);
    localStorage.setItem(SIGNED_IN_KEY, '1');
    localStorage.setItem(SESSION_EXPIRY_KEY, String(expiresAt ? Date.parse(expiresAt) : Date.now() + 30 * 24 * 60 * 60 * 1000));
    localStorage.removeItem(TOKEN_KEY);
  },
  /** Every use restarts the 30 days on the server. This keeps up with it. */
  extend: (ends: number) => {
    const known = Number(localStorage.getItem(SESSION_EXPIRY_KEY) || 0);
    if (ends > known + 60_000 && localStorage.getItem(SIGNED_IN_KEY) === '1') localStorage.setItem(SESSION_EXPIRY_KEY, String(ends));
  },
  markRemembered: () => {
    localStorage.setItem(SIGNED_IN_KEY, '1');
    // A verified response means the server has upgraded any legacy bearer
    // session to an HTTP-only cookie.
    localStorage.removeItem(TOKEN_KEY);
  },
  clear: (offline = false) => {
    localStorage.setItem(SIGNED_OUT_KEY, offline ? 'offline' : 'yes');
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SIGNED_IN_KEY);
    localStorage.removeItem(SESSION_EXPIRY_KEY);
    localStorage.removeItem(SNAPSHOT_KEY);
  },
};

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly network: boolean) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Bump when the saved snapshot changes shape, so old ones are refreshed. */
const SNAPSHOT_FORMAT = 2;

export function cachedBootstrap(): Bootstrap | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || 'null');
    if (!parsed?.user) return null;
    if (parsed.format === SNAPSHOT_FORMAT) return parsed as Bootstrap;
    return {
      ...parsed,
      revision: 0,
      connectionRequests: (parsed.connectionRequests || []).filter((item: { outgoing: boolean }) => !item.outgoing)
        .map((item: { requester: User }) => ({ ...item, person: item.requester })),
    } as Bootstrap;
  } catch {
    localStorage.removeItem(SNAPSHOT_KEY);
    return null;
  }
}

export function rememberBootstrap(data: Bootstrap) {
  session.markRemembered();
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ ...data, format: SNAPSHOT_FORMAT }));
  } catch {
    // Storage can be full or blocked. The app still works, just not offline.
  }
  return data;
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_ROOT}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(session.get() ? { Authorization: `Bearer ${session.get()}` } : {}),
      ...options.headers,
    },
  }).catch(() => {
    throw new ApiError('Can’t reach Fundship. Check your connection.', 0, true);
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(body.error || 'Something went wrong.', response.status, false);
  session.extend(Number(response.headers.get('X-Fundship-Session-Ends') || 0));
  return body;
}

export async function login(credentialId: string, password: string) {
  const data = await request<{ token: string; expiresAt: string; user: User }>('/auth/login', {
    method: 'POST', body: JSON.stringify({ credentialId, password }),
  });
  session.start(data.expiresAt);
  return data;
}

export const getBootstrap = () => request<Bootstrap>('/bootstrap');

export type SyncResponse =
  | { changed: false; revision: number }
  | { changed: true; revision: number; snapshot: Bootstrap };

export const getSync = (after: number) => request<SyncResponse>(`/sync?after=${Math.max(0, after)}`);

export const mutate = async (
  path: string,
  { method = 'POST', body, headers }: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
) => request<Bootstrap>(path, {
  method,
  headers,
  body: body === undefined ? undefined : JSON.stringify(body),
});

let unlocked: { value: string; expiresAt: number } | undefined;

/** Proof of a recent MPIN entry. Kept in memory only, so a reload asks again. */
export const unlock = {
  headers: () => (unlocked && unlocked.expiresAt > Date.now() + 5_000
    ? { 'X-Fundship-Unlock': unlocked.value }
    : undefined),
  with: async (mpin: string) => {
    const result = await request<{ unlock: string; unlockExpiresAt: string }>('/auth/verify-mpin', {
      method: 'POST',
      body: JSON.stringify({ mpin }),
    });
    unlocked = { value: result.unlock, expiresAt: Date.parse(result.unlockExpiresAt) };
  },
  clear: () => { unlocked = undefined; },
};
