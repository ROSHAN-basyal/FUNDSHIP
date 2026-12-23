import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, login, request, session } from '../lib/api';
import { isApple } from '../lib/browser';
import { InstallSteps, useInstallWay } from './Install';
import { Logo } from './Logo';
import { MpinPad } from './MpinPad';
import { Sheet, usePresence } from './Sheet';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Try again.');

function Entry({ title, note, children }: { title: string; note: ReactNode; children: ReactNode }) {
  return (
    <main className="entry">
      <Logo size={44} />
      <h1>{title}</h1>
      <p className="entry-note">{note}</p>
      {children}
    </main>
  );
}

export function PasswordField({ label, value, onChange, autoComplete, autoFocus }: {
  label: string;
  value: string;
  onChange(value: string): void;
  autoComplete: 'current-password' | 'new-password';
  autoFocus?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="field">
      <span>{label}</span>
      <div>
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          data-autofocus={autoFocus || undefined}
        />
        <button type="button" className="text-button" onClick={() => setVisible((now) => !now)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
    </label>
  );
}

/** Before signing in, because an iPhone keeps the app on the Home Screen apart from the browser. */
function GetTheApp() {
  const way = useInstallWay();
  const [open, setOpen] = useState(false);
  const { shown, leaving } = usePresence(open || undefined);
  if (!isApple) return <a href="/download">Get the Android app</a>;
  if (!way) return null;
  return (
    <>
      <button type="button" className="link" onClick={() => setOpen(true)}>Put it on your Home Screen</button>
      {shown && <Sheet title="Put it on your Home Screen" leaving={leaving} onClose={() => setOpen(false)}><InstallSteps /></Sheet>}
    </>
  );
}

export function SignIn({ message, onSignedIn }: { message?: string; onSignedIn(password: string): Promise<void> }) {
  const [credentialId, setCredentialId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(message || '');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!credentialId.trim() || !password) {
      setError('Enter your ID and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await login(credentialId.trim(), password);
      await onSignedIn(password);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Entry title="Fundship" note="Remember who paid, so nobody has to ask.">
      <form onSubmit={submit}>
        <label className="field">
          <span>Your ID</span>
          <div>
            <input
              value={credentialId}
              onChange={(event) => setCredentialId(event.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
            />
          </div>
        </label>
        <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        <p className="field-error" role="alert">{error}</p>
        <button className="button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="entry-foot">No ID yet? Ask the person who runs your beta. <GetTheApp /></p>
    </Entry>
  );
}

const useAnotherAccount = () => {
  session.clear();
  location.reload();
};

export function FirstPassword({ initialPassword, onDone }: { initialPassword: string; onDone(): Promise<void> }) {
  const [current, setCurrent] = useState(initialPassword);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Someone who just signed in has already typed the issued password.
  const askCurrent = !initialPassword;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    if (next === current) {
      setError('Choose something different from the password you were given.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword: current, newPassword: next }),
      });
      await onDone();
    } catch (reason) {
      setError(messageOf(reason));
      setBusy(false);
    }
  }

  return (
    <Entry title="Choose your password" note="It replaces the one you were given. Use at least 8 characters.">
      <form onSubmit={submit}>
        {askCurrent && <PasswordField label="Password you were given" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />}
        <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" autoFocus={!askCurrent} />
        <p className="field-error" role="alert">{error}</p>
        <button className="button" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
      </form>
      <button type="button" className="text-button" onClick={useAnotherAccount}>Use another account</button>
    </Entry>
  );
}

export function FirstMpin({ onDone }: { onDone(): Promise<void> }) {
  const [first, setFirst] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string } | null>(null);

  async function complete(mpin: string) {
    if (!first) {
      setError(null);
      setFirst(mpin);
      return;
    }
    if (mpin !== first) {
      setFirst('');
      setError({ message: 'Those didn’t match. Start again.' });
      return;
    }
    setBusy(true);
    try {
      await request('/auth/set-mpin', { method: 'POST', body: JSON.stringify({ newMpin: mpin }) });
      await onDone();
    } catch (reason) {
      setBusy(false);
      setFirst('');
      setError({ message: reason instanceof ApiError ? reason.message : messageOf(reason) });
    }
  }

  return (
    <Entry
      title={first ? 'Enter it once more' : 'Choose a 4-digit MPIN'}
      note="You’ll enter it when you confirm that you owe someone."
    >
      <MpinPad key={first ? 'again' : 'first'} onComplete={complete} busy={busy} error={error} />
      <button type="button" className="text-button" onClick={useAnotherAccount}>Use another account</button>
    </Entry>
  );
}
