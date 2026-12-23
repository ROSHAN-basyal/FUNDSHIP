import { useEffect } from 'react';
import { isAndroid, isApple } from '../lib/browser';
import { isStandalonePwa } from '../lib/pwa';
import { Avatar } from './Avatar';
import { InstallSteps } from './Install';
import { Logo } from './Logo';
import { BalanceTile } from './Money';
import './download-page.css';

/** Describes the APK behind VITE_ANDROID_APK_URL. Update when publishing. */
const release = {
  version: '3.0-native',
  versionCode: 6,
  fileSize: '4.1 MB',
  minimumAndroid: 'Android 7.0 or newer',
  sha256: '2e50e516997c5f8e7ff5a6c89bcec354eaa32356856015c24efe8924dbfe1152',
};

const STEPS = [
  ['Download the file', 'Your browser saves it like any other download.'],
  ['Allow the installation', 'Android asks once whether your browser may install apps.'],
  ['Sign in', 'Use the ID you were given. You choose your own password and MPIN.'],
];

/** The app's own Home screen, drawn with the app's own styles. */
function Preview() {
  return (
    <div className="download-preview" role="img" aria-label="Fundship showing that you are owed रु 4,250 and owe रु 1,200">
      <div aria-hidden="true">
        <p className="bar"><span className="wordmark"><Logo size={25} /> Fundship</span></p>
        <div className="tiles">
          <BalanceTile label="You’re owed" balance={4250} />
          <BalanceTile label="You owe" balance={-1200} />
        </div>
        <div className="panel rows">
          {[
            ['Asmita Rai', 'owes you', 'रु 2,400', 'owed'],
            ['Bikash Thapa', 'owes you', 'रु 1,850', 'owed'],
            ['Nisha Lama', 'you owe', 'रु 1,200', 'owe'],
          ].map(([name, note, amount, tone]) => (
            <div className="row" key={name}>
              <Avatar name={name} />
              <span className="row-name">{name}<small>{note}</small></span>
              <span className={`row-amount ${tone}`}><b>{amount}</b></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DownloadPage() {
  const url = String(import.meta.env.VITE_ANDROID_APK_URL || '').trim();
  const ready = /^https:\/\/.+\.supabase\.co\/storage\/v1\/object\/public\//i.test(url);
  useEffect(() => {
    const title = document.title;
    document.title = isApple ? 'Fundship for iPhone' : isAndroid ? 'Fundship for Android' : 'Get Fundship';
    return () => { document.title = title; };
  }, []);

  return (
    <div className="download">
      <header className="bar">
        <a className="wordmark" href="/"><Logo /> Fundship</a>
        <a className="text-button" href="/">Use it in the browser</a>
      </header>
      <main>
        <section className="download-top">
          <div>
            <h1>Remember who paid, so nobody has to ask.</h1>
            <p>
              Say what you lent and to whom. They confirm it, and both of you see the same balance.
              Split a dinner or a cab with anyone you’re connected to.
            </p>
            {isApple ? (
              <>
                <a className="button" href="/">Open Fundship</a>
                <p className="meta">Nothing to download. It runs from your Home Screen.</p>
              </>
            ) : (
              <>
                {ready
                  ? <a className="button" href={url} rel="noopener">Download for Android</a>
                  : <span className="button" aria-disabled="true">Android download coming soon</span>}
                <p className="meta">{release.fileSize} · {release.minimumAndroid} · Version {release.version}</p>
              </>
            )}
          </div>
          <Preview />
        </section>
        {!isApple && <section className="download-steps">
          <h2>Installing it on Android</h2>
          <ol>
            {STEPS.map(([title, detail]) => <li key={title}><h3>{title}</h3><p>{detail}</p></li>)}
          </ol>
          <p className="meta">
            Have an older Fundship? Remove it once first, including from Private Space or cloned profiles. Your account and balances stay.
          </p>
        </section>}
        {!isAndroid && !isStandalonePwa() && (
          <section className="download-apple">
            <h2>{isApple ? 'Put it on your Home Screen' : 'On an iPhone or iPad'}</h2>
            {!isApple && <p>Open this site in Safari there, then:</p>}
            <InstallSteps apple />
          </section>
        )}
        {!isApple && <section className="download-check">
          <h2>Check the file is ours</h2>
          <dl>
            <div><dt>Package</dt><dd>com.sajilo.split</dd></div>
            <div><dt>Version code</dt><dd>{release.versionCode}</dd></div>
            <div><dt>SHA-256</dt><dd>{release.sha256}</dd></div>
          </dl>
        </section>}
      </main>
    </div>
  );
}
