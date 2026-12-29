import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api.js';
import { useSession } from './main.jsx';
import Loading from './Loading.jsx';
import { bySeat, taka, when } from './format.js';

export default function Tickets() {
  const { session, setSession } = useSession();
  const [tickets, setTickets] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!session) return;
    api('/tickets', { token: session.token }).then(setTickets).catch((e) => {
      if (e.status === 401) setSession(null);
      setError(e.message);
    });
  }, [session?.token]);

  if (!session) return <p><Link to="/login">Log in</Link> to see your tickets.</p>;
  return (
    <>
      <h1>My tickets</h1>
      <p className="meta">Signed in as {session.user.name}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!tickets && !error && <Loading />}
      {tickets?.length === 0 && <p>No tickets yet. <Link to="/">Pick an event</Link></p>}
      <ul className="stubs">
        {tickets?.map((t) => (
          <li key={t.id} className="stub">
            <span className="stub-main">
              <strong>{t.title}</strong>
              <span>{t.venue}</span>
              <span>{when(t.startsAt)}</span>
            </span>
            <span className="stub-side">
              <strong>{[...t.seats].sort(bySeat).join(' ')}</strong>
              <span>{taka(t.amount)} demo</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
