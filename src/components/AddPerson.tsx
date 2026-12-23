import { useState, type FormEvent } from 'react';
import { useApp } from '../lib/app';

export function AddPerson() {
  const { data, run } = useApp();
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = data.connectionRequests.filter((item) => item.outgoing);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!id.trim()) return;
    setBusy(true);
    if (await run({ path: '/connections/request', body: { credentialId: id.trim() }, done: 'Sent. They’ll appear here once they accept.' })) setId('');
    setBusy(false);
  }

  return (
    <>
      <form className="add-person" onSubmit={submit}>
        <input
          value={id}
          onChange={(event) => setId(event.target.value)}
          placeholder="Their Fundship ID"
          aria-label="Their Fundship ID"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="send"
        />
        <button className="button small" disabled={busy || !id.trim()}>Add</button>
      </form>
      {waiting.map((item) => (
        <p className="meta" key={item.id}>Waiting for {item.person.name} to accept</p>
      ))}
    </>
  );
}
