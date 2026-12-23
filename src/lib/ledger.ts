import type { Bootstrap, Lend } from '../types';

export type Sent = {
  key: string;
  purpose: string;
  createdAt: string;
  /** Every share of this lend, whatever its status. */
  shares: Lend[];
  waiting: Lend[];
};

/** Lends you made that someone still has to confirm. A split is one entry. */
export function sentAndWaiting(data: Bootstrap): Sent[] {
  const groups = new Map<string, Lend[]>();
  for (const item of data.payments.outgoing) {
    const key = item.splitId || item.id;
    groups.set(key, [...(groups.get(key) || []), item]);
  }
  return [...groups].map(([key, waiting]) => ({
    key,
    waiting,
    purpose: waiting[0].purpose,
    createdAt: waiting[0].createdAt,
    shares: [
      ...waiting,
      ...data.transactions.filter((item) => item.splitId === key && item.initiatorId === data.user.id),
    ],
  }));
}

export type Person = { id: string; name: string; amount: number };

/** Everyone you can lend to: open balances first, then the rest by name. */
export function peopleWithBalances(data: Bootstrap): Person[] {
  const people = new Map<string, Person>(data.connections.map((person) => [
    person.id,
    { id: person.id, name: person.name, amount: 0 },
  ]));
  for (const item of data.ledger) {
    people.set(item.personId, {
      ...(people.get(item.personId) || { id: item.personId, name: item.name }),
      amount: item.amount,
    });
  }
  return [...people.values()].sort((a, b) =>
    Math.abs(b.amount) - Math.abs(a.amount) || a.name.localeCompare(b.name));
}

/** Connections, with the people you dealt with last at the front. */
export function peopleByRecency(data: Bootstrap) {
  const last = new Map<string, string>();
  for (const item of [...data.payments.incoming, ...data.payments.outgoing, ...data.transactions]) {
    const other = item.payerId === data.user.id ? item.payeeId : item.payerId;
    if (item.createdAt > (last.get(other) || '')) last.set(other, item.createdAt);
  }
  return [...data.connections].sort((a, b) =>
    (last.get(b.id) || '').localeCompare(last.get(a.id) || '') || a.name.localeCompare(b.name));
}

/** Everything between you and one person, newest first. */
export function historyWith(data: Bootstrap, personId: string) {
  const seen = new Map<string, Lend>();
  for (const item of [...data.payments.incoming, ...data.payments.outgoing, ...data.transactions]) {
    if (item.payerId === personId || item.payeeId === personId) seen.set(item.id, item);
  }
  return [...seen.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
