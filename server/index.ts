import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { compare as compareSecret, hash as hashSecret } from 'bcryptjs';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import webpush from 'web-push';
import { androidPushConfigured, sendAndroidDataPush } from './android-push.js';
import { createDatabase, type AppDatabase } from './database.js';
import { initializeLocalDatabase } from './local-database.js';

type AuthedRequest = Request & {
  userId?: string;
  sessionToken?: string;
  mustChangePassword?: boolean;
  mustCreateMpin?: boolean;
  mpinHash?: string;
  browserSession?: boolean;
};

let database: AppDatabase | undefined;
const getDatabase = () => database ??= createDatabase();
const rawDb: AppDatabase = {
  get kind() { return getDatabase().kind; },
  all: (query, params) => getDatabase().all(query, params),
  get: (query, params) => getDatabase().get(query, params),
  run: (query, params) => getDatabase().run(query, params),
  exec: (query) => getDatabase().exec(query),
  transaction: (work) => getDatabase().transaction(work),
  close: () => getDatabase().close(),
};
type QueryMetrics = { count: number; durationMs: number };
const queryMetrics = new AsyncLocalStorage<QueryMetrics>();
async function measureQuery<T>(work: () => Promise<T>) {
  const started = process.hrtime.bigint();
  try {
    return await work();
  } finally {
    const metrics = queryMetrics.getStore();
    if (metrics) {
      metrics.count += 1;
      metrics.durationMs += Number(process.hrtime.bigint() - started) / 1_000_000;
    }
  }
}
function measuredDatabase(client: AppDatabase): AppDatabase {
  return {
    get kind() { return client.kind; },
    all: (query, params) => measureQuery(() => client.all(query, params)),
    get: (query, params) => measureQuery(() => client.get(query, params)),
    run: (query, params) => measureQuery(() => client.run(query, params)),
    exec: (query) => measureQuery(() => client.exec(query)),
    transaction: (work) => client.transaction((tx) => work(measuredDatabase(tx))),
    close: () => client.close(),
  };
}
const db = measuredDatabase(rawDb);
const app = express();
const legacyHash = (value: string) => createHash('sha256').update(value).digest('hex');
const asIso = (value: unknown) => value instanceof Date ? value.toISOString() : value;
const SESSION_COOKIE = 'fundship_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function cookieValue(req: Request, name: string) {
  const encodedName = encodeURIComponent(name);
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === encodedName) {
      try { return decodeURIComponent(value.join('=')); }
      catch { return undefined; }
    }
  }
  return undefined;
}

function setSessionCookie(res: Response, token: string) {
  const secure = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/api; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure ? '; Secure' : ''}`,
  );
}

function clearSessionCookie(res: Response) {
  const secure = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; Path=/api; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`,
  );
}

function clientMutationId(value: unknown) {
  const id = String(value || '').trim();
  if (!id) return randomUUID();
  return /^[a-zA-Z0-9][a-zA-Z0-9._:-]{7,127}$/.test(id) ? id : null;
}

let webPushConfigured = false;
function configureWebPush() {
  if (webPushConfigured) return true;
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return false;
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    webPushConfigured = true;
    return true;
  } catch {
    return false;
  }
}

type LendPush = { id: string; senderName: string; amount: number; purpose: string };

const formatAmount = (amount: number) => `रु ${new Intl.NumberFormat('en-IN').format(amount)}`;

async function sendRequestWebPush(userId: string, request: LendPush) {
  if (!configureWebPush()) return;
  // `poll_enabled` predates this notification type. It is the only on/off flag
  // on the table, so it now means "notifications enabled for this browser".
  const subscriptions = await db.all<any>(
    'SELECT id,endpoint,p256dh,auth FROM web_push_subscriptions WHERE poll_enabled=? AND user_id=?',
    [db.kind === 'postgres' ? true : 1, userId],
  );
  const message = JSON.stringify({
    title: `${request.senderName} lent you ${formatAmount(request.amount)}`,
    body: request.purpose,
    tag: `request:${request.id}`,
    data: { kind: 'request', requestId: request.id, url: `/#/request/${encodeURIComponent(request.id)}` },
  });
  await Promise.allSettled(subscriptions.map(async (item) => {
    try {
      await webpush.sendNotification({
        endpoint: item.endpoint,
        keys: { p256dh: item.p256dh, auth: item.auth },
      }, message, { TTL: 7 * 24 * 60 * 60, urgency: 'high' });
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        await db.run('DELETE FROM web_push_subscriptions WHERE id=?', [item.id]);
      }
    }
  }));
}

async function sendRequestAndroidPush(userId: string, request: LendPush) {
  await sendAndroidDataPush(db, [userId], {
    kind: 'payment_request',
    requestId: request.id,
    senderName: request.senderName,
    amount: request.amount,
    purpose: request.purpose,
  }, { collapseKey: `payment:${request.id}`, ttlSeconds: 7 * 24 * 60 * 60 });
}

async function pushRequest(userId: string, request: LendPush) {
  await Promise.all([
    sendRequestAndroidPush(userId, request),
    sendRequestWebPush(userId, request),
  ]);
}

async function verifySecret(value: string, stored: string | null | undefined) {
  if (!stored) return false;
  return stored.startsWith('$2')
    ? compareSecret(value, stored)
    : legacyHash(value) === stored;
}

async function createSecretHash(value: string) {
  return hashSecret(value, 12);
}

const UNLOCK_SECONDS = 5 * 60;
const UNLOCK_HEADER = 'x-fundship-unlock';

function unlockSignature(sessionToken: string, mpinHash: string, expiresAt: number) {
  return createHmac('sha256', mpinHash).update(`${sessionToken}:${expiresAt}`).digest();
}

/** Short-lived proof that the MPIN was just entered on this session. */
function createUnlock(sessionToken: string, mpinHash: string) {
  const expiresAt = Date.now() + UNLOCK_SECONDS * 1000;
  return {
    unlock: `${expiresAt}.${unlockSignature(sessionToken, mpinHash, expiresAt).toString('base64url')}`,
    unlockExpiresAt: new Date(expiresAt).toISOString(),
  };
}

function hasValidUnlock(req: AuthedRequest) {
  const [rawExpiry, rawSignature] = String(req.header(UNLOCK_HEADER) || '').split('.');
  const expiresAt = Number(rawExpiry);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || !rawSignature || !req.mpinHash) return false;
  const expected = unlockSignature(req.sessionToken!, req.mpinHash, expiresAt);
  const given = Buffer.from(rawSignature, 'base64url');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Confirming a debt needs the MPIN. Browsers must prove it here. The Android
 * app authenticates on the device (fingerprint, or MPIN through verify-mpin)
 * and identifies itself with a bearer token instead of the browser cookie.
 */
