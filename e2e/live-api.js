// Checks the deployed API: one seat has one winner, a repeated payment books once, and the
// rate limit follows the caller's real address. Creates a few guest users and sells one demo seat.
// Usage: BASE_URL=https://... node e2e/live-api.js
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.BASE_URL;
const call = async (method, path, { token, body, headers } = {}) => {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, limit: res.headers.get('ratelimit'), data: await res.json().catch(() => null) };
};

// A forged X-Forwarded-For must not give the caller a fresh allowance.
const remaining = [];
const guests = [];
for (let i = 0; i < 10; i++) {
  const res = await call('POST', '/auth/demo', { headers: { 'x-forwarded-for': `203.0.113.${i + 1}` } });
  assert.equal(res.status, 201);
  remaining.push(Number(res.limit.match(/remaining=(\d+)/)[1]));
  guests.push(res.data.token);
}
console.log('demo sign-ins left after each request, each with a different forged address:', remaining.join(' '));
if (process.env.LIMITS_ONLY) process.exit(0);

const events = (await call('GET', '/events')).data;
const event = events.find((e) => e.free > 0);
const { seats } = (await call('GET', `/events/${event.id}`)).data;
const label = seats.filter((s) => s.status === 'free').at(-1).label;

const rush = await Promise.all(guests.map((token) => call('POST', '/holds', { token, body: { eventId: event.id, seats: [label] } })));
const winners = rush.flatMap((r, i) => (r.status === 201 ? [i] : []));
console.log(`${rush.length} guests asked for seat ${label} at once: ${winners.length} won, ${rush.filter((r) => r.status === 409).length} refused`);
assert.equal(winners.length, 1);
assert.equal(rush.filter((r) => r.status === 409).length, rush.length - 1);

const token = guests[winners[0]];
const key = randomUUID();
const path = `/holds/${rush[winners[0]].data.hold.id}/pay`;
const pays = await Promise.all(Array.from({ length: 5 }, () => call('POST', path, { token, headers: { 'idempotency-key': key } })));
const orders = new Set(pays.map((p) => p.data.order?.id));
const tickets = (await call('GET', '/tickets', { token })).data;
console.log(`same payment sent 5 times at once: statuses ${pays.map((p) => p.status).join(' ')}, ${orders.size} order, ${tickets.length} ticket`);
assert.equal(orders.size, 1);
assert.equal(tickets.length, 1);
for (let i = 1; i < remaining.length; i++) assert.ok(remaining[i] < remaining[i - 1], 'forged address must not reset the limit');
console.log('live API check passed');
