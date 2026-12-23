import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../lib/app';
import { ago, listNames, money, shortName } from '../lib/format';
import { sentAndWaiting, type Sent } from '../lib/ledger';
import { removeQueuedPayment, retryQueuedPayment, type QueuedPayment } from '../lib/offlineQueue';
import type { ConnectionRequest } from '../types';
import { ConnectRequest, LendRequest, SureButton } from './Requests';

function Incoming() {
  const { data, runUnlocked } = useApp();
  const invites = data.connectionRequests.filter((item) => !item.outgoing);
  const lends = data.payments.incoming;
  if (invites.length + lends.length === 0) return null;
  const total = lends.reduce((sum, item) => sum + item.amount, 0);
  return (
    <section>
      <h2>Incoming <span className="count">{invites.length + lends.length}</span></h2>
      {invites.map((request) => <ConnectRequest key={request.id} request={request} />)}
      {lends.map((lend) => <LendRequest key={lend.id} lend={lend} />)}
      {lends.length > 1 && (
        <div className="section-foot">
          <SureButton
            className="button quiet wide"
            label={`Confirm all ${lends.length}`}
            sure={`Tap again to confirm ${money(total)}`}
            onSure={() => void runUnlocked({ path: '/payments/verify-all', done: `Confirmed ${lends.length} requests.` })}
          />
        </div>
      )}
    </section>
  );
}

/** A lend that is still on this device. */
function Unsent({ item }: { item: QueuedPayment }) {
  const { online, notify } = useApp();
  const failed = item.status === 'failed';
  return (
    <li>
      <div className="row">
        <span className="row-name">
          {item.purpose}
          <small className={failed ? 'owe' : ''}>
            {failed ? `Not sent. ${item.lastError || ''}` : online ? `Sending to ${item.label}…` : `Goes to ${item.label} when you’re online`}
          </small>
        </span>
        <span className="row-amount idle"><b>{money(item.amount)}</b></span>
      </div>
      {item.status !== 'sending' && (
        <div className="row-actions">
          {failed && <button type="button" className="text-button" onClick={() => void retryQueuedPayment(item.id)}>Try again</button>}
          <SureButton label="Remove" sure="Tap again to remove" onSure={() => void removeQueuedPayment(item.id).then(() => notify('Removed.'))} />
        </div>
      )}
    </li>
  );
}

function TakeBack({ path, sure }: { path: string; sure: string }) {
  const { run } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <div className="row-actions">
      <SureButton
        label="Take back"
        sure={sure}
        busy={busy}
        onSure={() => {
          setBusy(true);
          void run({ path, method: 'DELETE', done: 'Taken back.' }).finally(() => setBusy(false));
        }}
      />
    </div>
  );
}

function SentLend({ entry }: { entry: Sent }) {
  const { data, go } = useApp();
  return (
    <li>
      <button type="button" className="row" onClick={() => go({ page: 'requests', sheet: 'sent', sheetId: entry.key })}>
        <span className="row-name">
          {entry.purpose}
          <small>{listNames(entry.waiting.map((item) => shortName(item.payerName, data.connections)))} · {ago(entry.createdAt)}</small>
        </span>
        <span className="row-amount owed"><b>{money(entry.waiting.reduce((sum, item) => sum + item.amount, 0))}</b></span>
      </button>
      <TakeBack
        path={`/payments/${entry.waiting[0].id}?scope=split`}
        sure={entry.waiting.length > 1 ? `Tap again for all ${entry.waiting.length}` : 'Tap again to take back'}
      />
    </li>
  );
}

function SentInvite({ request }: { request: ConnectionRequest }) {
  return (
    <li>
      <div className="row">
        <span className="row-name">{request.person.name}<small>Hasn’t accepted to connect yet</small></span>
      </div>
      <TakeBack path={`/connections/${encodeURIComponent(request.id)}`} sure="Tap again to take back" />
    </li>
  );
}

/** Everything still open: what waits for you, and what waits for others. */
export function RequestsPage() {
  const { data, queue, back } = useApp();
  const sent = sentAndWaiting(data);
  const invites = data.connectionRequests.filter((item) => item.outgoing);
  const outgoing = queue.length + sent.length + invites.length;
  const incoming = data.payments.incoming.length + data.connectionRequests.length - invites.length;
  return (
    <main className="page halves">
      <header className="bar">
        <button type="button" className="icon-button" onClick={back} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1>Requests</h1>
      </header>
      <Incoming />
      {outgoing > 0 && (
        <section>
          <h2>Outgoing <span className="count">{outgoing}</span></h2>
          <ul className="panel rows">
            {queue.map((item) => <Unsent key={item.id} item={item} />)}
            {sent.map((entry) => <SentLend key={entry.key} entry={entry} />)}
            {invites.map((request) => <SentInvite key={request.id} request={request} />)}
          </ul>
        </section>
      )}
      {incoming + outgoing === 0 && <section><p className="empty">Nothing open. What you lend waits here until it’s confirmed.</p></section>}
    </main>
  );
}
