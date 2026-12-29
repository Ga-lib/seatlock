import { useCallback, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from './api.js';

// Keeps the newest version of each seat, whichever arrives first: the fetch or the live update.
const merge = (current, incoming) => {
  const next = { ...current };
  for (const s of incoming) if (!next[s.label] || s.v >= next[s.label].v) next[s.label] = s;
  return next;
};

export function useSeatMap(eventId, token) {
  const [data, setData] = useState(null);
  const [seats, setSeats] = useState({});
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const fresh = await api(`/events/${eventId}`, { token });
      // skew turns server timestamps into this phone's clock, so a wrong phone time cannot bend the countdown.
      setData({ ...fresh, skew: new Date(fresh.serverTime).getTime() - Date.now() });
      setSeats((current) => merge(current, fresh.seats));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [eventId, token]);

  useEffect(() => {
    setData(null);
    setSeats({});
    refresh();
    const socket = io();
    socket.on('connect', () =>
      socket.emit('watch', eventId, () => {
        setLive(true);
        refresh(); // catch anything missed while disconnected
      }),
    );
    socket.on('disconnect', () => setLive(false));
    socket.on('seats', (m) => m.eventId === eventId && setSeats((current) => merge(current, m.seats)));
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      socket.close();
    };
  }, [eventId, refresh]);

  return { data, seats, error, live, refresh };
}
