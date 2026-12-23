import { useState } from 'react';
import { useApp } from '../lib/app';

const SUGGESTED = ['Dinner', 'Cab', 'Tea', 'Groceries'];
const COUNT = 4;
const LENGTH = 24;

/** Your own notes for "What was it for?": one tap fills the field, Edit changes them. */
export function useQuickNotes(onProblem: (message: string) => void) {
  const { data, run } = useApp();
  const saved = data.user.quickNotes ?? SUGGESTED;
  const [draft, setDraft] = useState<string[]>();
  const [saving, setSaving] = useState<string[]>();

  return {
    notes: saving ?? saved,
    draft,
    edit: () => setDraft(Array.from({ length: COUNT }, (_, index) => saved[index] || '')),
    type: (index: number, value: string) => setDraft((now) => now?.map((note, at) => (at === index ? value : note))),
    async done() {
      if (!draft) return;
      const next = [...new Set(draft.map((note) => note.trim()).filter(Boolean))];
      setDraft(undefined);
      if (next.join('\n') === saved.join('\n')) return;
      // Shown right away. If saving fails, what you typed comes back.
      setSaving(next);
      const ok = await run({ path: '/profile', body: { quickNotes: next } });
      setSaving(undefined);
      if (ok) return;
      setDraft(draft);
      onProblem('Couldn’t save your quick notes. Check your connection and try again.');
    },
  };
}

export function QuickNotes({ notes, value, onPick }: {
  notes: ReturnType<typeof useQuickNotes>;
  value: string;
  onPick(note: string): void;
}) {
  const { draft } = notes;
  return (
    <div className="notes-line">
      {draft ? (
        <div className="notes swipe" key="fields">
          {draft.map((note, index) => (
            <input
              key={index}
              value={note}
              onChange={(event) => notes.type(index, event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                const next = event.currentTarget.nextElementSibling;
                if (next instanceof HTMLInputElement) next.focus();
                else void notes.done();
              }}
              maxLength={LENGTH}
              placeholder={`Note ${index + 1}`}
              aria-label={`Quick note ${index + 1}`}
              enterKeyHint={index < COUNT - 1 ? 'next' : 'done'}
              autoComplete="off"
              autoFocus={index === 0}
            />
          ))}
        </div>
      ) : (
        // Keeps the keyboard where it is while you tap.
        <div className="notes swipe" key="notes" role="group" aria-label="Quick notes" onMouseDown={(event) => event.preventDefault()}>
          {notes.notes.length === 0 && <span className="meta">Quick notes</span>}
          {notes.notes.map((note) => (
            <button
              type="button"
              key={note}
              aria-pressed={value.trim() === note}
              onClick={(event) => {
                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
                onPick(value.trim() === note ? '' : note);
              }}
            >
              {note}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="text-button"
        aria-label={draft ? 'Save quick notes' : 'Edit quick notes'}
        onClick={() => (draft ? void notes.done() : notes.edit())}
      >
        {draft ? 'Done' : 'Edit'}
      </button>
    </div>
  );
}
