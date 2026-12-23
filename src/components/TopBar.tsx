import { useApp } from '../lib/app';
import type { Route } from '../lib/route';
import { Avatar } from './Avatar';
import { LendButton } from './LendButton';
import { Logo } from './Logo';

/** The way around on a PC. Phones have the header of each page instead. */
export function TopBar() {
  const { data, online, route, go } = useApp();
  const { user } = data;
  const incoming = data.payments.incoming.length + data.connectionRequests.filter((item) => !item.outgoing).length;
  const to = (page: Route['page']) => ({
    type: 'button' as const,
    'aria-current': route.page === page ? 'page' as const : undefined,
    onClick: () => { if (route.page !== page) go({ page }); },
  });
  return (
    <header className="topbar">
      <div>
        <button {...to('home')} aria-current={undefined} className="wordmark" aria-label="Fundship, home"><Logo size={24} /> Fundship</button>
        <nav aria-label="Main">
          <button {...to('home')}>Home</button>
          <button {...to('requests')}>Requests{incoming > 0 && <span className="count">{incoming}</span>}</button>
        </nav>
        {!online && <span className="offline" role="status">Offline</span>}
        {data.connections.length > 0 && <LendButton personId={route.page === 'person' ? route.id : undefined} />}
        <button {...to('you')} className="topbar-you">
          {user.profilePhoto ? <img src={user.profilePhoto} alt="" /> : <Avatar name={user.name} />}
          {user.name}
        </button>
      </div>
    </header>
  );
}
