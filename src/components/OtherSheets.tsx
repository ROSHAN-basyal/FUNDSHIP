import { useState, type FormEvent } from 'react';
import { unlock, request } from '../lib/api';
import { useApp } from '../lib/app';
import { ago, listNames, money, shortName } from '../lib/format';
import type { Sent } from '../lib/ledger';
import { MpinPad } from './MpinPad';
import { SureButton } from './Requests';
import { PasswordField } from './SignIn';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.');

export function UnlockSheet({ onUnlocked }: { onUnlocked(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string } | null>(null);
  return (
    <MpinPad
      busy={busy}
      error={error}
      onComplete={async (mpin) => {
        setBusy(true);
        try {
          await unlock.with(mpin);
          onUnlocked();
        } catch (reason) {
          setError({ message: messageOf(reason) });
          setBusy(false);
        }
      }}
    />
  );
}

export function SentSheet({ entry, onDone }: { entry: Sent; onDone(): void }) {
  const { data, run } = useApp();
  const [busy, setBusy] = useState(false);
  const breakdown = entry.shares[0].splitBreakdown || [];
  const mine = breakdown.find((share) => share.userId === data.user.id);
  const total = entry.shares[0].totalAmount;
  const names = listNames(entry.waiting.map((item) => shortName(item.payerName, data.connections)));
  return (
    <div className="sent">
      <p className="meta">{ago(entry.createdAt)}{total ? ` · ${money(total)} in total` : ''}</p>
      <ul className="panel shares">
        {mine && <li><span>You<small>your own share</small></span><b>{money(mine.amount)}</b></li>}
        {entry.shares.map((item) => (
          <li key={item.id}>
            <span>
              {item.payerName}
              <small className={item.status === 'verified' ? 'owed' : ''}>
                {item.status === 'verified' ? 'confirmed' : item.status === 'discarded' ? 'declined' : 'hasn’t answered yet'}
              </small>
            </span>
            <b>{money(item.amount)}</b>
          </li>
        ))}
      </ul>
      <SureButton
        className="button quiet wide"
        label="Take it back"
        sure={`Tap again to take it back from ${names}`}
        busy={busy}
        onSure={() => {
          setBusy(true);
          void run({ path: `/payments/${entry.waiting[0].id}?scope=split`, method: 'DELETE', done: 'Taken back.' })
            .then((ok) => (ok ? onDone() : setBusy(false)));
        }}
      />
      {entry.waiting.length < entry.shares.length && <p className="meta">Answers you already have stay in the history.</p>}
    </div>
  );
}

export function PasswordSheet({ onDone }: { onDone(): void }) {
  const { notify } = useApp();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request('/auth/change-password', { method: 'POST', body: JSON.stringify({ oldPassword: current, newPassword: next }) });
      onDone();
      notify('Password changed.');
    } catch (reason) {
      setError(messageOf(reason));
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
      <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" />
      <p className="field-error" role="alert">{error}</p>
      <button className="button wide" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  );
}

const MPIN_STEPS = ['current', 'next', 'again'] as const;

/** Old MPIN, new MPIN twice, then the account password to seal it. */
export function MpinSheet({ onDone }: { onDone(): void }) {
  const { notify } = useApp();
  const [step, setStep] = useState(0);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await request('/auth/change-mpin', { method: 'POST', body: JSON.stringify({ password, oldMpin: current, newMpin: next }) });
      unlock.clear();
      onDone();
      notify('MPIN changed.');
    } catch (reason) {
      setError({ message: messageOf(reason) });
      setBusy(false);
    }
  }

  if (step < MPIN_STEPS.length) {
    return (
      <>
        <p className="sheet-note">{['Enter your current MPIN.', 'Enter a new one.', 'Enter the new one again.'][step]}</p>
        <MpinPad
          key={step}
          error={error}
          onComplete={(mpin) => {
            setError(null);
            if (step === 0) setCurrent(mpin);
            if (step === 1) setNext(mpin);
            if (step === 2 && mpin !== next) {
              setError({ message: 'Those didn’t match. Choose the new one again.' });
              setStep(1);
              return;
            }
            setStep(step + 1);
          }}
        />
      </>
    );
  }
  return (
    <form onSubmit={submit}>
      <PasswordField label="Account password" value={password} onChange={setPassword} autoComplete="current-password" autoFocus />
      <p className="field-error" role="alert">{error?.message}</p>
      <button className="button wide" disabled={busy || !password}>{busy ? 'Saving…' : 'Change MPIN'}</button>
      {error && <button type="button" className="text-button" onClick={() => { setError(null); setStep(0); }}>Enter the MPINs again</button>}
    </form>
  );
}
