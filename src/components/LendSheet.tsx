import { useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { useApp } from '../lib/app';
import { grouped, listNames, money, shortName } from '../lib/format';
import { peopleByRecency } from '../lib/ledger';
import { submitPaymentRequest } from '../lib/offlineQueue';
import { equalShares, MAX_AMOUNT, MAX_PURPOSE_LENGTH } from '../lib/shares';
import { QuickNotes, useQuickNotes } from './QuickNotes';

type Draft = {
  amount: string;
  people: string[];
  /** Off means one person. On means several, and usually you as well. */
  split: boolean;
  withMe: boolean;
  /** Typed shares, keyed by person. Unset means an even split. */
  custom?: Record<string, string>;
  purpose: string;
};

const EMPTY: Draft = { amount: '', people: [], split: false, withMe: true, purpose: '' };
const SEARCH_FROM = 10;
/** Survives closing the sheet, so nothing you typed is lost by accident. */
const unsent = { lend: EMPTY, quick: EMPTY };

/** Safari only sends while the app is open. Other browsers also do it in the background. */
const savedNote = 'SyncManager' in window
  ? 'Saved. It goes out when you’re back online.'
  : 'Saved. Open Fundship when you’re back online to send it.';

/** Tapping a choice should not close the keyboard of the field you were in. */
const keepKeyboard = (event: MouseEvent) => event.preventDefault();

const digits = (value: string) => value.replace(/\D/g, '').replace(/^0+/, '').slice(0, String(MAX_AMOUNT).length);

/** @param quick from the + beside someone: always one person, never a split */
export function LendSheet({ personId, quick, onDone }: { personId?: string; quick?: boolean; onDone(): void }) {
  const kind = quick ? 'quick' : 'lend';
  const { data, online, onData, notify } = useApp();
  const me = data.user.id;
  const [draft, setDraft] = useState<Draft>(() => {
    const known = new Set(data.connections.map((person) => person.id));
    const people = unsent[kind].people.filter((id) => known.has(id));
    if (!personId || people.includes(personId)) return { ...unsent[kind], people };
    return { ...EMPTY, people: known.has(personId) ? [personId] : [] };
  });
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const purposeField = useRef<HTMLInputElement>(null);
  const people = useRef<HTMLDivElement>(null);
  const notes = useQuickNotes(setError);
  const editing = Boolean(notes.draft);
  const wasEditing = useRef(false);
  useLayoutEffect(() => {
    // Back from the notes to the field they fill, without closing the keyboard.
    if (wasEditing.current && !editing) purposeField.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const change = (next: Partial<Draft>) => {
    setError('');
    setDraft((current) => (unsent[kind] = { ...current, ...next }));
  };

  const connections = useMemo(() => {
    const byRecency = peopleByRecency(data);
    // Whoever is chosen comes first, so you see them without swiping.
    // The order stays put while the sheet is open, so names never jump.
    const first = (id: string) => (id === personId ? 2 : Number(draft.people.includes(id)));
    return [...byRecency].sort((a, b) => first(b.id) - first(a.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const name = (id: string) => shortName(data.connections.find((person) => person.id === id)?.name || '', data.connections);
  const visible = connections.filter((person) =>
    draft.people.includes(person.id) || person.name.toLowerCase().includes(search.trim().toLowerCase()));

  const pick = (id: string) => change({
    people: !draft.split ? [id] : draft.people.includes(id) ? draft.people.filter((other) => other !== id) : [...draft.people, id],
  });

  const total = Number(draft.amount || 0);
  const withMe = draft.split && draft.withMe && draft.people.length > 0;
  const ids = withMe ? [me, ...draft.people] : draft.people;
  const isSplit = ids.length > 1;
  const custom = isSplit ? draft.custom : undefined;
  const typed = draft.people.reduce((sum, id) => sum + Number(custom?.[id] || 0), 0);
  const shares: Record<string, number> = custom
    ? { ...Object.fromEntries(draft.people.map((id) => [id, Number(custom[id] || 0)])), ...(withMe ? { [me]: total - typed } : {}) }
    : equalShares(total, ids, me);
  const leftover = total - typed;

  // Whoever keeps the leftover rupees of an even split, when there are any.
  const each = Math.min(...ids.map((id) => shares[id] || 0));
  const more = ids.find((id) => shares[id] > each);
  const summary = custom
    ? withMe
      ? `You: ${leftover < 0 ? '−' : ''}${money(leftover)}`
      : leftover === 0 ? 'All shared out' : `${money(leftover)} ${leftover > 0 ? 'still to share out' : 'too much'}`
    : !total
      ? 'The same for everyone'
      : `${money(each)} each${more ? `, ${more === me ? 'you' : name(more)} ${money(shares[more])}` : ''}`;

  const problem = !total
    ? 'Enter how much.'
    : draft.people.length === 0
      ? 'Choose who it was for.'
      : !draft.purpose.trim()
        ? 'Say what it was for.'
        : custom && draft.people.some((id) => !shares[id])
          ? 'Give everyone an amount.'
          : custom && withMe && leftover < 1
            ? `Those add up to more than ${money(total)}.`
            : custom && !withMe && leftover !== 0
              ? leftover > 0 ? `${money(leftover)} still to share out.` : `${money(leftover)} too much.`
              : !custom && total < ids.length
                ? 'That’s less than रु 1 each.'
                : '';

  const owed = draft.people.reduce((sum, id) => sum + (shares[id] || 0), 0);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    void notes.done();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    const purpose = draft.purpose.trim();
    const names = listNames(draft.people.map(name));
    try {
      const result = await submitPaymentRequest({
        userId: me,
        ...(isSplit
          ? {
            kind: 'split' as const,
            path: '/payments/split' as const,
            payload: {
              purpose,
              totalAmount: total,
              mode: custom ? 'manual' : 'equal',
              participants: ids.map((userId) => ({ userId, amount: shares[userId] })),
            },
          }
          : {
            kind: 'lend' as const,
            path: '/payments/lend' as const,
            payload: { borrowerId: draft.people[0], amount: total, purpose },
          }),
        label: names,
        amount: owed,
        purpose,
        online,
      });
      if (result.data) onData(result.data);
      unsent[kind] = EMPTY;
      onDone();
      notify(result.queued ? savedNote : `Sent. ${names} will confirm it.`);
    } catch (reason) {
      // The sheet stays open with everything still filled in.
      setError(reason instanceof Error ? reason.message : 'Couldn’t send that. Try again.');
      setBusy(false);
    }
  }

  return (
    <form className="lend" onSubmit={submit}>
      <label className="field lend-amount">
        <div>
          <i aria-hidden="true">रु</i>
          <input
            value={draft.amount ? grouped(total) : ''}
            onChange={(event) => change({ amount: digits(event.target.value) })}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || draft.purpose) return;
              event.preventDefault();
              purposeField.current?.focus();
            }}
            inputMode="numeric"
            placeholder="0"
            aria-label="Amount in rupees"
            autoComplete="off"
            data-autofocus
          />
          <span aria-hidden="true">Amount</span>
        </div>
      </label>

      <div className="field-group">
        <div className="field-head">
          <span id="lend-to">Who was it for?</span>
          {!quick && (
            <label className="split-switch" onMouseDown={keepKeyboard}>
              Split
              <input
                type="checkbox"
                role="switch"
                aria-label="Split with several people"
                checked={draft.split}
                onChange={(event) => {
                  people.current?.scrollTo({ left: 0, behavior: 'smooth' });
                  change(event.target.checked
                    ? { split: true }
                    : { split: false, withMe: true, custom: undefined, people: draft.people.slice(0, 1) });
                }}
              />
            </label>
          )}
        </div>
        <div className="chips swipe" ref={people} role="group" aria-labelledby="lend-to" onMouseDown={keepKeyboard}>
          {connections.length > SEARCH_FROM && (
            <input
              className="lend-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onMouseDown={(event) => event.stopPropagation()}
              placeholder="Find"
              aria-label="Find someone"
            />
          )}
          {draft.split && (
            <button type="button" aria-pressed={draft.withMe} onClick={() => change({ withMe: !draft.withMe })}>You</button>
          )}
          {visible.map((person) => {
            const on = draft.people.includes(person.id);
            return (
              <button
                type="button"
                key={person.id}
                aria-pressed={on}
                onClick={(event) => {
                  event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
                  pick(person.id);
                }}
              >
                {shortName(person.name, data.connections)}
              </button>
            );
          })}
          {visible.length === 0 && <span className="meta">Nobody by that name.</span>}
        </div>
      </div>

      <div className={`fold${isSplit ? ' open' : ''}`}>
        <div inert={!isSplit}>
          <div className="lend-split">
            <span className={custom && leftover < 0 ? 'owe' : ''} aria-live="polite">{summary}</span>
            <button
              type="button"
              className="text-button"
              onMouseDown={keepKeyboard}
              onClick={() => change({
                custom: custom
                  ? undefined
                  : Object.fromEntries(draft.people.map((id) => [id, shares[id] ? String(shares[id]) : ''])),
              })}
            >
              {custom ? 'Split evenly' : 'Set different amounts'}
            </button>
          </div>
          {custom && (
            <div className="lend-shares swipe">
              {draft.people.map((id) => (
                <label key={id}>
                  <span>{name(id)}</span>
                  <i aria-hidden="true">रु</i>
                  <input
                    value={custom[id] ? grouped(Number(custom[id])) : ''}
                    onChange={(event) => change({ custom: { ...custom, [id]: digits(event.target.value) } })}
                    inputMode="numeric"
                    placeholder="0"
                    aria-label={`${name(id)}’s share`}
                    autoComplete="off"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="field">
        <div className="field-box">
          <input
            ref={purposeField}
            className="lend-purpose"
            value={draft.purpose}
            onChange={(event) => change({ purpose: event.target.value })}
            maxLength={MAX_PURPOSE_LENGTH}
            placeholder="What was it for?"
            aria-label="What it was for"
            enterKeyHint="send"
            autoComplete="off"
          />
        </div>
        <QuickNotes notes={notes} value={draft.purpose} onPick={(purpose) => change({ purpose })} />
      </div>

      <div className="lend-foot">
        <p className="field-error" role="alert">{error}</p>
        <button className="button wide" disabled={busy} aria-disabled={Boolean(problem)}>
          {busy ? 'Sending…' : owed > 0 && !problem ? `Lend ${money(owed)}` : 'Lend'}
        </button>
      </div>
    </form>
  );
}
