import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import { useSession } from './main.jsx';
import Loading from './Loading.jsx';
import { taka, when } from './format.js';

export default function Events() {
  const { session, setSession } = useSession();
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const load = () => {
    setError('');
    api('/events').then(setEvents).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  async function tryDemo() {
    setBusy(true);
    setError('');
    try {
      if (!session) setSession(await api('/auth/demo', { method: 'POST' }));
      navigate(`/events/${events[0].id}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <>
      <section className="intro">
        <h1>Your seat stays yours while you pay</h1>
        <p>Pick seats and they lock for 5 minutes. Everyone else sees it happen live.</p>
        <button className="primary" onClick={tryDemo} disabled={busy || !events?.length}>Try the demo</button>
        <span className="hint">No sign-up needed</span>
      </section>
      {error && <p className="error" role="alert">{error} <button className="link" onClick={load}>Try again</button></p>}
      {!events && !error && <Loading />}
      {events?.length === 0 && <p>No upcoming events yet.</p>}
      <ul className="stubs">
        {events?.map((e) => (
          <li key={e.id}>
            <Link to={`/events/${e.id}`} className="stub">
              <span className="stub-main">
                <strong>{e.title}</strong>
                <span>{e.venue}</span>
                <span>{when(e.startsAt)}</span>
              </span>
              <span className="stub-side">
                <strong>{taka(e.price)}</strong>
                <span>{e.free ? `${e.free} free` : 'Full'}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