function requireUnlock(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.browserSession || hasValidUnlock(req)) {
    next();
    return;
  }
  res.status(403).json({ error: 'Enter your MPIN to confirm.', code: 'mpin_required' });
}

const MAX_AMOUNT = 99_999_999;
const MAX_PURPOSE_LENGTH = 140;
const MAX_PARTICIPANTS = 50;

function wholeAmount(value: unknown) {
  const amount = Math.round(Number(value));
  return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT ? amount : null;
}

function purposeError(purpose: string) {
  if (!purpose) return 'Say what it was for.';
  if (purpose.length > MAX_PURPOSE_LENGTH) return `Keep what it was for under ${MAX_PURPOSE_LENGTH} characters.`;
  return null;
}

function monthsAgo(months: number) {
  const threshold = new Date();
  threshold.setUTCMonth(threshold.getUTCMonth() - months);
  return threshold.toISOString();
}

function pair(userOne: string, userTwo: string) {
  return userOne < userTwo ? [userOne, userTwo] : [userTwo, userOne];
}

async function userRevision(userId: string, client: AppDatabase = db) {
  const row = await client.get<{ revision: number | string }>(
    'SELECT revision FROM user_sync_state WHERE user_id=?',
    [userId],
  );
  return Number(row?.revision || 0);
}

async function touchUsers(userIds: Iterable<string>, client: AppDatabase = db) {
  const ids = [...new Set([...userIds].filter(Boolean))];
  if (ids.length === 0) return;
  const updatedAt = new Date().toISOString();
  const values = ids.map(() => '(?,1,?)').join(',');
  await client.run(
    `INSERT INTO user_sync_state (user_id,revision,updated_at)
     VALUES ${values}
     ON CONFLICT(user_id) DO UPDATE SET
       revision=user_sync_state.revision+1,
       updated_at=excluded.updated_at`,
    ids.flatMap((userId) => [userId, updatedAt]),
  );
}

function parseList(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value ?? ''));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const publicUser = (row: any, details: 'public' | 'account' = 'public') => ({
  id: row.id,
  credentialId: row.credential_id,
  name: row.name,
  avatarColor: row.avatar_color,
  ...(details === 'account' ? {
    profilePhoto: row.profile_photo,
    mustChangePassword: Boolean(row.must_change_password),
    hasMpin: Boolean(row.mpin_hash),
    quickNotes: row.quick_notes == null ? null : parseList(row.quick_notes),
    onboardingStep: Boolean(row.must_change_password)
      ? 'change_password'
      : row.mpin_hash
        ? 'complete'
        : 'create_mpin',
  } : {}),
});

async function areConnected(userOne: string, userTwo: string) {
  if (userOne === userTwo) return true;
  const [userA, userB] = pair(userOne, userTwo);
  return Boolean(await db.get(
    "SELECT 1 FROM connections WHERE user_a=? AND user_b=? AND status='accepted'",
    [userA, userB],
  ));
}

async function connectedToAll(userId: string, targetIds: Iterable<string>) {
  const ids = [...new Set([...targetIds].filter((id) => id && id !== userId))];
  if (ids.length === 0) return true;
  const placeholders = ids.map(() => '?').join(',');
  const rows = await db.all<{ other_id: string }>(
    `SELECT CASE WHEN user_a=? THEN user_b ELSE user_a END other_id
     FROM connections
     WHERE status='accepted' AND (
       (user_a=? AND user_b IN (${placeholders}))
       OR (user_b=? AND user_a IN (${placeholders}))
     )`,
    [userId, userId, ...ids, userId, ...ids],
  );
  return new Set(rows.map((row) => row.other_id)).size === ids.length;
}

async function addNotification(
  userId: string,
  type: string,
  title: string,
  body: string,
  entityId: string,
  client: AppDatabase = db,
) {
  const result = await client.run(
    `INSERT INTO app_notifications
      (id,user_id,type,title,body,entity_id,created_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(user_id,type,entity_id) DO NOTHING`,
    [randomUUID(), userId, type, title, body, entityId, new Date().toISOString()],
  );
  if (result.changes) await touchUsers([userId], client);
}

let maintenanceCompletedAt = 0;
let maintenanceInFlight: Promise<void> | undefined;

async function runMaintenance() {
  if (Date.now() - maintenanceCompletedAt < 60_000) return;
  if (maintenanceInFlight) return maintenanceInFlight;
  maintenanceInFlight = (async () => {
    await db.transaction(async (tx) => {
      if (tx.kind === 'postgres') {
        // Groups, polls, and chat are gone from the product, but production
        // still holds their rows. The retention people were promised (10 days
        // of chat, 3 months of polls) keeps applying until those tables go.
        const pollThreshold = monthsAgo(3);
        await tx.run(
          'DELETE FROM messages WHERE created_at<?',
          [new Date(Date.now() - 10 * 86_400_000).toISOString()],
        );
        await tx.run(
          'DELETE FROM app_notifications WHERE entity_id IN (SELECT id FROM polls WHERE created_at<?)',
          [pollThreshold],
        );
        await tx.run(
          'DELETE FROM votes WHERE poll_id IN (SELECT id FROM polls WHERE created_at<?)',
          [pollThreshold],
        );
        await tx.run('DELETE FROM polls WHERE created_at<?', [pollThreshold]);
      }
      await tx.run(
        'DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at<=?',
        [new Date().toISOString()],
      );
      await tx.run(
        'DELETE FROM payment_mutations WHERE created_at<?',
        [new Date(Date.now() - 90 * 86_400_000).toISOString()],
      );
    });
    maintenanceCompletedAt = Date.now();
  })().finally(() => {
    maintenanceInFlight = undefined;
  });
  return maintenanceInFlight;
}

