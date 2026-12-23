import { useEffect, useRef, useState } from 'react';
import { money } from '../lib/format';

/** An amount that rolls to its new value instead of jumping. */
export function RollingMoney({ amount }: { amount: number }) {
  const [shown, setShown] = useState(amount);
  const from = useRef(amount);
  useEffect(() => {
    const start = from.current;
    from.current = amount;
    if (start === amount) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(amount);
      return;
    }
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - began) / 620);
      const eased = 1 - (1 - progress) ** 4;
      setShown(Math.round(start + (amount - start) * eased));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      setShown(amount);
    };
  }, [amount]);
  return (
    <span className="figure" aria-label={money(amount)}>{money(shown)}</span>
  );
}

/** One side of a balance: green when it is owed to you, red when you owe it, plain at zero. */
export function BalanceTile({ label, balance }: { label: string; balance: number }) {
  return (
    <div className={`tile ${balance > 0 ? 'owed' : balance < 0 ? 'owe' : ''}`}>
      <span>{label}</span>
      <RollingMoney amount={Math.abs(balance)} />
    </div>
  );
}
