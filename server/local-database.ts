import { createHash } from 'node:crypto';
import type { AppDatabase } from './database.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const isoBefore = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const sqliteSchema = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, credential_id TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    phone TEXT, password_hash TEXT NOT NULL, mpin_hash TEXT,
    must_change_password INTEGER DEFAULT 1, avatar_color TEXT NOT NULL,
    profile_photo TEXT, quick_notes TEXT
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
    expires_at TEXT
  );
  CREATE TABLE IF NOT EXISTS payment_requests (
    id TEXT PRIMARY KEY, initiator_id TEXT NOT NULL REFERENCES users(id), payer_id TEXT NOT NULL REFERENCES users(id),
    payee_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL, purpose TEXT NOT NULL,
    note TEXT, kind TEXT NOT NULL, split_id TEXT, split_count INTEGER, total_amount INTEGER,
    split_mode TEXT, split_breakdown_json TEXT, payer_seen_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, verified_at TEXT, discarded_at TEXT
  );
  CREATE TABLE IF NOT EXISTS payment_mutations (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_request_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, client_request_id)
  );
  CREATE TABLE IF NOT EXISTS web_push_subscriptions (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    poll_enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS android_push_tokens (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_token TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    app_version TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (user_id, device_id)
  );
  CREATE TABLE IF NOT EXISTS app_releases (
    platform TEXT NOT NULL,
    version_code INTEGER NOT NULL,
    version_name TEXT NOT NULL,
    priority TEXT NOT NULL,
    minimum_supported_version_code INTEGER NOT NULL,
    apk_url TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    release_notes TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    released_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (platform, version_code)
  );
  CREATE TABLE IF NOT EXISTS connections (
    user_a TEXT NOT NULL REFERENCES users(id), user_b TEXT NOT NULL REFERENCES users(id),
    requester_id TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL, responded_at TEXT, PRIMARY KEY (user_a, user_b)
  );
  CREATE TABLE IF NOT EXISTS app_notifications (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, entity_id TEXT NOT NULL,
    persistent_until TEXT, read_at TEXT, cleared_at TEXT, native_delivered_at TEXT, created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS notification_entity_user_type
    ON app_notifications(user_id, type, entity_id);
  CREATE TABLE IF NOT EXISTS user_sync_state (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS connections_user_a_status_idx
    ON connections(user_a, status, user_b);
  CREATE INDEX IF NOT EXISTS connections_user_b_status_idx
    ON connections(user_b, status, user_a);
  CREATE INDEX IF NOT EXISTS payment_requests_payee_status_idx
    ON payment_requests(payee_id, status, created_at DESC);
  CREATE INDEX IF NOT EXISTS android_push_tokens_user_idx
    ON android_push_tokens(user_id);
  CREATE INDEX IF NOT EXISTS android_push_tokens_session_idx
    ON android_push_tokens(session_token);
  CREATE INDEX IF NOT EXISTS app_releases_active_latest_idx
    ON app_releases(platform, active, version_code DESC);
`;

async function ensureColumn(db: AppDatabase, table: string, column: string, definition: string) {
  const columns = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!columns.some((item) => item.name === column)) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function dropColumnIfExists(db: AppDatabase, table: string, column: string) {
  const columns = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  if (columns.some((item) => item.name === column)) {
    await db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

export async function initializeLocalDatabase(db: AppDatabase) {
  // Production schema is managed exclusively by versioned Supabase migrations.
  if (db.kind === 'postgres') return;

  await db.exec(sqliteSchema);
  await dropColumnIfExists(db, 'users', 'esewa_qr');
  await ensureColumn(db, 'users', 'quick_notes', 'TEXT');
  await ensureColumn(db, 'payment_requests', 'split_mode', 'TEXT');
  await ensureColumn(db, 'payment_requests', 'split_breakdown_json', 'TEXT');
  await ensureColumn(db, 'payment_requests', 'payer_seen_at', 'TEXT');
  await ensureColumn(db, 'payment_requests', 'discarded_at', 'TEXT');
  await ensureColumn(db, 'sessions', 'expires_at', 'TEXT');
  const demoData = process.env.SAJILO_SEED_DEMO === 'true';

  const userCount = await db.get<{ count: number }>('SELECT COUNT(*) count FROM users');
  if (Number(userCount?.count || 0) > 0) return;

  await db.transaction(async (tx) => {
    const addUser = `INSERT INTO users
      (id, credential_id, name, phone, password_hash, mpin_hash, must_change_password, avatar_color)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    const users = demoData
      ? [
          ['u1', 'RB-001', 'Roshan Basyal', '9800000001', hash('12345678'), hash('2580'), 0, '#e7864a'],
          ['u2', 'NP-002', 'Nawaraj Poudel', '9800000002', hash('123456789'), hash('1470'), 0, '#687fbc'],
          ['u3', 'SA-003', 'Sujata Aryal', '9800000003', hash('welcome123'), hash('3690'), 0, '#b76475'],
          ['u4', 'KS-004', 'Kiran Shrestha', '9800000004', hash('welcome123'), hash('4560'), 0, '#4c9686'],
          ['u5', 'AP-005', 'Anish Pandey', '9800000005', hash('welcome123'), hash('7890'), 0, '#a779b8'],
        ]
      : [
          ['beta-rsnb', 'RsnB', 'Roshan Basyal', null, hash('12345678'), null, 1, '#E7864A'],
          ['beta-nwrjp', 'NwrjP', 'Nawaraj Poudel', null, hash('12345678'), null, 1, '#687FBC'],
          ['beta-hemsb', 'HemsB', 'Hemanta Bhusal', null, hash('12345678'), null, 1, '#4C9686'],
          ['beta-saching', 'SachinG', 'Sachin Gautam', null, hash('12345678'), null, 1, '#B76475'],
          ['beta-biswasn', 'BiswasN', 'Biswash Neupane', null, hash('12345678'), null, 1, '#A779B8'],
          ['beta-madhusp', 'MadhuSP', 'Madhu Sudan Pandey', null, hash('12345678'), null, 1, '#34725A'],
          ['beta-srthkb', 'SrthkB', 'Sarthak Bhandari', null, hash('12345678'), null, 1, '#4E5FA8'],
          ['beta-santosk', 'SantosK', 'Santosh Khanal', null, hash('12345678'), null, 1, '#B04A38'],
          ['beta-sujalk', 'SujalK', 'Sujal Karki', null, hash('12345678'), null, 1, '#8A4776'],
          ['beta-spndhn', 'Spndhn', 'Spandhan', null, hash('12345678'), null, 1, '#7B5A30'],
          ['beta-sulavp', 'SulavP', 'Sulav Pandey', null, hash('12345678'), null, 1, '#327461'],
        ];
    for (const user of users) {
      await tx.run(addUser, user);
    }
    for (const [userId] of users) {
      await tx.run(
        'INSERT INTO user_sync_state (user_id,revision,updated_at) VALUES (?,?,?)',
        [userId, 1, new Date().toISOString()],
      );
    }

    if (!demoData) return;

    const addConnection = `INSERT INTO connections
      (user_a,user_b,requester_id,status,created_at,responded_at) VALUES (?,?,?,?,?,?)`;
    for (const [userA, userB] of [
      ['u1', 'u2'], ['u1', 'u3'], ['u1', 'u4'], ['u2', 'u3'], ['u2', 'u4'],
    ]) {
      await tx.run(addConnection, [userA, userB, userA, 'accepted', isoBefore(900), isoBefore(890)]);
    }
    await tx.run(addConnection, ['u1', 'u5', 'u5', 'pending', isoBefore(3), null]);

    const addPayment = `INSERT INTO payment_requests
      (id, initiator_id, payer_id, payee_id, amount, purpose, kind,
       split_id, split_count, total_amount, split_mode, split_breakdown_json,
       status, created_at, verified_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
    const lend = (id: string, from: string, to: string, amount: number, purpose: string, createdHours: number, verifiedHours?: number) =>
      tx.run(addPayment, [
        id, from, to, from, amount, purpose, 'lend', null, null, null, null, null,
        verifiedHours === undefined ? 'pending' : 'verified',
        isoBefore(createdHours),
        verifiedHours === undefined ? null : isoBefore(verifiedHours),
      ]);
    await lend('p6', 'u1', 'u3', 510, 'Lunch', 480, 470);
    await lend('p1', 'u1', 'u2', 1850, 'Dinner at Thamel', 240, 220);
    await lend('p2', 'u3', 'u1', 640, 'Cab to airport', 120, 110);
    await lend('p3', 'u1', 'u4', 420, 'Coffee & snacks', 6);

    const futsal = JSON.stringify([
      { userId: 'u2', name: 'Nawaraj Poudel', amount: 900, initiator: true },
      { userId: 'u1', name: 'Roshan Basyal', amount: 900, initiator: false },
      { userId: 'u3', name: 'Sujata Aryal', amount: 900, initiator: false },
      { userId: 'u4', name: 'Kiran Shrestha', amount: 900, initiator: false },
    ]);
    for (const [id, payer] of [['p4', 'u1'], ['p7', 'u3'], ['p8', 'u4']]) {
      await tx.run(addPayment, [
        id, 'u2', payer, 'u2', 900, 'Futsal booking', 'split', 's1', 4, 3600, 'equal', futsal,
        'pending', isoBefore(2), null,
      ]);
    }
  });
}