async function getBootstrap(userId: string, knownRevision?: number) {
  const [
    user,
    connectionRows,
    rawPayments,
    connectionRequestRows,
    notificationRows,
    revision,
  ] = await Promise.all([
    db.get<any>('SELECT * FROM users WHERE id=?', [userId]),
    db.all<any>(`SELECT
        c.user_a,c.user_b,c.requester_id,
        c.created_at connection_created_at,c.responded_at,
        u.id,u.credential_id,u.name,u.avatar_color
      FROM connections c JOIN users u
        ON u.id=CASE WHEN c.user_a=? THEN c.user_b ELSE c.user_a END
      WHERE (c.user_a=? OR c.user_b=?) AND c.status='accepted'
      ORDER BY u.name`, [userId, userId, userId]),
    db.all<any>(`SELECT p.*,
      payer.name payer_name,payer.avatar_color payer_color,
      payee.name payee_name,payee.avatar_color payee_color,
      initiator.name initiator_name
      FROM payment_requests p
      JOIN users payer ON payer.id=p.payer_id
      JOIN users payee ON payee.id=p.payee_id
      JOIN users initiator ON initiator.id=p.initiator_id
      WHERE p.payer_id=? OR p.payee_id=? OR p.initiator_id=?
      ORDER BY p.created_at DESC`, [userId, userId, userId]),
    db.all<any>(`SELECT c.*,
        u.id requester_user_id,u.credential_id,u.name,u.avatar_color,
        other.id other_id,other.credential_id other_credential_id,
        other.name other_name,other.avatar_color other_color
      FROM connections c
      JOIN users u ON u.id=c.requester_id
      JOIN users other ON other.id=CASE WHEN c.user_a=? THEN c.user_b ELSE c.user_a END
      WHERE (c.user_a=? OR c.user_b=?) AND c.status='pending'
      ORDER BY c.created_at DESC`, [userId, userId, userId]),
    db.all<any>(`SELECT * FROM app_notifications
      WHERE user_id=? AND cleared_at IS NULL
        AND type IN ('payment_request','connection_request','connection_accepted')
      ORDER BY created_at DESC`, [userId]),
    knownRevision === undefined ? userRevision(userId) : Promise.resolve(knownRevision),
  ]);

  const people = connectionRows.map((row) => publicUser(row));
  const payment = (item: any) => ({
    id: item.id,
    initiatorId: item.initiator_id,
    initiatorName: item.initiator_name,
    payerId: item.payer_id,
    payerName: item.payer_name,
    payerColor: item.payer_color,
    payeeId: item.payee_id,
    payeeName: item.payee_name,
    payeeColor: item.payee_color,
    amount: Number(item.amount),
    purpose: item.purpose,
    note: item.note,
    kind: item.kind,
    splitId: item.split_id,
    splitCount: item.split_count === null ? null : Number(item.split_count),
    totalAmount: item.total_amount === null ? null : Number(item.total_amount),
    splitMode: item.split_mode,
    splitBreakdown: parseList(item.split_breakdown_json),
    status: item.status,
    createdAt: asIso(item.created_at),
    verifiedAt: asIso(item.verified_at),
    discardedAt: asIso(item.discarded_at),
  });

  const incoming = rawPayments
    .filter((item) => item.payer_id === userId && item.status === 'pending')
    .map(payment);
  // One entry per person. A split used to be collapsed to its first person,
  // which hid everyone else who still had to confirm.
  const outgoing = rawPayments
    .filter((item) => item.initiator_id === userId && item.status === 'pending')
    .map(payment);

  const balances = new Map<string, { personId: string; name: string; avatarColor: string; amount: number }>();
  for (const item of rawPayments.filter((row) =>
    ['verified', 'discarded'].includes(row.status) && row.payer_id !== row.payee_id)) {
    if (item.payer_id !== userId && item.payee_id !== userId) continue;
    const otherId = item.payer_id === userId ? item.payee_id : item.payer_id;
    const otherName = item.payer_id === userId ? item.payee_name : item.payer_name;
    const otherColor = item.payer_id === userId ? item.payee_color : item.payer_color;
    const delta = item.status === 'verified'
      ? (item.payee_id === userId ? Number(item.amount) : -Number(item.amount))
      : 0;
    const current = balances.get(otherId) || {
      personId: otherId,
      name: otherName,
      avatarColor: otherColor,
      amount: 0,
    };
    current.amount += delta;
    balances.set(otherId, current);
  }
  const ledger = [...balances.values()]
    .filter((item) => item.amount !== 0)
    .sort((first, second) => Math.abs(second.amount) - Math.abs(first.amount));
  const owedToYou = ledger.reduce((sum, item) => sum + Math.max(0, item.amount), 0);
  const youOwe = ledger.reduce((sum, item) => sum + Math.max(0, -item.amount), 0);

  const transactions = rawPayments
    .filter((item) => ['verified', 'discarded'].includes(item.status)
      && (item.payer_id === userId || item.payee_id === userId))
    .map(payment);
  const connections = connectionRows.map((item) => ({
      id: item.id,
      credentialId: item.credential_id,
      name: item.name,
      avatarColor: item.avatar_color,
      connectedAt: asIso(item.responded_at || item.connection_created_at),
    }));
  const connectionRequests = connectionRequestRows.map((item) => ({
      id: `${item.user_a}:${item.user_b}`,
      requester: {
        id: item.requester_user_id,
        credentialId: item.credential_id,
        name: item.name,
        avatarColor: item.avatar_color,
      },
      person: {
        id: item.other_id,
        credentialId: item.other_credential_id,
        name: item.other_name,
        avatarColor: item.other_color,
      },
      outgoing: item.requester_id === userId,
      createdAt: asIso(item.created_at),
    }));
  const notifications = notificationRows.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      body: item.body,
      entityId: item.entity_id,
      read: Boolean(item.read_at),
      nativeDelivered: Boolean(item.native_delivered_at),
      createdAt: asIso(item.created_at),
      canClear: true,
    }));

  return {
    revision,
    user: publicUser(user, 'account'),
    people,
    payments: {
      incoming,
      outgoing,
      hasUnseenIncoming: rawPayments.some((item) =>
        item.payer_id === userId && item.status === 'pending' && !item.payer_seen_at),
    },
    transactions,
    ledger,
    totals: { owedToYou, youOwe },
    connections,
    connectionRequests,
    notifications,
    // Android builds up to 2.3 read these arrays without a fallback.
    groups: [],
    groupInvites: [],
    calendarChoices: [],
  };
}

let initialization: Promise<void> | undefined;

function ensureReady() {
  if (!initialization) {
    initialization = initializeLocalDatabase(db)
      .catch((error) => {
        initialization = undefined;
        throw error;
      });
  }
  return initialization;
}

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '3mb' }));
app.use((req, res, next) => {
  const started = process.hrtime.bigint();
  const metrics: QueryMetrics = { count: 0, durationMs: 0 };
  const originalJson = res.json.bind(res);
  (res as any).json = (body: unknown) => {
    if (!res.headersSent) {
      const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
      if (!res.hasHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Server-Timing',
        `app;dur=${durationMs.toFixed(1)}, db;dur=${metrics.durationMs.toFixed(1)};desc="${metrics.count} queries"`,
      );
      res.setHeader('X-Fundship-DB-Queries', String(metrics.count));
      res.setHeader('X-Fundship-Request-Path', req.path);
    }
    return originalJson(body);
  };
  queryMetrics.run(metrics, next);
});
app.use(async (_req, _res, next) => {
  try {
    await ensureReady();
    next();
  } catch (error) {
    next(error);
  }
});

