import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../lib/app';
import { day, money } from '../lib/format';
import { historyWith, peopleWithBalances } from '../lib/ledger';
import type { Lend } from '../types';
import { Avatar } from './Avatar';
import { LendButton } from './LendButton';
import { BalanceTile } from './Money';
import { Breakdown, LendRequest } from './Requests';

function Entry({ lend }: { lend: Lend }) {
  const { data } = useApp();
  const [open, setOpen] = useState(false);
  const youLent = lend.payeeId === data.user.id;
  const status = lend.status === 'discarded' ? 'declined' : lend.status === 'pending' ? 'not confirmed yet' : '';
  const isSplit = (lend.splitBreakdown?.length || 0) > 1;
  const content = (
    <>
      <span className="row-name">
        {lend.purpose}
        <small>{[youLent ? 'you lent' : 'lent you', day(lend.createdAt), isSplit && `split ${lend.splitBreakdown!.length} ways`, status].filter(Boolean).join(' · ')}</small>
      </span>
      <span className={`row-amount ${lend.status === 'verified' ? (youLent ? 'owed' : 'owe') : 'idle'}${lend.status === 'discarded' ? ' void' : ''}`}>
        <b>{money(lend.amount)}</b>
      </span>
    </>
  );
  if (!isSplit) return <li className="row">{content}</li>;
  return (
    <li>
      <button type="button" className="row" aria-expanded={open} onClick={() => setOpen((now) => !now)}>{content}</button>
      {open && <Breakdown lend={lend} />}
    </li>
  );
}

export function PersonPage({ id }: { id: string }) {
  const { data, back } = useApp();
  const person = peopleWithBalances(data).find((item) => item.id === id);
  const history = historyWith(data, id);
  const toConfirm = history.filter((item) => item.status === 'pending' && item.payerId === data.user.id);
  const rest = history.filter((item) => !toConfirm.includes(item));

  return (
    <main className="page person">
      <header className="bar">
        <button type="button" className="icon-button" onClick={back} aria-label="Back"><ArrowLeft size={22} /></button>
        {person && <><Avatar name={person.name} /><h1>{person.name}</h1><LendButton personId={person.id} /></>}
      </header>
      {!person ? (
        <section className="panel first-steps"><h1>This person isn’t in your list.</h1><p>They may have been removed, or the link is old.</p></section>
      ) : (
        <>
          <div className="side">
            <section className="tiles">
              <BalanceTile
                label={person.amount > 0 ? 'Owes you' : person.amount < 0 ? 'You owe them' : 'You two are settled'}
                balance={person.amount}
              />
            </section>
            {toConfirm.length > 0 && (
              <section>
                <h2>For you to confirm <span className="count">{toConfirm.length}</span></h2>
                {toConfirm.map((lend) => <LendRequest key={lend.id} lend={lend} />)}
              </section>
            )}
          </div>
          <section className="main">
            <h2>History</h2>
            {rest.length === 0
              ? <p className="empty">Nothing yet. What you lend each other shows up here.</p>
              : <ul className="panel rows">{rest.map((lend) => <Entry key={lend.id} lend={lend} />)}</ul>}
          </section>
        </>
      )}
    </main>
  );
}
