import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api.js';
import { useSession } from './main.jsx';

export default function Admin() {
  const { session } = useSession();
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  if (session?.user.role !== 'admin') return <p>Only the admin can add events. <Link to="/login">Log in</Link></p>;

  async function submit(e) {
    e.preventDefault();
    const form = e.target;
    const f = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      const body = { title: f.title, venue: f.venue, startsAt: new Date(f.startsAt).toISOString(), price: Number(f.price), rows: Number(f.rows), cols: Number(f.cols) };
      const { id } = await api('/admin/events', { method: 'POST', token: session.token, body });
      setMessage({ id });
      form.reset();
    } catch (err) {
      setMessage({ error: err.message });
    }
    setBusy(false);
  }

  return (
    <>
      <h1>Add event</h1>
      <form onSubmit={submit}>
        <label>Title<input name="title" minLength="3" maxLength="80" required /></label>
        <label>Venue<input name="venue" minLength="3" maxLength="80" required /></label>
        <label>Starts<input name="startsAt" type="datetime-local" required /></label>
        <label>Price in taka<input name="price" type="number" min="0" max="100000" required /></label>
        <label>Rows (1 to 12)<input name="rows" type="number" min="1" max="12" defaultValue="8" required /></label>
        <label>Seats per row (1 to 10)<input name="cols" type="number" min="1" max="10" defaultValue="10" required /></label>
        <button className="primary" disabled={busy}>Add event</button>
      </form>
      {message?.id && <p className="success">Event added. <Link to={`/events/${message.id}`}>Open its seat map</Link></p>}
      {message?.error && <p className="error" role="alert">{message.error}</p>}
    </>
  );
}