/** Using the app restarts the 30 days, written down at most once a day. Returns when the sign-in ends. */
async function keepSignedIn(token: string, expiresAt: unknown) {
  const ends = new Date(expiresAt as string | Date).getTime();
  const full = Date.now() + SESSION_MAX_AGE_SECONDS * 1000;
  if (full - ends < 24 * 60 * 60 * 1000) return { ends, renewed: false };
  await db.run('UPDATE sessions SET expires_at=? WHERE token=?', [new Date(full).toISOString(), token]);
  return { ends: full, renewed: true };
}

async function auth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const token = req.header('authorization')?.replace(/^Bearer\s+/i, '')
      || cookieValue(req, SESSION_COOKIE);
    if (!token) {
      res.status(401).json({ error: 'Please sign in.' });
      return;
    }
    const session = await db.get<{
      user_id: string; expires_at: unknown; must_change_password: boolean | number; mpin_hash: string | null;
    }>(
      `SELECT s.user_id, s.expires_at, u.must_change_password, u.mpin_hash
       FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token = ? AND (s.expires_at IS NULL OR s.expires_at > ?)`,
      [token, new Date().toISOString()],
    );
    if (!session) {
      res.status(401).json({ error: 'Your session has expired.' });
      return;
    }
    req.userId = session.user_id;
    req.sessionToken = token;
    req.mpinHash = session.mpin_hash || undefined;
    req.browserSession = Boolean(cookieValue(req, SESSION_COOKIE));
    if (req.header('authorization') && !req.browserSession) {
      // Transparently upgrade older browser sessions that were stored in
      // localStorage. Native Android continues to use the bearer token.
      setSessionCookie(res, token);
    }
    if (session.expires_at) {
      const { ends, renewed } = await keepSignedIn(token, session.expires_at);
      res.setHeader('X-Fundship-Session-Ends', String(ends));
      if (renewed && req.browserSession) setSessionCookie(res, token);
    }
    req.mustChangePassword = Boolean(session.must_change_password);
    req.mustCreateMpin = !session.mpin_hash;
    if (
      req.mustChangePassword
      && req.path !== '/api/bootstrap'
      && req.path !== '/api/auth/change-password'
      && req.path !== '/api/auth/logout'
    ) {
      res.status(428).json({ error: 'Change your initial password before continuing.' });
      return;
    }
    if (
      !req.mustChangePassword
      &&
      req.mustCreateMpin
      && req.path !== '/api/bootstrap'
      && req.path !== '/api/auth/set-mpin'
      && req.path !== '/api/auth/logout'
    ) {
      res.status(428).json({ error: 'Create your MPIN before continuing.' });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}

app.get('/api/health', (_req, res) => {
  let databaseRegion: string | undefined;
  try {
    const hostname = new URL(process.env.DATABASE_URL || '').hostname;
    databaseRegion = hostname.match(/aws-\d+-([^.]+)\.pooler\.supabase\.com$/)?.[1];
  } catch {
    // A malformed URL is reported by database initialization; health exposes no secret.
  }
  res.json({
    ok: true,
    database: db.kind,
    databaseRegion: databaseRegion || null,
    functionRegion: process.env.VERCEL_REGION || null,
    androidPushConfigured: androidPushConfigured(),
  });
});

app.get('/api/app-update', async (req, res) => {
  const platform = String(req.query.platform || '').trim().toLowerCase();
  const rawVersionCode = String(req.query.versionCode || '').trim();
  const currentVersionCode = Number(rawVersionCode);
  if (
    platform !== 'android'
    || !/^[1-9]\d{0,9}$/.test(rawVersionCode)
    || !Number.isSafeInteger(currentVersionCode)
    || currentVersionCode > 2_100_000_000
  ) {
    res.status(400).json({ error: 'A valid Android version code is required.' });
    return;
  }
  const release = await db.get<any>(
    `SELECT platform,version_code,version_name,priority,minimum_supported_version_code,
            apk_url,sha256,file_size_bytes,title,message,release_notes,released_at
     FROM app_releases
     WHERE platform=? AND active=? AND released_at<=?
     ORDER BY version_code DESC
     LIMIT 1`,
    [platform, db.kind === 'postgres' ? true : 1, new Date().toISOString()],
  );
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  if (!release) {
    res.json({
      platform,
      currentVersionCode,
      updateAvailable: false,
      mandatory: false,
    });
    return;
  }
  const latestVersionCode = Number(release.version_code);
  const updateAvailable = latestVersionCode > currentVersionCode;
  const mandatory = updateAvailable && (
    release.priority === 'mandatory'
    || currentVersionCode < Number(release.minimum_supported_version_code)
  );
  res.json({
    platform,
    currentVersionCode,
    latestVersionCode,
    latestVersionName: release.version_name,
    updateAvailable,
    mandatory,
    priority: release.priority,
    minimumSupportedVersionCode: Number(release.minimum_supported_version_code),
    apkUrl: release.apk_url,
    sha256: release.sha256,
    fileSizeBytes: Number(release.file_size_bytes),
    title: release.title,
    message: release.message,
    releaseNotes: release.release_notes || '',
    releasedAt: asIso(release.released_at),
  });
});

app.get('/api/cron/maintenance', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const isProduction = Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production');
  if (isProduction && (!secret || req.header('authorization') !== `Bearer ${secret}`)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }
  await runMaintenance();
  res.json({ ok: true, completedAt: new Date().toISOString() });
});

app.post('/api/auth/login', async (req, res) => {
  const { credentialId, password } = req.body ?? {};
  const user = await db.get<any>(
    'SELECT * FROM users WHERE lower(credential_id) = lower(?)',
    [String(credentialId || '')],
  );
  if (!user || !await verifySecret(String(password || ''), user.password_hash)) {
    res.status(401).json({ error: 'That ID or password does not match.' });
    return;
  }
  if (!String(user.password_hash).startsWith('$2')) {
    await db.run(
      'UPDATE users SET password_hash=? WHERE id=?',
      [await createSecretHash(String(password)), user.id],
    );
  }
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();
  await db.run(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [token, user.id, new Date().toISOString(), expiresAt],
  );
  setSessionCookie(res, token);
  res.json({ token, expiresAt, user: publicUser(user) });
});

