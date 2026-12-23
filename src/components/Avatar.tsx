import { initials } from '../lib/format';

/** Plain on purpose: in this app colour only speaks about money. */
export function Avatar({ name }: { name: string }) {
  return <span className="avatar" aria-hidden="true">{initials(name)}</span>;
}
