import { useState } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { useApp } from '../lib/app';
import { money } from '../lib/format';
import { peopleWithBalances, sentAndWaiting } from '../lib/ledger';
import { useNews } from '../lib/news';
import { AddPerson } from './AddPerson';
import { InstallHint } from './Install';
import { NewsHint } from './News';
import { LendButton } from './LendButton';
import { Logo } from './Logo';
import { Avatar } from './Avatar';
import { BalanceTile } from './Money';
import { ConnectRequest, LendRequest } from './Requests';

function Balance() {
  const { owedToYou, youOwe } = useApp().data.totals;
  return (
    <section className="tiles" aria-label="Your balance">
      <BalanceTile label="You’re owed" balance={owedToYou} />
      <BalanceTile label="You owe" balance={-youOwe} />
    </section>
  );
}

/** One request at a time. The rest, and what you sent yourself, are behind the button. */
function Requests() {
  const { data, route, queue, go } = useApp();
  const invites = data.connectionRequests.filter((item) => !item.outgoing);
  const lends = data.payments.incoming;
  const focused = lends.find((item) => item.id === route.request);
  const incoming = invites.length + lends.length;
  const outgoing = queue.length + sentAndWaiting(data).length + data.connectionRequests.length - invites.length;
  const nothing = incoming + outgoing === 0;
  const failed = queue.filter((item) => item.status === 'failed').length;
  const lend = focused || lends[0];
  return (
    <section className={nothing ? 'wide-only' : undefined}>
      {incoming > 0 ? (
        <>
          <h2>For you to confirm <span className="count">{incoming}</span></h2>
          {invites.length > 0 && !focused
            ? <ConnectRequest key={invites[0].id} request={invites[0]} />
            : <LendRequest key={`${lend.id}${focused ? ':focus' : ''}`} lend={lend} focus={Boolean(focused)} />}
        </>
      ) : (
        <div className="wide-only">
          <h2>For you to confirm</h2>
          <p className="panel empty">Nothing is waiting for you.</p>
        </div>
      )}
      {!nothing && (
        <button type="button" className="panel row to-requests" onClick={() => go({ page: 'requests' })}>
          <span className="row-name">
            Requests
            <small className={failed ? 'owe' : ''}>
              {failed ? `${failed} not sent` : [incoming && `${incoming} incoming`, outgoing && `${outgoing} outgoing`].filter(Boolean).join(' · ')}
            </small>
          </span>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

/** Remembered while you look at a person, so Back finds the list as you left it. */
let settledShown = false;

/** Only people with money open. The settled ones are one tap away. */
function People() {
  const { data, route, go } = useApp();
  const [all, setAll] = useState(settledShown);
  const people = peopleWithBalances(data);
  const open = people.filter((person) => person.amount !== 0);
  const settled = people.length - open.length;
  return (
    <section>
      <h2>People</h2>
      <ul className="panel rows">
        {(all ? people : open).map((person) => (
          <li key={person.id} className="person-row">
            <button type="button" className="row" onClick={() => go({ page: 'person', id: person.id })}>
              <Avatar name={person.name} />
              <span className="row-name">
                {person.name}
                <small>{person.amount > 0 ? 'owes you' : person.amount < 0 ? 'you owe' : 'settled'}</small>
              </span>
              {person.amount !== 0 && (
                <span className={`row-amount ${person.amount > 0 ? 'owed' : 'owe'}`}><b>{money(person.amount)}</b></span>
              )}
            </button>
            {person.amount !== 0 && (
              <button
                type="button"
                className="row-add"
                onClick={() => go({ ...route, sheet: 'quick', sheetId: person.id })}
                aria-label={`Lend to ${person.name}`}
              >
                <Plus size={18} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
        {settled > 0 && (
          <li>
            <button type="button" className="text-button more" aria-expanded={all} onClick={() => setAll(settledShown = !all)}>
              {all ? 'Hide' : 'Show'} {settled === 1 ? '1 settled person' : `${settled} settled people`}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

export function Home() {
  const { data, online, go } = useApp();
  const alone = data.connections.length === 0;
  const news = useNews();
  return (
    <main className="page home">
      <header className="bar">
        <span className="wordmark"><Logo size={25} /> Fundship</span>
        {!online && <span className="offline" role="status">Offline</span>}
        {!alone && <LendButton />}
        <button type="button" className="me" onClick={() => go({ page: 'you' })} aria-label="You, people and settings">
          {data.user.profilePhoto ? <img src={data.user.profilePhoto} alt="" /> : <Avatar name={data.user.name} />}
        </button>
      </header>
      {news && <NewsHint news={news} onOpen={() => go({ page: 'home', sheet: 'news' })} />}
      <div className="side"><Requests /></div>
      <div className="main">
        {!alone && <Balance />}
        {alone ? (
          <section className="panel first-steps">
            <h1>Who do you share money with?</h1>
            <p>Add someone by their Fundship ID. Once they accept, you can lend to them and split what you pay for.</p>
            <AddPerson />
            <p className="meta">Yours is <b>{data.user.credentialId}</b>, if they’d rather add you.</p>
          </section>
        ) : <People />}
      </div>
      {!news && <InstallHint onSteps={() => go({ page: 'home', sheet: 'install' })} />}
    </main>
  );
}
