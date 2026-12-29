export const when = (d) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d));
export const taka = (n) => `৳${n.toLocaleString('en-US')}`;
export const bySeat = (a, b) => a.localeCompare(b, 'en', { numeric: true });
export const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
