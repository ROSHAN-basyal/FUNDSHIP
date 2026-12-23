import { Plus } from 'lucide-react';
import { useApp } from '../lib/app';

/** Always in reach in the header, and never on top of the money below it. */
export function LendButton({ personId }: { personId?: string }) {
  const { route, go } = useApp();
  return (
    <button type="button" className="button small soft" onClick={() => go({ ...route, sheet: 'lend', sheetId: personId })}>
      <Plus size={18} aria-hidden="true" />Lend
    </button>
  );
}