app.post('/api/auth/change-password', auth, async (req: AuthedRequest, res) => {
  const { oldPassword, newPassword } = req.body ?? {};
  const user = await db.get<any>('SELECT * FROM users WHERE id = ?', [req.userId!]);
  if (!await verifySecret(String(oldPassword || ''), user.password_hash)) {
    res.status(403).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (String(newPassword || '').length < 8) {
    res.status(400).json({ error: 'Use at least 8 characters.' });
    return;
  }
  if (await verifySecret(String(newPassword), user.password_hash)) {
    res.status(400).json({ error: 'Your new password must be different from the initial password.' });
    return;
  }
  await db.run(
    'UPDATE users SET password_hash = ?, must_change_password = (1 = 0) WHERE id = ?',
    [await createSecretHash(String(newPassword)), req.userId!],
  );
  await touchUsers([req.userId!]);
  res.json({ ok: true });
});

app.post('/api/auth/logout', auth, async (req: AuthedRequest, res) => {
  await db.run('DELETE FROM sessions WHERE token=? AND user_id=?', [
    req.sessionToken!,
    req.userId!,
  ]);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/android/push/register', auth, async (req: AuthedRequest, res) => {
  const token = String(req.body?.token || '').trim();
  const deviceId = String(req.body?.deviceId || '').trim();
  const appVersion = String(req.body?.appVersion || '').trim().slice(0, 80);
  if (token.length < 32 || token.length > 4096) {
    res.status(400).json({ error: 'The Android push token is invalid.' });
    return;
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{7,127}$/.test(deviceId)) {
    res.status(400).json({ error: 'The Android device identifier is invalid.' });
    return;
  }
  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.run(
      'DELETE FROM android_push_tokens WHERE token=? OR (user_id=? AND device_id=?)',
      [token, req.userId!, deviceId],
    );
    await tx.run(
      `INSERT INTO android_push_tokens
        (token,user_id,session_token,device_id,app_version,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?)`,
      [token, req.userId!, req.sessionToken!, deviceId, appVersion || null, now, now],
    );
  });
  res.json({ ok: true, configured: androidPushConfigured() });
});

app.post('/api/auth/verify-mpin', auth, async (req: AuthedRequest, res) => {
  const user = await db.get<any>('SELECT mpin_hash FROM users WHERE id = ?', [req.userId!]);
  if (!await verifySecret(String(req.body?.mpin || ''), user?.mpin_hash)) {
    res.status(403).json({ error: 'That MPIN is not right.' });
    return;
  }
  let mpinHash = String(user.mpin_hash);
  if (!mpinHash.startsWith('$2')) {
    mpinHash = await createSecretHash(String(req.body.mpin));
    await db.run('UPDATE users SET mpin_hash=? WHERE id=?', [mpinHash, req.userId!]);
  }
  res.json({ ok: true, ...createUnlock(req.sessionToken!, mpinHash) });
});

app.post('/api/auth/set-mpin', auth, async (req: AuthedRequest, res) => {
  const newMpin = String(req.body?.newMpin || '');
  if (!/^\d{4}$/.test(newMpin)) {
    res.status(400).json({ error: 'MPIN must be exactly 4 digits.' });
    return;
  }
  const user = await db.get<any>('SELECT mpin_hash FROM users WHERE id=?', [req.userId!]);
  if (user?.mpin_hash) {
    res.status(409).json({ error: 'Your MPIN is already set. Use Change MPIN instead.' });
    return;
  }
  await db.run('UPDATE users SET mpin_hash=? WHERE id=?', [
    await createSecretHash(newMpin),
    req.userId!,
  ]);
  await touchUsers([req.userId!]);
  res.json({ ok: true });
});

app.post('/api/auth/change-mpin', auth, async (req: AuthedRequest, res) => {
  const { password, oldMpin, newMpin } = req.body ?? {};
  const user = await db.get<any>('SELECT * FROM users WHERE id=?', [req.userId!]);
  if (
    !await verifySecret(String(password || ''), user.password_hash)
    || !await verifySecret(String(oldMpin || ''), user.mpin_hash)
  ) {
    res.status(403).json({ error: 'Password or old MPIN is incorrect.' });
    return;
  }
  if (!/^\d{4}$/.test(String(newMpin || ''))) {
    res.status(400).json({ error: 'MPIN must be exactly 4 digits.' });
    return;
  }
  await db.run(
    'UPDATE users SET mpin_hash=? WHERE id=?',
    [await createSecretHash(String(newMpin)), req.userId!],
  );
  await touchUsers([req.userId!]);
  res.json({ ok: true });
});

app.post('/api/profile', auth, async (req: AuthedRequest, res) => {
  if (req.body?.quickNotes !== undefined) {
    const sent: unknown = req.body.quickNotes;
    if (!Array.isArray(sent) || sent.length > 4 || sent.some((note) => typeof note !== 'string' || note.length > 24)) {
      res.status(400).json({ error: 'Keep up to four quick notes of 24 letters each.' });
      return;
    }
    const notes = [...new Set(sent.map((note: string) => note.trim()).filter(Boolean))];
    await db.run('UPDATE users SET quick_notes=? WHERE id=?', [JSON.stringify(notes), req.userId!]);
    await touchUsers([req.userId!]);
  }
  if (req.body?.profilePhoto === undefined) {
    res.json(await getBootstrap(req.userId!));
    return;
  }
  const profilePhoto = String(req.body.profilePhoto || '');
  if (
    profilePhoto
    && (
      profilePhoto.length > 500_000
      || !/^data:image\/(?:jpeg|png|webp);base64,/i.test(profilePhoto)
    )
  ) {
    res.status(400).json({ error: 'Profile photo must be a small JPEG, PNG, or WebP image.' });
    return;
  }
  await db.run(
    'UPDATE users SET profile_photo=? WHERE id=?',
    [profilePhoto || null, req.userId!],
  );
  await touchUsers([req.userId!]);
  res.json(await getBootstrap(req.userId!));
});

app.get('/api/bootstrap', auth, async (req: AuthedRequest, res) => {
  res.json(await getBootstrap(req.userId!));
});

app.get('/api/push/config', auth, async (req: AuthedRequest, res) => {
  const supported = configureWebPush();
  const row = supported
    ? await db.get<{ count: number | string }>(
      'SELECT COUNT(*) count FROM web_push_subscriptions WHERE user_id=? AND poll_enabled=?',
      [req.userId!, db.kind === 'postgres' ? true : 1],
    )
    : undefined;
  res.json({
    supported,
    publicKey: supported ? process.env.VAPID_PUBLIC_KEY : null,
    subscribed: Number(row?.count || 0) > 0,
  });
});

