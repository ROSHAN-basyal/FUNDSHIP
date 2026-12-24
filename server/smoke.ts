import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { androidRelease, androidUpdateFor } from '../shared/android-release.js';

const temp = mkdtempSync(join(tmpdir(), 'fundship-smoke-'));
const database = join(temp, 'smoke.db');
const port = 8791;
const root = `http://127.0.0.1:${port}/api`;
const server = spawn(join(process.cwd(), 'node_modules/.bin/tsx'), ['server/index.ts'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(port),
    SAJILO_DB_PATH: database,
    SAJILO_SEED_DEMO: 'true',
    // Never let a developer's shell point the smoke test at a real database.
    DATABASE_URL: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let errors = '';
server.stderr.on('data', (value) => { errors += String(value); });

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(`${root}/health`)).ok) return;
    } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`API did not start: ${errors}`);
}

type Reply = { status: number; body: any; headers: Headers };

async function call(path: string, headers: Record<string, string>, method = 'GET', body?: unknown): Promise<Reply> {
  const response = await fetch(`${root}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})), headers: response.headers };
}

/** Bearer calls behave like the Android app. */
const raw = (path: string, token: string, method = 'GET', body?: unknown) =>
  call(path, { Authorization: `Bearer ${token}` }, method, body);

async function api(path: string, token: string, method = 'GET', body?: unknown) {
  const reply = await raw(path, token, method, body);
  if (reply.status >= 400) throw new Error(`${method} ${path}: ${reply.body.error}`);
  return reply.body;
}

async function login(credentialId: string, password: string) {
  const reply = await call('/auth/login', {}, 'POST', { credentialId, password });
  assert(reply.status === 200, reply.body.error);
  return reply.body.token as string;
}

async function loginInBrowser(credentialId: string, password: string) {
  const reply = await call('/auth/login', {}, 'POST', { credentialId, password });
  const cookie = reply.headers.get('set-cookie') || '';
  assert(
    reply.status === 200
      && cookie.includes('fundship_session=')
      && cookie.includes('HttpOnly')
      && cookie.includes('SameSite=Lax'),
    'Login did not issue a protected browser session cookie',
  );
  return { Cookie: cookie.split(';')[0] };
}

const byPurpose = (items: any[], purpose: string) => items.filter((item) => item.purpose === purpose);
const balance = (snapshot: any, personId: string) =>
  snapshot.ledger.find((item: any) => item.personId === personId)?.amount || 0;

async function checkFoundation(u1: string) {
  const initial = await api('/bootstrap', u1);
  assert(Number.isInteger(initial.revision), 'Bootstrap sync revision was missing');
  const unchanged = await raw(`/sync?after=${initial.revision}`, u1);
  assert(unchanged.body.changed === false, 'Unchanged sync returned a full snapshot');
  assert(Number(unchanged.headers.get('x-fundship-db-queries')) <= 2, 'Unchanged sync used too many queries');
  const shape = await raw('/bootstrap', u1);
  assert(Number(shape.headers.get('x-fundship-db-queries')) <= 7, 'Snapshot query count grew');

  assert(!('phone' in initial.user) && !('esewaQr' in initial.user), 'Payment details were returned for the account');
  assert(initial.people.every((person: any) => !('phone' in person)), 'Phone numbers were shared with connections');
  assert(
    initial.groups.length === 0 && initial.groupInvites.length === 0 && initial.calendarChoices.length === 0,
    'Older Android builds need these arrays to exist and stay empty',
  );
  for (const [path, method] of [
    ['/groups', 'POST'], ['/polls/x/vote', 'POST'], ['/groups/g1/messages', 'GET'], ['/calendar/convert', 'POST'],
  ]) {
    assert((await raw(path, u1, method, method === 'POST' ? {} : undefined)).status === 404, `${path} still exists`);
  }

  const health = await call('/health', {});
  assert(typeof health.body.androidPushConfigured === 'boolean', 'Android push health flag was missing');
  const push = await api('/push/config', u1);
  assert(push.supported === false && push.publicKey === null, 'Unconfigured web push did not fail gracefully');
  await api('/cron/maintenance', u1);
}

async function checkAppUpdates() {
  const ask = async (versionCode: number) => (await call(`/app-update?platform=android&versionCode=${versionCode}`, {})).body;
  const { versionCode, sha256, url } = androidRelease;
  const current = await ask(versionCode);
  assert(!current.updateAvailable && !current.mandatory, 'The current version was asked to update');
  const lostKey = await ask(5);
  assert(lostKey.updateAvailable && lostKey.mandatory, 'Version 2.3 was not stopped');
  assert(/Uninstall/.test(lostKey.message) && lostKey.message.includes('/download') && lostKey.message.length <= 500, 'Version 2.3 was not told to reinstall');
  // Every field below decides in AppUpdatePolicy.java whether the app shows anything at all.
  assert(
    lostKey.latestVersionCode === versionCode && lostKey.latestVersionName && lostKey.fileSizeBytes > 0
      && lostKey.sha256 === sha256 && /^[0-9a-f]{64}$/.test(sha256) && lostKey.apkUrl === url && url.startsWith('https://'),
    'The app would ignore this release',
  );
  const next = androidUpdateFor(6, { ...androidRelease, versionCode: 7, required: true });
  assert(next.updateAvailable && next.mandatory && next.title === androidRelease.title, 'The next version would not reach 3.0');
  assert(!androidUpdateFor(6, { ...androidRelease, versionCode: 7 }).mandatory, 'A normal update could not be put off');
  for (const wrong of ['platform=android&versionCode=0', 'platform=android&versionCode=x', 'platform=ios&versionCode=5']) {
    assert((await call(`/app-update?${wrong}`, {})).status === 400, `${wrong} was accepted`);
  }
}

async function checkOnboarding(db: DatabaseSync) {
  let token = await login('BT-007', 'initial88');
  let me = await api('/bootstrap', token);
  assert(me.user.mustChangePassword && !me.user.hasMpin && me.user.onboardingStep === 'change_password', 'New account flags missing');
  await api('/auth/logout', token, 'POST');
  assert((await raw('/bootstrap', token)).status === 401, 'First-login user could not end their session');

  token = await login('BT-007', 'initial88');
  const connect = () => raw('/connections/request', token, 'POST', { credentialId: 'RB-001' });
  assert((await connect()).status === 428, 'Initial password gate was bypassed');
  assert((await raw('/auth/set-mpin', token, 'POST', { newMpin: '7788' })).status === 428, 'MPIN was allowed before the password change');
  assert(
    (await raw('/auth/change-password', token, 'POST', { oldPassword: 'initial88', newPassword: 'initial88' })).status === 400,
    'The initial password could be reused',
  );
  await api('/auth/change-password', token, 'POST', { oldPassword: 'initial88', newPassword: 'private-beta-88' });
  me = await api('/bootstrap', token);
  assert(!me.user.mustChangePassword && me.user.onboardingStep === 'create_mpin', 'Onboarding did not reach the MPIN step');
  assert((await connect()).status === 428, 'Initial MPIN gate was bypassed');
  await api('/auth/set-mpin', token, 'POST', { newMpin: '7788' });
  me = await api('/bootstrap', token);
  assert(me.user.hasMpin && me.user.onboardingStep === 'complete', 'Initial MPIN was not saved');

  const device = await login('BT-007', 'private-beta-88');
  const fcm = 'smoke-fcm-token-0000000000000000000000000000';
  const tokens = () => (db.prepare('SELECT COUNT(*) count FROM android_push_tokens WHERE token=?').get(fcm) as any).count;
  await api('/android/push/register', device, 'POST', { token: fcm, deviceId: 'smoke-device-u7', appVersion: 'smoke' });
  assert(tokens() === 1, 'Android push token was not registered');
  await api('/auth/logout', device, 'POST');
  assert(tokens() === 0, 'Logout did not revoke the push token');
  assert((await raw('/bootstrap', device)).status === 401, 'Logout did not revoke the session');
}

async function checkStaysSignedIn(db: DatabaseSync) {
  const browser = await loginInBrowser('RB-001', '12345678');
  const token = decodeURIComponent(browser.Cookie.split('=')[1]);
  const dayMs = 86_400_000;
  const endsIn = () => (Date.parse((db.prepare('SELECT expires_at FROM sessions WHERE token=?').get(token) as any).expires_at) - Date.now()) / dayMs;
  const setEnd = (days: number) => db.prepare('UPDATE sessions SET expires_at=? WHERE token=?')
    .run(new Date(Date.now() + days * dayMs).toISOString(), token);

  let reply = await call('/sync?after=0', browser);
  assert(!reply.headers.get('set-cookie') && endsIn() > 29.9, 'A fresh sign-in was renewed for nothing');
  setEnd(3);
  reply = await call('/sync?after=0', browser);
  assert(endsIn() > 29.9, 'Using the app did not restart the 30 days');
  assert((reply.headers.get('set-cookie') || '').includes('Max-Age=2592000'), 'The browser cookie was not renewed');
  assert(Number(reply.headers.get('x-fundship-session-ends')) > Date.now() + 29.9 * dayMs, 'The app was not told when the sign-in ends');
  setEnd(-1);
  assert((await call('/sync?after=0', browser)).status === 401, 'An expired sign-in still worked');
  assert(endsIn() < 0, 'An expired sign-in was renewed');
  setEnd(3);
  reply = await call('/auth/logout', browser, 'POST');
  assert((reply.headers.get('set-cookie') || '').includes('Max-Age=0'), 'Signing out left the cookie in place');
}

async function checkConnections(u1: string, u6: string) {
  await api('/connections/request', u1, 'POST', { credentialId: 'zz-006' });
  const mine = await api('/bootstrap', u1);
  const sent = mine.connectionRequests.find((item: any) => item.outgoing);
  assert(sent?.person?.id === 'u6', 'A sent request did not say who it was sent to');

  let theirs = await api('/bootstrap', u6);
  let request = theirs.connectionRequests[0];
  assert(theirs.connectionRequests.length === 1 && request.person.id === 'u1', 'Connection request missing');
  assert(theirs.notifications.some((item: any) => item.type === 'connection_request'), 'Connection notification missing');
  theirs = await api(`/connections/${encodeURIComponent(request.id)}/respond`, u6, 'POST', { accept: false });
  assert(theirs.connectionRequests.length === 0 && theirs.notifications.length === 0, 'Declined request was not cleared');

  // An unanswered invitation can be withdrawn, but only by whoever sent it.
  await api('/connections/request', u1, 'POST', { credentialId: 'ZZ-006' });
  const withdraw = `/connections/${encodeURIComponent(request.id)}`;
  assert((await raw(withdraw, u6, 'DELETE')).status === 404, 'Someone withdrew an invitation they had not sent');
  assert((await api(withdraw, u1, 'DELETE')).connectionRequests.every((item: any) => !item.outgoing), 'A withdrawn invitation is still listed');
  theirs = await api('/bootstrap', u6);
  assert(theirs.connectionRequests.length === 0 && theirs.notifications.length === 0, 'A withdrawn invitation still reaches the other person');
  assert((await raw(withdraw, u1, 'DELETE')).status === 404, 'An invitation was withdrawn twice');

  await api('/connections/request', u1, 'POST', { credentialId: 'ZZ-006' });
  theirs = await api('/bootstrap', u6);
  request = theirs.connectionRequests.find((item: any) => !item.outgoing);
  assert(request, 'Repeated connection request missing');
  assert(theirs.notifications.some((item: any) => item.type === 'connection_request'), 'Asking again did not notify again');
  theirs = await api(`/connections/${encodeURIComponent(request.id)}/respond`, u6, 'POST', { accept: true });
  assert(theirs.notifications.length === 0, 'Accepted request notification was not cleared');
  assert((await api('/bootstrap', u1)).connections.some((person: any) => person.id === 'u6'), 'Accepted connection missing');
}

async function checkLending(u1: string, u2: string, u6: string) {
  const lend = (body: any) => raw('/payments/lend', u1, 'POST', body);
  assert((await lend({ borrowerId: 'u2', amount: 100, purpose: '  ' })).status === 400, 'A lend without a purpose was accepted');
  assert((await lend({ borrowerId: 'u2', amount: 'abc', purpose: 'x' })).status === 400, 'A non-numeric amount was accepted');
  assert((await lend({ borrowerId: 'u2', amount: 100_000_000, purpose: 'x' })).status === 400, 'An oversized amount was accepted');
  assert((await lend({ borrowerId: 'u2', amount: 5, purpose: 'x'.repeat(141) })).status === 400, 'An oversized purpose was accepted');
  assert((await lend({ borrowerId: 'u7', amount: 5, purpose: 'x' })).status === 403, 'Lending to a stranger was accepted');
  assert((await lend({ borrowerId: 'u1', amount: 5, purpose: 'x' })).status === 403, 'Lending to yourself was accepted');

  // Declined requests stay in history without changing the balance.
  let mine = await api('/payments/lend', u1, 'POST', { borrowerId: 'u6', amount: 222, purpose: 'Declined lend' });
  const declined = byPurpose(mine.payments.outgoing, 'Declined lend')[0];
  await api(`/payments/${declined.id}/discard`, u6, 'POST');
  mine = await api('/bootstrap', u1);
  assert(byPurpose(mine.transactions, 'Declined lend')[0]?.status === 'discarded', 'Declined request missing from history');
  assert(balance(mine, 'u6') === 0, 'A declined request changed the balance');

  // Withdrawing an unanswered request removes it for both people.
  mine = await api('/payments/lend', u1, 'POST', { borrowerId: 'u2', amount: 777, purpose: 'Withdrawn lend' });
  const withdrawn = byPurpose(mine.payments.outgoing, 'Withdrawn lend')[0];
  assert((await raw(`/payments/${withdrawn.id}`, u2, 'DELETE')).status === 404, 'The borrower could withdraw the request');
  await api(`/payments/${withdrawn.id}`, u1, 'DELETE');
  const other = await api('/bootstrap', u2);
  assert(
    byPurpose([...other.payments.incoming, ...other.transactions], 'Withdrawn lend').length === 0
      && !other.notifications.some((item: any) => item.entityId === withdrawn.id),
    'A withdrawn request stayed with the borrower',
  );

  // Retrying the same offline request must not create a second one.
  const body = { borrowerId: 'u2', amount: 432, purpose: 'Offline retry', clientRequestId: `offline-${randomUUID()}` };
  await api('/payments/lend', u1, 'POST', body);
  mine = await api('/payments/lend', u1, 'POST', body);
  assert(byPurpose(mine.payments.outgoing, 'Offline retry').length === 1, 'Retrying created a duplicate request');
}

async function checkSplits(u1: string, u2: string, u3: string) {
  const split = (body: any) => raw('/payments/split', u1, 'POST', body);
  const ids = (...people: string[]) => people.map((userId) => ({ userId }));
  assert((await split({ purpose: 'x', totalAmount: 100, mode: 'equal', participants: ids('u1') })).status === 400, 'A split with only yourself was accepted');
  assert((await split({ purpose: 'x', totalAmount: 100, mode: 'equal', participants: ids('u2', 'u2') })).status === 400, 'A person was counted twice');
  assert((await split({ purpose: 'x', totalAmount: 100, mode: 'equal', participants: ids('u1', 'u7') })).status === 403, 'A stranger was added to a split');
  assert((await split({ purpose: 'x', totalAmount: 100, mode: 'manual', participants: [{ userId: 'u1', amount: 10 }, { userId: 'u2', amount: 80 }] })).status === 400, 'Shares that miss the total were accepted');

  // 200 across three people: the payer keeps the leftover rupees.
  let mine = await api('/payments/split', u1, 'POST', {
    purpose: 'Equal split', totalAmount: 200, mode: 'equal', participants: ids('u2', 'u1', 'u3'),
  });
  let sent = byPurpose(mine.payments.outgoing, 'Equal split');
  assert(sent.length === 2, 'A split did not list everyone who still has to confirm');
  assert(sent.every((item: any) => item.amount === 66), 'Equal shares were wrong');
  assert(
    sent[0].splitBreakdown.find((item: any) => item.initiator)?.amount === 68
      && sent[0].splitBreakdown.reduce((sum: number, item: any) => sum + item.amount, 0) === 200,
    'The equal split breakdown was wrong',
  );
  assert(byPurpose(mine.payments.incoming, 'Equal split').length === 0, 'The payer was asked for their own share');

  // Confirming one share, then withdrawing the rest, must keep the confirmed debt.
  const before = balance(mine, 'u2');
  const share = byPurpose((await api('/bootstrap', u2)).payments.incoming, 'Equal split')[0];
  await api(`/payments/${share.id}/verify`, u2, 'POST');
  mine = await api('/bootstrap', u1);
  assert(balance(mine, 'u2') === before + 66, 'Confirming did not update the balance');
  assert((await raw(`/payments/${share.id}`, u1, 'DELETE')).status === 409, 'A confirmed debt could be deleted');
  sent = byPurpose(mine.payments.outgoing, 'Equal split');
  assert(sent.length === 1 && sent[0].payerId === 'u3', 'The unanswered share was missing');
  mine = await api(`/payments/${sent[0].id}?scope=split`, u1, 'DELETE');
  assert(
    byPurpose(mine.payments.outgoing, 'Equal split').length === 0
      && byPurpose(mine.transactions, 'Equal split').length === 1
      && balance(mine, 'u2') === before + 66,
    'Withdrawing a split erased a confirmed debt',
  );

  // Paid for others only: the payer is not part of the split.
  mine = await api('/payments/split', u1, 'POST', {
    purpose: 'For them', totalAmount: 101, mode: 'equal', participants: ids('u2', 'u3'),
  });
  const amounts = byPurpose(mine.payments.outgoing, 'For them').map((item: any) => item.amount).sort();
  assert(amounts.join() === '50,51', 'A split without the payer was wrong');
  mine = await api(`/payments/${byPurpose(mine.payments.outgoing, 'For them')[0].id}?scope=split`, u1, 'DELETE');
  assert(byPurpose(mine.payments.outgoing, 'For them').length === 0, 'Withdrawing a whole split left shares behind');

  mine = await api('/payments/split', u1, 'POST', {
    purpose: 'Custom split',
    totalAmount: 600,
    mode: 'manual',
    participants: [{ userId: 'u1', amount: 100 }, { userId: 'u2', amount: 200 }, { userId: 'u3', amount: 300 }],
  });
  const theirs = byPurpose((await api('/bootstrap', u3)).payments.incoming, 'Custom split')[0];
  assert(theirs?.amount === 300 && theirs.splitMode === 'manual' && theirs.splitBreakdown.length === 3, 'Custom shares were wrong');
  await api(`/payments/${theirs.id}/discard`, u3, 'POST');
  mine = await api('/bootstrap', u1);
  assert(byPurpose(mine.transactions, 'Custom split')[0]?.status === 'discarded', 'A declined share was missing from history');
}

async function checkConfirming(u1: string, u2: string) {
  await api('/payments/lend', u2, 'POST', { borrowerId: 'u1', amount: 300, purpose: 'Browser confirm' });
  const browser = await loginInBrowser('RB-001', '12345678');
  const snapshot = (await call('/bootstrap', browser)).body;
  const request = byPurpose(snapshot.payments.incoming, 'Browser confirm')[0];
  assert(request && snapshot.payments.hasUnseenIncoming, 'The new request did not arrive');
  assert(snapshot.notifications.some((item: any) => item.type === 'payment_request' && item.entityId === request.id), 'Request notification missing');

  const confirm = (headers: Record<string, string>) => call(`/payments/${request.id}/verify`, { ...browser, ...headers }, 'POST');
  let reply = await confirm({});
  assert(reply.status === 403 && reply.body.code === 'mpin_required', 'A browser confirmed a debt without the MPIN');
  assert((await call('/payments/verify-all', browser, 'POST')).status === 403, 'A browser confirmed everything without the MPIN');
  assert((await call('/auth/verify-mpin', browser, 'POST', { mpin: '0000' })).status === 403, 'A wrong MPIN was accepted');

  // An unlock from someone else, or one that was edited, must not work.
  const foreign = await loginInBrowser('NP-002', '123456789');
  const foreignUnlock = (await call('/auth/verify-mpin', foreign, 'POST', { mpin: '1470' })).body.unlock as string;
  assert((await confirm({ 'X-Fundship-Unlock': foreignUnlock })).status === 403, "Another person's unlock was accepted");
  const unlocked = await call('/auth/verify-mpin', browser, 'POST', { mpin: '2580' });
  const unlock = unlocked.body.unlock as string;
  assert(unlocked.status === 200 && unlock, 'The right MPIN was refused');
  const [expiry, signature] = unlock.split('.');
  assert((await confirm({ 'X-Fundship-Unlock': `${Number(expiry) + 60_000}.${signature}` })).status === 403, 'An extended unlock was accepted');
  reply = await confirm({ 'X-Fundship-Unlock': unlock });
  assert(reply.status === 200 && byPurpose(reply.body.transactions, 'Browser confirm').length === 1, 'Confirming with the MPIN failed');

  // Declining never needs the MPIN, and one unlock covers several confirmations.
  for (let index = 1; index <= 10; index += 1) {
    await api('/payments/lend', u2, 'POST', { borrowerId: 'u1', amount: 300 + index, purpose: `Burst ${index}` });
  }
  let mine = await api('/bootstrap', u1);
  const burst = mine.payments.incoming.filter((item: any) => item.purpose.startsWith('Burst '));
  assert(burst.length === 10, 'Ten incoming requests were not returned');
  assert((await call(`/payments/${burst[0].id}/discard`, browser, 'POST')).status === 200, 'Declining asked for the MPIN');
  for (const item of burst.slice(1, 3)) {
    reply = await call(`/payments/${item.id}/verify`, { ...browser, 'X-Fundship-Unlock': unlock }, 'POST');
    assert(reply.status === 200, 'One unlock did not cover several confirmations');
  }
  // The Android app gates confirmation on the device and sends a bearer token.
  mine = await api(`/payments/${burst[3].id}/verify`, u1, 'POST');
  assert(!mine.payments.incoming.some((item: any) => item.id === burst[3].id), 'Android could not confirm');
  mine = await api('/payments/incoming/opened', u1, 'POST');
  assert(!mine.payments.hasUnseenIncoming, 'Opening requests did not clear the indicator');
  reply = await call('/payments/verify-all', { ...browser, 'X-Fundship-Unlock': unlock }, 'POST');
  assert(reply.status === 200 && reply.body.payments.incoming.length === 0, 'Confirming everything left requests behind');

  mine = await api('/notifications/read', u1, 'POST');
  assert(mine.notifications.every((item: any) => item.read), 'Reading notifications was not saved');
}

async function checkProfile(u1: string, u2: string) {
  const photo = 'data:image/png;base64,iVBORw0KGgo=';
  assert((await api('/profile', u1, 'POST', { profilePhoto: photo })).user.profilePhoto === photo, 'The photo was not saved without a phone number');
  assert((await raw('/profile', u1, 'POST', { profilePhoto: 'javascript:alert(1)' })).status === 400, 'An unsafe photo was accepted');

  const save = (quickNotes: unknown) => raw('/profile', u1, 'POST', { quickNotes });
  assert((await api('/bootstrap', u1)).user.quickNotes === null, 'Quick notes were set before anyone chose any');
  const mine = await api('/profile', u1, 'POST', { quickNotes: [' Dinner ', 'Cab', '', 'Cab'] });
  assert(JSON.stringify(mine.user.quickNotes) === '["Dinner","Cab"]', 'Quick notes were not tidied and saved');
  assert(mine.user.profilePhoto === photo, 'Saving quick notes changed the photo');
  assert((await save(['a', 'b', 'c', 'd', 'e'])).status === 400, 'A fifth quick note was accepted');
  assert((await save(['x'.repeat(25)])).status === 400, 'A long quick note was accepted');
  assert((await save('Dinner')).status === 400, 'Quick notes that are not a list were accepted');
  assert(!JSON.stringify((await api('/bootstrap', u2)).connections).includes('quickNotes'), 'Quick notes were shared with someone else');
  assert((await api('/bootstrap', u2)).user.quickNotes === null, 'Quick notes leaked to another account');
}

try {
  await waitForServer();
  const db = new DatabaseSync(database);
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const addUser = db.prepare(`INSERT INTO users
    (id,credential_id,name,password_hash,mpin_hash,must_change_password,avatar_color) VALUES (?,?,?,?,?,?,?)`);
  addUser.run('u6', 'ZZ-006', 'Zoya Zimba', hash('welcome123'), hash('1122'), 0, '#557799');
  addUser.run('u7', 'BT-007', 'Beta Tester', hash('initial88'), null, 1, '#335577');

  const [u1, u2, u3, u6] = await Promise.all([
    login('RB-001', '12345678'), login('NP-002', '123456789'), login('SA-003', 'welcome123'), login('ZZ-006', 'welcome123'),
  ]);
  await checkFoundation(u1);
  await checkAppUpdates();
  await checkOnboarding(db);
  await checkStaysSignedIn(db);
  await checkConnections(u1, u6);
  await checkLending(u1, u2, u6);
  await checkSplits(u1, u2, u3);
  await checkConfirming(u1, u2);
  await checkProfile(u1, u2);
  db.close();
  // Node prints a notice about its built-in SQLite; anything else is a failure.
  const logged = errors.split('\n').filter((line) => line.trim() && !/ExperimentalWarning|--trace-warnings/.test(line));
  assert(logged.length === 0, `The API logged errors: ${logged.join('\n')}`);
  console.log(JSON.stringify({
    ok: true,
    removed: ['groups', 'polls', 'chat', 'calendar', 'phone numbers'],
    checked: ['sync', 'updates', 'onboarding', 'connections', 'lending', 'splits', 'confirming', 'profile'],
  }));
} finally {
  server.kill('SIGTERM');
  rmSync(temp, { recursive: true, force: true });
}
