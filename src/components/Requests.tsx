import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../lib/app';
import { ago, money, shortName } from '../lib/format';
import { isWide } from '../lib/wide';
import { Avatar } from './Avatar';
import type { ConnectionRequest, Lend } from '../types';

export function Breakdown({ lend, status }: { lend: Lend; status?: (userId: string) => string | undefined }) {
  const { data } = useApp();
  if (!lend.splitBreakdown?.length) return null;
  return (
    <ul className="breakdown">
      {lend.splitBreakdown.map((share) => (
        <li key={share.userId}>
          <span>{share.userId === data.user.id ? 'You' : share.name}{share.initiator && <small>paid</small>}</span>
          {status?.(share.userId) && <small>{status(share.userId)}</small>}
          <b>{money(share.amount)}</b>
        </li>
      ))}
    </ul>
  );
}

/** Two taps for things that cannot be undone, without a dialog. */
export function SureButton({ label, sure, className = 'text-button', busy, onSure }: {
  label: string;
  sure: string;
  className?: string;
  busy?: boolean;
  onSure(): void;
}) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = window.setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  return (
    <button
      type="button"
      className={`${className}${asking ? ' asking' : ''}`}
      disabled={busy}
      onClick={() => {
        if (asking) onSure();
        setAsking(!asking);
      }}
    >
      {asking ? (isWide() ? sure.replace(/^Tap/, 'Click') : sure) : label}
    </button>
  );
}

/** One request in its own box. */
function Ask({ focus, children }: { focus?: boolean; children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focus]);
  return <article ref={card} className={`ask${focus ? ' focus' : ''}`}>{children}</article>;
}

export function LendRequest({ lend, focus }: { lend: Lend; focus?: boolean }) {
  const { data, run, runUnlocked } = useApp();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(Boolean(focus));
  const name = shortName(lend.payeeName, data.connections);
  const isSplit = (lend.splitBreakdown?.length || 0) > 1;

  return (
    <Ask focus={focus}>
      <div className="ask-who">
        <Avatar name={lend.payeeName} />
        <p>
          <b>{name} lent you</b>
          <span>{lend.purpose} · {ago(lend.createdAt)}</span>
          {isSplit && (
            <button type="button" className="text-button" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
              {open ? 'Hide the split' : `Split ${lend.splitBreakdown!.length} ways`}
            </button>
          )}
        </p>
        <span className="row-amount owe"><b>{money(lend.amount)}</b></span>
      </div>
      {open && <Breakdown lend={lend} />}
      <div className="ask-actions">
        <SureButton
          className="button small quiet"
          label="Decline"
          sure="Tap again"
          busy={busy}
          onSure={() => {
            setBusy(true);
            void run({ path: `/payments/${lend.id}/discard`, done: `Declined. ${name} will see it in the history.` })
              .finally(() => setBusy(false));
          }}
        />
        <button
          type="button"
          className="button small"
          disabled={busy}
          onClick={() => void runUnlocked({
            path: `/payments/${lend.id}/verify`,
            done: `Confirmed. ${money(lend.amount)} added to what you owe ${name}.`,
          })}
        >
          Confirm
        </button>
      </div>
    </Ask>
  );
}

export function ConnectRequest({ request }: { request: ConnectionRequest }) {
  const { run } = useApp();
  const [busy, setBusy] = useState(false);
  const respond = (accept: boolean) => {
    setBusy(true);
    void run({
      path: `/connections/${encodeURIComponent(request.id)}/respond`,
      body: { accept },
      done: accept ? `You and ${request.person.name} are connected.` : 'Declined.',
    }).finally(() => setBusy(false));
  };
  return (
    <Ask>
      <div className="ask-who">
        <Avatar name={request.person.name} />
        <p>
          <b>{request.person.name}</b>
          <span>Wants to connect · {request.person.credentialId}</span>
        </p>
      </div>
      <div className="ask-actions">
        <SureButton className="button small quiet" label="Decline" sure="Tap again" busy={busy} onSure={() => respond(false)} />
        <button type="button" className="button small" disabled={busy} onClick={() => respond(true)}>Accept</button>
      </div>
    </Ask>
  );
}
