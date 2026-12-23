const numbers = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export const grouped = (amount: number) => numbers.format(amount);

/** "रु 1,24,350", with a space that never breaks across lines. */
export const money = (amount: number) => `रु\u00a0${grouped(Math.abs(amount))}`;

export function initials(name: string) {
  return name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0];

/** First name, or the full name when someone else shares that first name. */
export function shortName(name: string, everyone: { name: string }[]) {
  const first = firstName(name);
  const shared = everyone.filter((person) => firstName(person.name).toLowerCase() === first.toLowerCase());
  return new Set(shared.map((person) => person.name)).size > 1 ? name : first;
}

/** "Nawaraj", "Nawaraj and Sujata", "Nawaraj, Sujata and 2 others" */
export function listNames(names: string[], limit = 3) {
  if (names.length <= 1) return names[0] || '';
  if (names.length > limit) {
    const rest = names.length - (limit - 1);
    return `${names.slice(0, limit - 1).join(', ')} and ${rest} others`;
  }
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();

export function day(dateString: string) {
  const value = new Date(dateString);
  const now = new Date();
  const days = Math.round((dayStart(now) - dayStart(value)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return value.toLocaleDateString('en-GB', { weekday: 'long' });
  return value.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(value.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export function ago(dateString: string) {
  const minutes = Math.floor((Date.now() - new Date(dateString).getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60 && day(dateString) === 'Today') return `${Math.floor(minutes / 60)} h ago`;
  return day(dateString);
}
