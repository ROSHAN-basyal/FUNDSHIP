import { useEffect, useState, type ReactNode } from 'react';
import { EllipsisVertical, House, Plus, Share, SquarePlus, X } from 'lucide-react';
import { isAndroid, isApple, isInsideAnotherApp } from '../lib/browser';
import { installPwa, installWay } from '../lib/pwa';

const LATER = 'fundship-install-later';

/** Keeps up with the browser, which offers installing a moment after the page has opened. */
export function useInstallWay() {
  const [way, setWay] = useState(installWay);
  useEffect(() => {
    const refresh = () => setWay(installWay());
    refresh();
    window.addEventListener('fundship-install-changed', refresh);
    return () => window.removeEventListener('fundship-install-changed', refresh);
  }, []);
  return way;
}

type Step = [icon: ReactNode, what: ReactNode, detail: string];

const APPLE: Step[] = [
  [<Share key="i" size={21} />, <>Tap <b>Share</b></>, 'At the edge of the screen. If you don’t see it, tap ••• first.'],
  [<SquarePlus key="i" size={21} />, <>Tap <b>Add to Home Screen</b></>, 'Scroll down a little to find it.'],
  [<House key="i" size={21} />, <>Open Fundship from there</>, 'You sign in once more. After that it stays signed in.'],
];

const ANDROID: Step[] = [
  [<EllipsisVertical key="i" size={21} />, <>Open your browser’s <b>menu</b></>, 'The three dots or lines at the top or bottom.'],
  [<Plus key="i" size={21} />, <>Tap <b>Add to Home screen</b></>, 'Some browsers call it Install app.'],
  [<House key="i" size={21} />, <>Open Fundship from there</>, 'It opens on its own, without the browser around it.'],
];

/** The taps it takes, for browsers that cannot ask by themselves. */
export function InstallSteps({ apple = isApple }: { apple?: boolean }) {
  return (
    <>
      {isInsideAnotherApp && (
        <p className="install-first">You opened this inside another app. Open it in <b>{isApple ? 'Safari' : 'Chrome'}</b> first, then:</p>
      )}
      <ol className="panel rows install-steps">
        {(apple ? APPLE : ANDROID).map(([icon, what, detail], index) => (
          <li className="row" key={index}>
            <span className="install-icon" aria-hidden="true">{icon}</span>
            <span className="row-name"><span>{what}</span><small>{detail}</small></span>
          </li>
        ))}
      </ol>
    </>
  );
}

/** One quiet line on Home, until you install it or put it away. */
export function InstallHint({ onSteps }: { onSteps(): void }) {
  const way = useInstallWay();
  const [later, setLater] = useState(() => localStorage.getItem(LATER) === '1');
  if (!way || later || !(isApple || isAndroid)) return null;
  return (
    <section className="panel hint">
      <button type="button" className="row" onClick={() => (way === 'ask' ? void installPwa() : onSteps())}>
        <span className="row-name">Put Fundship on your Home Screen<small>Opens like an app{isApple ? ', and can notify you' : ''}</small></span>
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Not now"
        onClick={() => {
          localStorage.setItem(LATER, '1');
          setLater(true);
        }}
      >
        <X size={20} />
      </button>
    </section>
  );
}
