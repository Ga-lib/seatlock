// Short local load test. Starts the server as its own process against a throwaway database.
// Usage: npm run loadtest
import { spawn } from 'node:child_process';
import os from 'node:os';
import autocannon from 'autocannon';
import mongoose from 'mongoose';

const uri = process.env.LOAD_MONGODB_URI || 'mongodb://127.0.0.1:27017/seatlock_load?replicaSet=rs0';
const port = 3200;
const base = `http://127.0.0.1:${port}`;

await mongoose.connect(uri);
await mongoose.connection.dropDatabase();

const huge = '1000000000'; // rate limits are raised so the app is measured, not the limiter
const server = spawn('node', ['server/index.js'], {
  env: { ...process.env, MONGODB_URI: uri, PORT: String(port), LIMIT_API: huge, LIMIT_AUTH: huge, LIMIT_DEMO: huge, LIMIT_BOOKING: huge },
  stdio: ['ignore', 'ignore', 'inherit'],
});

const call = async (path, { token, body, key } = {}) => {
  const started = performance.now();
  const res = await fetch(`${base}/api${path}`, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...(key && { 'idempotency-key': key }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, ms: performance.now() - started, data: await res.json() };
};

async function pool(items, size, work) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i], i);
    }
  }));
  return out;
}

const pct = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor((p / 100) * values.length))];
const summary = (ms) => `p50 ${pct(ms, 50).toFixed(0)} ms, p95 ${pct(ms, 95).toFixed(0)} ms, p99 ${pct(ms, 99).toFixed(0)} ms`;

try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/healthz`)).ok) break;
    } catch {
      if (i > 100) throw new Error('server did not start');
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  console.log(`Machine: ${os.cpus().length} CPUs, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB RAM, Node ${process.version}`);
  const tokens = await pool(Array.from({ length: 1000 }), 50, async () => (await call('/auth/demo', { body: {} })).data.token);
  const events = (await call('/events')).data;
  const eventId = events[0].id;

  const read = await autocannon({ url: `${base}/api/events/${eventId}`, connections: 50, duration: 15 });
  console.log(`\n1. Seat map reads (50 connections, 15 s): ${read.requests.average.toFixed(0)} req/s, p50 ${read.latency.p50} ms, p97.5 ${read.latency.p97_5} ms, errors ${read.errors + read.non2xx}`);

  let started = performance.now();
  const rush = await pool(tokens, 100, (token) => call('/holds', { token, body: { eventId, seats: ['A1'] } }));
  let secs = (performance.now() - started) / 1000;
  const n = (s) => rush.filter((r) => r.status === s).length;
  console.log(`\n2. 1000 users after one seat (100 at a time): ${n(201)} won, ${n(409)} told it was taken, ${1000 - n(201) - n(409)} other; ${(1000 / secs).toFixed(0)} req/s; ${summary(rush.map((r) => r.ms))}`);

  // Every seat of two other events, each booked by a different user.
  const third = events[2].id;
  const targets = [];
  for (const e of [third, events[1].id]) {
    const { data } = await call(`/events/${e}`);
    for (const s of data.seats) targets.push({ eventId: e, seat: s.label });
  }
  started = performance.now();
  const flows = await pool(targets, 30, async (t, i) => {
    // one seat per user; a user may only hold one set of seats per event
    const token = tokens[i];
    const hold = await call('/holds', { token, body: { eventId: t.eventId, seats: [t.seat] } });
    if (hold.status !== 201) return { ok: false };
    const pay = await call(`/holds/${hold.data.hold.id}/pay`, { token, key: `load-test-key-${i}`, body: {} });
    return { ok: pay.status === 201, hold: hold.ms, pay: pay.ms };
  });
  secs = (performance.now() - started) / 1000;
  const good = flows.filter((f) => f.ok);
  console.log(`\n3. Hold then pay, ${targets.length} different seats (30 at a time): ${good.length} booked, ${flows.length - good.length} failed; ${(good.length / secs).toFixed(0)} bookings/s`);
  console.log(`   hold: ${summary(good.map((f) => f.hold))}\n   pay:  ${summary(good.map((f) => f.pay))}`);

  const orders = await mongoose.connection.collection('orders').find().toArray();
  const sold = orders.flatMap((o) => o.labels.map((l) => `${o.eventId}:${l}`));
  console.log(`\nCheck: ${sold.length} seats sold in orders, ${sold.length - new Set(sold).size} sold twice`);
} finally {
  server.kill();
  await mongoose.disconnect();
}
