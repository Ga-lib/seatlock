import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from './api.js';
import { useSession } from './main.jsx';
import { useSeatMap } from './useSeatMap.js';
import Loading from './Loading.jsx';
import { bySeat, clock, taka, when } from './format.js';

const WORDS = { free: 'free', held: 'held by someone else', sold: 'sold', picked: 'selected', mine: 'held by you' };

export default function Seats() {
  const { id } = useParams();
  const { session, setSession } = useSession();
  const token = session?.token;
  const { data, seats, error, live, refresh } = useSeatMap(id, token);
  const [picked, setPicked] = useState([]);
  const [hold, setHold] = useState(null);
  const [paying, setPaying] = useState(false);
  const [done, setDone] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const keys = useRef({});

  useEffect(() => {
    if (!data) return;
    setHold(data.hold && { ...data.hold, endsAt: new Date(data.hold.expiresAt).getTime() - data.skew });
  }, [data]);

  useEffect(() => {
    if (!hold) return undefined;
    const t = setInterval(() => setNow(Date.now()), 250);
    setNow(Date.now());
    return () => clearInterval(t);
  }, [hold]);

  const left = hold ? hold.endsAt - now : 0;
  useEffect(() => {
    if (hold && left <= 0) {
      setHold(null);
      setPaying(false);
      setNotice('Your hold ran out, so the seats are free again.');
      refresh();
    }
  }, [hold, left, refresh]);

  // If someone takes a seat you had selected (not yet held), drop it from the selection.
  useEffect(() => {
    const gone = picked.filter((l) => seats[l] && seats[l].status !== 'free' && !hold?.seats.includes(l));
    if (gone.length && !busy) {
      setPicked((p) => p.filter((l) => !gone.includes(l)));
      setNotice(`${gone.join(', ')} just got taken.`);
    }
  }, [seats, picked, hold, busy]);

  if (error && !data) return <p className="error" role="alert">{error} <Link to="/">Back to events</Link></p>;
  if (!data) return <Loading />;
  const { event, maxSeats } = data;

  function toggle(label) {
    setNotice('');
    setDone(null);
    setPicked((p) => {
      if (p.includes(label)) return p.filter((l) => l !== label);
      if (p.length >= maxSeats) {
        setNotice(`You can hold up to ${maxSeats} seats.`);
        return p;
      }
      return [...p, label];
    });
  }

  async function run(work) {
    setBusy(true);
    setNotice('');
    try {
      await work();
    } catch (e) {
      if (e.status === 401) setSession(null);
      setNotice(e.data?.taken ? `${e.message}: ${e.data.taken.join(', ')}. Nothing was held.` : e.message);
      if (e.status === 409 || e.status === 410) {
        setPicked([]);
        setPaying(false);
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const holdSeats = () =>
    run(async () => {
      let t = token;
      if (!t) {
        const guest = await api('/auth/demo', { method: 'POST' });
        setSession(guest);
        t = guest.token;
      }
      const res = await api('/holds', { method: 'POST', token: t, body: { eventId: id, seats: picked } });
      const skew = new Date(res.serverTime).getTime() - Date.now();
      setHold({ ...res.hold, endsAt: new Date(res.hold.expiresAt).getTime() - skew });
      setPicked([]);
      setDone(null);
    });

  const release = () =>
    run(async () => {
      await api(`/holds/${hold.id}`, { method: 'DELETE', token });
      setHold(null);
      setPaying(false);
    });

  const pay = () =>
    run(async () => {
      // Same key for every retry of this hold, so a double tap or a lost reply cannot book twice.
      keys.current[hold.id] ||= crypto.randomUUID();
      const res = await api(`/holds/${hold.id}/pay`, { method: 'POST', token, headers: { 'Idempotency-Key': keys.current[hold.id] } });
      setDone(res.order);
      setHold(null);
      setPaying(false);
    });

  const rows = Array.from({ length: event.rows }, (_, r) => String.fromCharCode(65 + r));
  const stateOf = (label) => {
    if (hold?.seats.includes(label)) return 'mine';
    if (picked.includes(label)) return 'picked';
    return seats[label]?.status || 'sold';
  };

  return (
    <>
      <p><Link to="/">All events</Link></p>
      <h1>{event.title}</h1>
      <p className="meta">{event.venue}<br />{when(event.startsAt)}, {taka(event.price)} a seat</p>
      <p className={live ? 'live on' : 'live'} role="status">{live ? 'Live: changes show up as they happen' : 'Reconnecting…'}</p>

      <div className="house">
        <div className="stage">Stage</div>
        <div className="map" style={{ '--cols': event.cols }}>
          {rows.map((row) =>
            Array.from({ length: event.cols }, (_, c) => {
              const label = `${row}${c + 1}`;
              const state = stateOf(label);
              return (
                <button
                  key={label}
                  className={`seat ${state}`}
                  aria-label={`Seat ${label}, ${WORDS[state]}`}
                  aria-pressed={state === 'picked'}
                  disabled={busy || (state !== 'free' && state !== 'picked')}
                  onClick={() => toggle(label)}
                >
                  {state === 'sold' ? '×' : state === 'mine' ? '✓' : label}
                </button>
              );
            }),
          )}
        </div>
        <ul className="legend">
          <li><i className="seat free" />Free</li>
          <li><i className="seat picked" />Selected</li>
          <li><i className="seat mine" />Yours</li>
          <li><i className="seat held" />Held</li>
          <li><i className="seat sold">×</i>Sold</li>
        </ul>
      </div>

      <div className="dock" aria-live="polite">
        {notice && <p className="error">{notice}</p>}
        {done && (
          <p className="success">
            Booked {[...done.seats].sort(bySeat).join(', ')} for {taka(done.amount)} (demo, nothing charged). <Link to="/tickets">See my tickets</Link>
          </p>
        )}
        {hold ? (
          <>
            <div className="timer">
              <span>Seats {[...hold.seats].sort(bySeat).join(', ')} are yours for</span>
              <strong>{clock(left)}</strong>
            </div>
            <progress max="300000" value={Math.max(0, left)} aria-label="Time left on your hold" />
            {paying ? (
              <div className="pay">
                <p><strong>Demo payment.</strong> No card is needed and no money moves.</p>
                <div className="actions">
                  <button className="primary" onClick={pay} disabled={busy}>{busy ? 'Paying…' : `Pay ${taka(event.price * hold.seats.length)} (demo)`}</button>
                  <button onClick={() => setPaying(false)} disabled={busy}>Back</button>
                </div>
              </div>
            ) : (
              <div className="actions">
                <button className="primary" onClick={() => setPaying(true)}>Go to demo payment</button>
                <button onClick={release} disabled={busy}>Let seats go</button>
              </div>
            )}
          </>
        ) : null}
        {picked.length > 0 ? (
          <div className="actions">
            <button className="primary" onClick={holdSeats} disabled={busy}>
              {hold ? 'Swap to' : 'Hold'} {picked.length} {picked.length === 1 ? 'seat' : 'seats'}, {taka(event.price * picked.length)}
            </button>
            <button onClick={() => setPicked([])} disabled={busy}>Clear</button>
          </div>
        ) : (
          !hold && <p className="hint">Tap a free seat to start.</p>
        )}
      </div>
    </>
  );
}
