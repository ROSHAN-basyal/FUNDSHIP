import { ChevronRight, X } from 'lucide-react';
import { newsSeen, type News } from '../lib/news';

/** One line at the top of Home when there is a new version, until you have read it or put it away. */
export function NewsHint({ news, onOpen }: { news: News; onOpen(): void }) {
  return (
    <section className="panel hint">
      <button type="button" className="row" onClick={onOpen}>
        <span className="row-name">{news.outdated ? 'A new version is ready' : 'What’s new'}<small>{news.title}</small></span>
        <ChevronRight size={19} aria-hidden="true" />
      </button>
      <button type="button" className="icon-button" aria-label="Not now" onClick={newsSeen}><X size={20} /></button>
    </section>
  );
}

export function NewsSheet({ news, onDone }: { news: News; onDone(): void }) {
  return (
    <>
      <ul className="panel rows news">
        {news.notes.map((note) => <li className="row" key={note}>{note}</li>)}
      </ul>
      <button
        type="button"
        className="button wide"
        onClick={() => {
          newsSeen();
          onDone();
          // After Back has settled, so the new version opens on the page and not on this sheet.
          if (news.outdated) window.setTimeout(() => location.reload(), 300);
        }}
      >
        {news.outdated ? 'Update now' : 'Got it'}
      </button>
    </>
  );
}
