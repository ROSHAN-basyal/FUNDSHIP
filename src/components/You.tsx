import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../lib/app';
import { isAndroid, isApple } from '../lib/browser';
import {
  disableNotifications, enableNotifications, installPwa, webPushState, type WebPushState,
} from '../lib/pwa';
import { AddPerson } from './AddPerson';
import { Avatar } from './Avatar';
import { useInstallWay } from './Install';
import { SureButton } from './Requests';

function readPhoto(file: File) {
  return new Promise<string>((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const side = Math.min(image.width, image.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 192;
      canvas.getContext('2d')?.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file isn’t a picture this browser can open.'));
    };
    image.src = url;
  });
}

function NotificationsRow() {
  const { notify } = useApp();
  const [state, setState] = useState<WebPushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void webPushState().then(setState); }, []);
  const usable = Boolean(state?.available && state.configured);
  async function toggle() {
    setBusy(true);
    try {
      if (state?.subscribed) await disableNotifications();
      else await enableNotifications();
      setState(await webPushState());
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Couldn’t change notifications.', 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <label className="switch-row">
      <span>
        Notifications
        <small>{state?.explanation || 'When someone says they lent you money'}</small>
      </span>
      <input type="checkbox" role="switch" checked={Boolean(state?.subscribed)} disabled={!usable || busy} onChange={() => void toggle()} />
    </label>
  );
}

function InstallRow() {
  const { go } = useApp();
  const way = useInstallWay();
  if (!way) return null;
  return (
    <button type="button" className="row" onClick={() => (way === 'ask' ? void installPwa() : go({ page: 'you', sheet: 'install' }))}>
      <span className="row-name">{isApple || isAndroid ? 'Put Fundship on your Home Screen' : 'Install Fundship on this computer'}</span>
    </button>
  );
}

export function YouPage() {
  const { data, back, go, run, notify, signOut } = useApp();
  const { user } = data;
  const file = useRef<HTMLInputElement>(null);

  async function choosePhoto(chosen?: File) {
    if (!chosen) return;
    try {
      await run({ path: '/profile', body: { profilePhoto: await readPhoto(chosen) }, done: 'Photo saved.' });
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Couldn’t use that picture.', 'error');
    }
  }

  async function copyId() {
    try {
      await navigator.clipboard.writeText(user.credentialId);
      notify('ID copied.');
    } catch {
      notify(`Your ID is ${user.credentialId}`);
    }
  }

  return (
    <main className="page halves">
      <header className="bar">
        <button type="button" className="icon-button" onClick={back} aria-label="Back"><ArrowLeft size={22} /></button>
        <h1>You</h1>
      </header>
      <div>
        <section className="panel profile">
          <button type="button" className="photo" onClick={() => file.current?.click()} aria-label="Change your photo">
            {user.profilePhoto ? <img src={user.profilePhoto} alt="" /> : <Avatar name={user.name} />}
          </button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.target.value = ''; }} />
          <p>
            <b>{user.name}</b>
            <span>Your ID is {user.credentialId}</span>
          </p>
          <button type="button" className="text-button" onClick={() => void copyId()} aria-label="Copy your ID">Copy</button>
        </section>
        <section>
          <h2>Add someone</h2>
          <AddPerson />
        </section>
      </div>
      <section>
        <h2>Settings</h2>
        <div className="panel rows">
          <NotificationsRow />
          <InstallRow />
          <button type="button" className="row" onClick={() => go({ page: 'you', sheet: 'mpin' })}><span className="row-name">Change MPIN</span></button>
          <button type="button" className="row" onClick={() => go({ page: 'you', sheet: 'password' })}><span className="row-name">Change password</span></button>
          {!isApple && <a className="row" href="/download"><span className="row-name">Get the Android app</span></a>}
        </div>
        <div className="section-foot">
          <SureButton className="button quiet wide" label="Sign out" sure="Tap again to sign out" onSure={() => void signOut()} />
        </div>
      </section>
    </main>
  );
}