app.post('/api/push/subscribe', auth, async (req: AuthedRequest, res) => {
  if (!configureWebPush()) {
    res.status(503).json({ error: 'Web push is not configured on this deployment.' });
    return;
  }
  const subscription = req.body?.subscription;
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const authKey = String(subscription?.keys?.auth || '').trim();
  if (
    !endpoint.startsWith('https://')
    || endpoint.length > 4096
    || !p256dh
    || p256dh.length > 512
    || !authKey
    || authKey.length > 256
  ) {
    res.status(400).json({ error: 'The browser returned an invalid push subscription.' });
    return;
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO web_push_subscriptions
      (id,user_id,endpoint,p256dh,auth,poll_enabled,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,
       poll_enabled=excluded.poll_enabled,updated_at=excluded.updated_at`,
    [
      randomUUID(),
      req.userId!,
      endpoint,
      p256dh,
      authKey,
      db.kind === 'postgres' ? true : 1,
      now,
      now,
    ],
  );
  res.status(201).json({ ok: true });
});

app.delete('/api/push/subscribe', auth, async (req: AuthedRequest, res) => {
  const endpoint = String(req.body?.endpoint || '').trim();
  if (!endpoint) {
    res.status(400).json({ error: 'A push subscription endpoint is required.' });
    return;
  }
  await db.run(
    'DELETE FROM web_push_subscriptions WHERE user_id=? AND endpoint=?',
    [req.userId!, endpoint],
  );
  res.json({ ok: true });
});

app.get('/api/sync', auth, async (req: AuthedRequest, res) => {
  const after = Math.max(0, Number.parseInt(String(req.query.after || '0'), 10) || 0);
  const revision = await userRevision(req.userId!);
  res.setHeader('X-Fundship-Revision', String(revision));
  if (revision <= after) {
    res.json({ changed: false, revision });
    return;
  }
  res.json({
    changed: true,
    revision,
    snapshot: await getBootstrap(req.userId!, revision),
  });
});

app.post('/api/payments/lend', auth, async (req: AuthedRequest, res) => {
  const { borrowerId } = req.body ?? {};
  const mutationId = clientMutationId(req.body?.clientRequestId);
  if (!mutationId) {
    res.status(400).json({ error: 'The request identifier is invalid.' });
    return;
  }
  const requestAmount = wholeAmount(req.body?.amount);
  const requestPurpose = String(req.body?.purpose || '').trim();
  const invalid = !borrowerId
    ? 'Choose who you lent to.'
    : !requestAmount
      ? `Enter an amount between ${formatAmount(1)} and ${formatAmount(MAX_AMOUNT)}.`
      : purposeError(requestPurpose);
  if (invalid || !requestAmount) {
    res.status(400).json({ error: invalid });
    return;
  }
  if (borrowerId === req.userId! || !await areConnected(req.userId!, String(borrowerId))) {
    res.status(403).json({ error: 'You can only lend to people you are connected to.' });
    return;
  }
  const sender = await db.get<any>('SELECT name FROM users WHERE id=?', [req.userId!]);
  let push: LendPush | undefined;
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.run(
      `INSERT INTO payment_mutations (user_id,client_request_id,kind,created_at)
       VALUES (?,?,'lend',?) ON CONFLICT(user_id,client_request_id) DO NOTHING`,
      [req.userId!, mutationId, new Date().toISOString()],
    );
    if (!claimed.changes) return false;
    const requestId = randomUUID();
    await tx.run(
      `INSERT INTO payment_requests
        (id, initiator_id, payer_id, payee_id, amount, purpose, note, kind, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'lend', 'pending', ?)`,
      [
        requestId,
        req.userId!,
        String(borrowerId),
        req.userId!,
        requestAmount,
        requestPurpose,
        null,
        new Date().toISOString(),
      ],
    );
    await addNotification(
      String(borrowerId),
      'payment_request',
      `${sender?.name || 'A connection'} lent you ${formatAmount(requestAmount)}`,
      requestPurpose,
      requestId,
      tx,
    );
    push = {
      id: requestId,
      senderName: String(sender?.name || 'A connection'),
      amount: requestAmount,
      purpose: requestPurpose,
    };
    await touchUsers([req.userId!, String(borrowerId)], tx);
    return true;
  });
  if (created && push) await pushRequest(String(borrowerId), push);
  res.status(created ? 201 : 200).json(await getBootstrap(req.userId!));
});

app.post('/api/payments/split', auth, async (req: AuthedRequest, res) => {
  const { participants, mode } = req.body ?? {};
  const mutationId = clientMutationId(req.body?.clientRequestId);
  if (!mutationId) {
    res.status(400).json({ error: 'The request identifier is invalid.' });
    return;
  }
  if (mode !== 'equal' && mode !== 'manual') {
    res.status(400).json({ error: 'Choose equal or custom amounts.' });
    return;
  }
  const entries = Array.isArray(participants) ? participants : [];
  const participantIds: string[] = entries.map((entry: any) => String(entry?.userId || ''));
  const total = wholeAmount(req.body?.totalAmount);
  const purpose = String(req.body?.purpose || '').trim();
  const invalid = !total
    ? `Enter an amount between ${formatAmount(1)} and ${formatAmount(MAX_AMOUNT)}.`
    : purposeError(purpose);
  if (invalid || !total) {
    res.status(400).json({ error: invalid });
    return;
  }
  if (!participantIds.some((id) => id !== req.userId!)) {
    res.status(400).json({ error: 'Choose at least one other person.' });
    return;
  }
  if (participantIds.length > MAX_PARTICIPANTS) {
    res.status(400).json({ error: `Split between at most ${MAX_PARTICIPANTS} people.` });
    return;
  }
  if (new Set(participantIds).size !== participantIds.length) {
    res.status(400).json({ error: 'Each person can appear only once.' });
    return;
  }
  if (participantIds.some((id) => !id) || !await connectedToAll(req.userId!, participantIds)) {
    res.status(403).json({ error: 'You can only split with people you are connected to.' });
    return;
  }
  if (total < entries.length) {
    res.status(400).json({ error: `The total must cover at least ${formatAmount(1)} each.` });
    return;
  }
  const manualAmounts = entries.map((entry: any) => wholeAmount(entry?.amount));
  if (
    mode === 'manual'
    && (
      manualAmounts.some((amount) => !amount)
      || manualAmounts.reduce<number>((sum, amount) => sum + Number(amount), 0) !== total
    )
  ) {
    res.status(400).json({ error: 'Every share must be above zero and add up to the total.' });
    return;
  }

  const splitId = randomUUID();
  const equalShare = Math.floor(total / entries.length);
  const participantPlaceholders = participantIds.map(() => '?').join(',');
  const participantRows = await db.all<{ id: string; name: string }>(
    `SELECT id,name FROM users WHERE id IN (${participantPlaceholders})`,
    participantIds,
  );
  const participantNames = new Map(participantRows.map((item) => [item.id, item.name]));
  // Whoever paid absorbs the leftover rupees; without them, the first person does.
  // Both clients preview shares with this same rule.
  const leftoverId = participantIds.includes(req.userId!) ? req.userId! : participantIds[0];
  const breakdown = participantIds.map((participantId, index) => ({
    userId: participantId,
    name: participantNames.get(participantId) || 'Member',
    amount: mode === 'manual'
      ? Number(manualAmounts[index])
      : equalShare + (participantId === leftoverId ? total - equalShare * entries.length : 0),
    initiator: participantId === req.userId!,
  }));
  const breakdownJson = JSON.stringify(breakdown);
  const senderName = participantNames.get(req.userId!) || 'A connection';
  const pushes: Array<{ userId: string; request: LendPush }> = [];
  const created = await db.transaction(async (tx) => {
    const claimed = await tx.run(
      `INSERT INTO payment_mutations (user_id,client_request_id,kind,created_at)
       VALUES (?,?,'split',?) ON CONFLICT(user_id,client_request_id) DO NOTHING`,
      [req.userId!, mutationId, new Date().toISOString()],
    );
    if (!claimed.changes) return false;
    for (const share of breakdown) {
      // The initiator participates in the expense calculation, but their own
      // share is not a debt and therefore must never become a ledger row.
      if (share.initiator) continue;
      const requestId = randomUUID();
      await tx.run(
        `INSERT INTO payment_requests
          (id, initiator_id, payer_id, payee_id, amount, purpose, note, kind,
           split_id, split_count, total_amount, split_mode, split_breakdown_json,
           status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 'split', ?, ?, ?, ?, ?, 'pending', ?)`,
        [
          requestId,
          req.userId!,
          share.userId,
          req.userId!,
          share.amount,
          purpose,
          splitId,
          entries.length,
          total,
          mode,
          breakdownJson,
          new Date().toISOString(),
        ],
      );
      await addNotification(
        share.userId,
        'payment_request',
        `${senderName} lent you ${formatAmount(share.amount)}`,
        purpose,
        requestId,
        tx,
      );
      pushes.push({
        userId: share.userId,
        request: { id: requestId, senderName, amount: share.amount, purpose },
      });
    }
    await touchUsers(participantIds, tx);
    return true;
  });
  if (created) await Promise.all(pushes.map((item) => pushRequest(item.userId, item.request)));
  res.status(created ? 201 : 200).json(await getBootstrap(req.userId!));
});

app.post('/api/payments/incoming/opened', auth, async (req: AuthedRequest, res) => {
  await db.run(
    `UPDATE payment_requests SET payer_seen_at=?
     WHERE payer_id=? AND status='pending' AND payer_seen_at IS NULL`,
    [new Date().toISOString(), req.userId!],
  );
  await touchUsers([req.userId!]);
  res.json(await getBootstrap(req.userId!));
});

app.post('/api/payments/:id/verify', auth, requireUnlock, async (req: AuthedRequest, res) => {
  const paymentId = String(req.params.id);
  const payment = await db.get<any>(
    "SELECT * FROM payment_requests WHERE id=? AND payer_id=? AND status='pending'",
    [paymentId, req.userId!],
  );
  if (!payment) {
    res.status(404).json({ error: 'Pending request not found.' });
    return;
  }
  const result = await db.run(
    "UPDATE payment_requests SET status='verified', verified_at=? WHERE id=? AND payer_id=? AND status='pending'",
    [new Date().toISOString(), paymentId, req.userId!],
  );
  if (!result.changes) {
    res.status(404).json({ error: 'Pending request not found.' });
    return;
  }
  await db.run(
    "UPDATE app_notifications SET cleared_at=? WHERE user_id=? AND type='payment_request' AND entity_id=?",
    [new Date().toISOString(), req.userId!, paymentId],
  );
  await touchUsers([payment.initiator_id, payment.payer_id, payment.payee_id]);
  res.json(await getBootstrap(req.userId!));
});

app.post('/api/payments/:id/discard', auth, async (req: AuthedRequest, res) => {
  const paymentId = String(req.params.id);
  const payment = await db.get<any>(
    "SELECT * FROM payment_requests WHERE id=? AND payer_id=? AND status='pending'",
    [paymentId, req.userId!],
  );
  if (!payment) {
    res.status(404).json({ error: 'Pending request not found.' });
    return;
  }
  const discardedAt = new Date().toISOString();
  await db.transaction(async (tx) => {
    const result = await tx.run(
      `UPDATE payment_requests
       SET status='discarded', discarded_at=?, payer_seen_at=?
       WHERE id=? AND payer_id=? AND status='pending'`,
      [discardedAt, discardedAt, paymentId, req.userId!],
    );
    if (!result.changes) throw new Error('Pending request not found.');
    await tx.run(
      "UPDATE app_notifications SET cleared_at=? WHERE user_id=? AND type='payment_request' AND entity_id=?",
      [discardedAt, req.userId!, paymentId],
    );
    await touchUsers([payment.initiator_id, payment.payer_id, payment.payee_id], tx);
  });
  res.json(await getBootstrap(req.userId!));
});

app.post('/api/payments/verify-all', auth, requireUnlock, async (req: AuthedRequest, res) => {
  const affected = await db.all<any>(
    "SELECT DISTINCT initiator_id,payer_id,payee_id FROM payment_requests WHERE payer_id=? AND status='pending'",
    [req.userId!],
  );
  await db.transaction(async (tx) => {
    await tx.run(
      "UPDATE payment_requests SET status='verified', verified_at=? WHERE payer_id=? AND status='pending'",
      [new Date().toISOString(), req.userId!],
    );
    await tx.run(
      "UPDATE app_notifications SET cleared_at=? WHERE user_id=? AND type='payment_request'",
      [new Date().toISOString(), req.userId!],
    );
    await touchUsers(
      affected.flatMap((item) => [item.initiator_id, item.payer_id, item.payee_id]),
      tx,
    );
  });
  res.json(await getBootstrap(req.userId!));
});

app.delete('/api/payments/:id', auth, async (req: AuthedRequest, res) => {
  const paymentId = String(req.params.id);
  const row = await db.get<any>(
    'SELECT * FROM payment_requests WHERE id=? AND initiator_id=?',
    [paymentId, req.userId!],
  );
  if (!row) {
    res.status(404).json({ error: 'Request not found.' });
    return;
  }
  if (row.status !== 'pending') {
    res.status(409).json({ error: 'This was already answered, so it stays in your history.' });
    return;
  }
  // `scope=split` withdraws everyone who has not answered yet. Shares that were
  // already confirmed are real debts and are never removed here.
  const wholeSplit = Boolean(row.split_id) && req.query.scope === 'split';
  await db.transaction(async (tx) => {
    const rows = wholeSplit
      ? await tx.all<any>(
        "SELECT * FROM payment_requests WHERE split_id=? AND initiator_id=? AND status='pending'",
        [row.split_id, req.userId!],
      )
      : [row];
    for (const item of rows) {
      const removed = await tx.run(
        "DELETE FROM payment_requests WHERE id=? AND status='pending'",
        [item.id],
      );
      if (!removed.changes) continue;
      await tx.run(
        "DELETE FROM app_notifications WHERE type='payment_request' AND entity_id=?",
        [item.id],
      );
    }
    await touchUsers(
      rows.flatMap((item) => [item.initiator_id, item.payer_id, item.payee_id]),
      tx,
    );
  });
  res.json(await getBootstrap(req.userId!));
});

app.post('/api/connections/request', auth, async (req: AuthedRequest, res) => {
  const credentialId = String(req.body?.credentialId || '').trim();
  const target = await db.get<any>(
    'SELECT * FROM users WHERE lower(credential_id)=lower(?)',
    [credentialId],
  );
  if (!target) {
    res.status(404).json({ error: 'No user was found with that ID.' });
    return;
  }
  if (target.id === req.userId!) {
    res.status(400).json({ error: 'You cannot connect to your own account.' });
    return;
  }
  const [userA, userB] = pair(req.userId!, target.id);
  const existing = await db.get<any>(
    'SELECT * FROM connections WHERE user_a=? AND user_b=?',
    [userA, userB],
  );
  if (existing?.status === 'accepted') {
    res.status(409).json({ error: 'You are already connected.' });
    return;
  }
  if (existing?.status === 'pending') {
    res.status(409).json({ error: 'A connection request is already pending.' });
    return;
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO connections
      (user_a,user_b,requester_id,status,created_at,responded_at)
     VALUES (?,?,?,'pending',?,NULL)
     ON CONFLICT(user_a,user_b) DO UPDATE SET
       requester_id=excluded.requester_id,status='pending',
       created_at=excluded.created_at,responded_at=NULL`,
    [userA, userB, req.userId!, now],
  );
  const sender = await db.get<any>('SELECT name FROM users WHERE id=?', [req.userId!]);
  // Asking again after a decline must notify again, so drop the answered one.
  await db.run(
    "DELETE FROM app_notifications WHERE user_id=? AND type='connection_request' AND entity_id=?",
    [target.id, `${userA}:${userB}`],
  );
  await addNotification(
    target.id,
    'connection_request',
    `${sender.name} wants to connect`,
    'Accept to lend to and split with each other.',
    `${userA}:${userB}`,
  );
  await touchUsers([req.userId!, target.id]);
  res.status(201).json(await getBootstrap(req.userId!));
});

app.post('/api/connections/:id/respond', auth, async (req: AuthedRequest, res) => {
  const [rawA, rawB] = String(req.params.id).split(':');
  const [userA, userB] = pair(rawA || '', rawB || '');
  const connection = await db.get<any>(
    "SELECT * FROM connections WHERE user_a=? AND user_b=? AND status='pending'",
    [userA, userB],
  );
  if (
    !connection
    || connection.requester_id === req.userId!
    || ![userA, userB].includes(req.userId!)
  ) {
    res.status(404).json({ error: 'Connection request not found.' });
    return;
  }
  const accept = Boolean(req.body?.accept);
  await db.run(
    'UPDATE connections SET status=?,responded_at=? WHERE user_a=? AND user_b=?',
    [accept ? 'accepted' : 'declined', new Date().toISOString(), userA, userB],
  );
  await db.run(
    "UPDATE app_notifications SET cleared_at=? WHERE user_id=? AND type='connection_request' AND entity_id=?",
    [new Date().toISOString(), req.userId!, `${userA}:${userB}`],
  );
  if (accept) {
    const responder = await db.get<any>('SELECT name FROM users WHERE id=?', [req.userId!]);
    await addNotification(
      connection.requester_id,
      'connection_accepted',
      `${responder?.name || 'Your connection'} accepted`,
      'You can lend to and split with them now.',
      `${userA}:${userB}`,
    );
  }
  await touchUsers([userA, userB]);
  res.json(await getBootstrap(req.userId!));
});

/** Withdraws an invitation the other person has not answered yet. */
app.delete('/api/connections/:id', auth, async (req: AuthedRequest, res) => {
  const [rawA, rawB] = String(req.params.id).split(':');
  const [userA, userB] = pair(rawA || '', rawB || '');
  const removed = await db.run(
    "DELETE FROM connections WHERE user_a=? AND user_b=? AND requester_id=? AND status='pending'",
    [userA, userB, req.userId!],
  );
  if (!removed.changes) {
    res.status(404).json({ error: 'That request was already answered.' });
    return;
  }
  await db.run(
    "DELETE FROM app_notifications WHERE type='connection_request' AND entity_id=?",
    [`${userA}:${userB}`],
  );
  await touchUsers([userA, userB]);
  res.json(await getBootstrap(req.userId!));
});

app.post('/api/notifications/read', auth, async (req: AuthedRequest, res) => {
  await db.run(
    'UPDATE app_notifications SET read_at=COALESCE(read_at,?) WHERE user_id=? AND cleared_at IS NULL',
    [new Date().toISOString(), req.userId!],
  );
  await touchUsers([req.userId!]);
  res.json(await getBootstrap(req.userId!));
});

app.post('/api/notifications/:id/delivered', auth, async (req: AuthedRequest, res) => {
  await db.run(
    'UPDATE app_notifications SET native_delivered_at=COALESCE(native_delivered_at,?) WHERE id=? AND user_id=?',
    [new Date().toISOString(), String(req.params.id), req.userId!],
  );
  res.json({ ok: true });
});

app.delete('/api/notifications/:id', auth, async (req: AuthedRequest, res) => {
  const item = await db.get<any>(
    'SELECT * FROM app_notifications WHERE id=? AND user_id=? AND cleared_at IS NULL',
    [String(req.params.id), req.userId!],
  );
  if (!item) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  await db.run(
    'UPDATE app_notifications SET cleared_at=? WHERE id=?',
    [new Date().toISOString(), item.id],
  );
  await touchUsers([req.userId!]);
  res.json(await getBootstrap(req.userId!));
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT || 8787);
  ensureReady()
    .then(() => app.listen(port, () => {
      console.log(`FUNDSHIP API listening on http://localhost:${port} (${db.kind})`);
    }))
    .catch((error) => {
      console.error('FUNDSHIP API failed to start:', error);
      process.exitCode = 1;
    });
}

export default app;
