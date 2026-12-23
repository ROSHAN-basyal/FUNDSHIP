import { useEffect, useRef, useState } from 'react';
import { Delete } from 'lucide-react';

/** Four dots and a keypad. Submits by itself on the fourth digit. */
export function MpinPad({ onComplete, busy, error }: {
  onComplete(mpin: string): void;
  busy?: boolean;
  /** Changing this clears the digits and shakes the dots. */
  error?: { message: string } | null;
}) {
  const [digits, setDigits] = useState('');
  const value = useRef('');
  const complete = useRef(onComplete);
  complete.current = onComplete;

  const update = (next: string) => {
    value.current = next;
    setDigits(next);
    if (next.length === 4) complete.current(next);
  };
  const press = (digit: string) => {
    if (busy || value.current.length >= 4) return;
    update(value.current + digit);
  };
  const erase = () => { if (!busy) update(value.current.slice(0, -1)); };

  const handlers = useRef({ press, erase });
  handlers.current = { press, erase };
  useEffect(() => {
    const type = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^\d$/.test(event.key)) handlers.current.press(event.key);
      else if (event.key === 'Backspace') handlers.current.erase();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', type);
    return () => window.removeEventListener('keydown', type);
  }, []);
  useEffect(() => {
    if (!error) return;
    value.current = '';
    setDigits('');
  }, [error]);

  return (
    <div className="mpin">
      <div
        className={`mpin-dots${error && !digits ? ' shake' : ''}${busy ? ' busy' : ''}`}
        role="img"
        aria-label={`${digits.length} of 4 digits entered`}
      >
        {[0, 1, 2, 3].map((index) => <i key={index} className={index < digits.length ? 'on' : ''} />)}
      </div>
      <p className="field-error" role="alert">{!digits && error ? error.message : ''}</p>
      <p className="meta mpin-type">Type your 4 digits.</p>
      <div className="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <button type="button" key={digit} onClick={() => press(digit)}>{digit}</button>
        ))}
        <span />
        <button type="button" onClick={() => press('0')}>0</button>
        <button type="button" onClick={erase} aria-label="Delete last digit"><Delete size={24} /></button>
      </div>
    </div>
  );
}
