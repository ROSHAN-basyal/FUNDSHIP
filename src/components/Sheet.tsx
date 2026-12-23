import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { isStill } from '../lib/wide';

/** As long as the closing animation in styles.css. */
const leaveMs = () => (isStill() ? 120 : 240);

/** Keeps the last value around while its exit animation plays. */
export function usePresence<T>(value: T | undefined) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (value !== undefined) {
      setShown(value);
      return;
    }
    const timer = window.setTimeout(() => setShown(undefined), leaveMs());
    return () => clearTimeout(timer);
  }, [value]);
  return { shown: value ?? shown, leaving: value === undefined && shown !== undefined };
}

/** How much of the screen the on-screen keyboard covers, and how much it leaves. iPhones only tell it this way. */
function useKeyboardInset(target: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => {
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      target.current?.style.setProperty('--keyboard', `${Math.round(covered)}px`);
      target.current?.style.setProperty('--visible', `${Math.round(viewport.height)}px`);
    };
    measure();
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, [target]);
}

export function Sheet({ title, leaving, onClose, children }: {
  title: string;
  leaving?: boolean;
  onClose(): void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ y: number; time: number; moved: number } | null>(null);
  useKeyboardInset(dialog);

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) {
      element.showModal();
      // The browser would focus the Close button. Start where typing starts, or
      // on the sheet itself when there is nothing to type.
      (element.querySelector<HTMLElement>('[data-autofocus]') || element).focus({ preventScroll: true });
    }
    document.documentElement.classList.add('has-sheet');
    return () => {
      document.documentElement.classList.remove('has-sheet');
      element.close();
    };
  }, []);

  function release() {
    const state = drag.current;
    drag.current = null;
    const element = dialog.current!;
    element.classList.remove('dragging');
    if (!state) return;
    const speed = state.moved / Math.max(1, performance.now() - state.time);
    if (state.moved > 120 || (state.moved > 24 && speed > 0.5)) {
      // The exit animation continues from wherever the finger let go.
      element.style.setProperty('--from', `${state.moved}px`);
      onClose();
    }
    element.style.removeProperty('transform');
  }

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className={`sheet${leaving ? ' leaving' : ''}`}
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onPointerDown={(event) => { if (event.target === dialog.current) onClose(); }}
    >
      <div className="sheet-body">
        <header
          className="sheet-head"
          onPointerDown={(event) => {
            if (event.pointerType === 'mouse' || (event.target as Element).closest('button')) return;
            drag.current = { y: event.clientY, time: performance.now(), moved: 0 };
            event.currentTarget.setPointerCapture(event.pointerId);
            dialog.current!.classList.add('dragging');
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            drag.current.moved = Math.max(0, event.clientY - drag.current.y);
            dialog.current!.style.transform = `translateY(${drag.current.moved}px)`;
          }}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={22} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
