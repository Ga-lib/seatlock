import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { boot, sleep } from './helpers.js';
import { Order } from '../server/models.js';

let t;
let lazy;
before(async () => { t = await boot('expiry', { holdMs: 800 }); });
after(async () => { await t.stop(); });

test('the sweeper frees expired seats and tells watchers', async () => {
  const eventId = await t.newEvent();
  const token = await t.guest();
  const socket = io(t.url, { transports: ['websocket'] });
  const updates = [];
  socket.on('seats', (m) => updates.push(...m.seats));
  await new Promise((resolve) => socket.on('connect', () => socket.emit('watch', eventId, resolve)));

  await t.hold(token, eventId, ['A1']).expect(201);
  await sleep(1500);
  socket.close();
  assert.deepEqual(updates.map((s) => s.status), ['held', 'free']);
  assert.ok(updates[1].v > updates[0].v);
  assert.equal((await t.seat(eventId, 'A1')).status, 'free');
});

test('expiry is enforced by the server even if the sweeper never ran', async () => {
  await t.stop();
  lazy = t = await boot('expiry', { holdMs: 300, sweepMs: 3_600_000 });
  const eventId = await lazy.newEvent();
  const [a, b] = await lazy.guests(2);
  const { hold } = (await lazy.hold(a, eventId, ['A1']).expect(201)).body;
  await sleep(500);

  assert.equal((await lazy.seat(eventId, 'A1')).status, 'held', 'nothing has swept it yet');
  const view = await lazy.api.get(`/api/events/${eventId}`).expect(200);
  assert.equal(view.body.seats.find((s) => s.label === 'A1').status, 'free');
  await lazy.pay(a, hold.id, 'late-payment-01').expect(410);
  assert.equal(await Order.countDocuments({ eventId }), 0);

  await lazy.hold(b, eventId, ['A1']).expect(201);
  await lazy.pay(a, hold.id, 'late-payment-02').expect(410);
});

test('sweeping does not free a newer hold', async () => {
  const eventId = await lazy.newEvent();
  const token = await lazy.guest();
  await lazy.hold(token, eventId, ['B1']).expect(201);
  assert.equal(await lazy.booking.sweep(new Date(Date.now() - 60_000)), 0);
  assert.equal((await lazy.seat(eventId, 'B1')).status, 'held');
});
