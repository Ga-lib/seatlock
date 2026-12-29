import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, count } from './helpers.js';
import { Hold, Order, Seat } from '../server/models.js';

let t;
before(async () => { t = await boot('concurrency'); });
after(async () => { await t.stop(); });

test('100 users rush one seat: exactly one wins', async () => {
  const eventId = await t.newEvent();
  const tokens = await t.guests(100);
  const results = await Promise.all(tokens.map((token) => t.hold(token, eventId, ['A1'])));
  assert.equal(count(results, 201), 1);
  assert.equal(count(results, 409), 99);
  assert.equal(await Hold.countDocuments({ eventId, status: 'active' }), 1);
});

test('the transaction alone picks one winner when the early check is bypassed', async () => {
  const eventId = await t.newEvent();
  const { default: mongoose } = await import('mongoose');
  // Call the booking service directly, all at once, many rounds.
  for (const label of ['A1', 'A2', 'A3', 'A4', 'A5']) {
    const users = Array.from({ length: 30 }, () => new mongoose.Types.ObjectId());
    const results = await Promise.allSettled(users.map((u) => t.booking.hold(u, eventId, [label])));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, label);
    assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.status === 409), label);
  }
});

test('overlapping multi-seat holds are all or nothing', async () => {
  const eventId = await t.newEvent();
  const tokens = await t.guests(40);
  // Neighbouring requests share seats: B1-B3, B2-B4, B3-B5 ...
  const wanted = tokens.map((_, i) => [0, 1, 2].map((k) => `B${((i + k) % 8) + 1}`));
  const results = await Promise.all(tokens.map((token, i) => t.hold(token, eventId, wanted[i])));
  const winners = results.filter((r) => r.status === 201).map((r) => r.body.hold);
  assert.ok(winners.length >= 1);
  assert.equal(count(results, 201) + count(results, 409), 40);

  const held = await Seat.find({ eventId, status: 'held' }).lean();
  const claimed = winners.flatMap((h) => h.seats);
  assert.equal(new Set(claimed).size, claimed.length, 'no seat is in two holds');
  assert.equal(held.length, claimed.length, 'losers left nothing behind');
  for (const h of winners) {
    assert.equal(held.filter((s) => String(s.holdId) === h.id).length, 3, 'every winner got all its seats');
  }
});

test('one taken seat rejects the whole request', async () => {
  const eventId = await t.newEvent();
  const [a, b] = await t.guests(2);
  await t.hold(a, eventId, ['C2']).expect(201);
  await t.hold(b, eventId, ['C1', 'C2', 'C3']).expect(409);
  assert.equal((await t.seat(eventId, 'C1')).status, 'free');
  assert.equal((await t.seat(eventId, 'C3')).status, 'free');
});

test('choosing again replaces the hold, but only if the new one succeeds', async () => {
  const eventId = await t.newEvent();
  const [a, b] = await t.guests(2);
  await t.hold(b, eventId, ['D9']).expect(201);
  await t.hold(a, eventId, ['D1', 'D2']).expect(201);
  await t.hold(a, eventId, ['D2', 'D9']).expect(409);
  assert.equal((await t.seat(eventId, 'D1')).status, 'held', 'old hold kept');
  await t.hold(a, eventId, ['D2', 'D3']).expect(201);
  assert.equal((await t.seat(eventId, 'D1')).status, 'free');
  assert.equal((await t.seat(eventId, 'D3')).status, 'held');
});

test('one user sending parallel holds ends up with only one', async () => {
  const eventId = await t.newEvent();
  const token = await t.guest();
  const results = await Promise.all(['E1', 'E2', 'E3', 'E4', 'E5', 'E6'].map((s) => t.hold(token, eventId, [s])));
  assert.ok(count(results, 201) >= 1);
  assert.equal(count(results, 201) + count(results, 409), 6);
  assert.equal(await Seat.countDocuments({ eventId, status: 'held' }), 1);
  assert.equal(await Hold.countDocuments({ eventId, status: 'active' }), 1);
});

test('50 copies of one pay request create one order', async () => {
  const eventId = await t.newEvent();
  const token = await t.guest();
  const { hold } = (await t.hold(token, eventId, ['A1', 'A2']).expect(201)).body;
  const results = await Promise.all(Array.from({ length: 50 }, () => t.pay(token, hold.id, 'same-key-1234')));
  assert.equal(count(results, 201), 1);
  assert.equal(count(results, 200), 49);
  assert.equal(new Set(results.map((r) => r.body.order.id)).size, 1);
  assert.equal(results[0].body.order.amount, 200);
  assert.equal(await Order.countDocuments({ eventId }), 1);
  assert.equal(await Seat.countDocuments({ eventId, status: 'sold' }), 2);
});

test('parallel pays with different keys still book only once', async () => {
  const eventId = await t.newEvent();
  const token = await t.guest();
  const { hold } = (await t.hold(token, eventId, ['A3']).expect(201)).body;
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => t.pay(token, hold.id, `different-key-${i}`)));
  assert.equal(count(results, 201), 1);
  assert.equal(count(results, 200), 19);
  assert.equal(await Order.countDocuments({ eventId }), 1);
});

test('a sold seat cannot be held or bought again', async () => {
  const eventId = await t.newEvent();
  const [a, b] = await t.guests(2);
  const { hold } = (await t.hold(a, eventId, ['A4']).expect(201)).body;
  await t.pay(a, hold.id, 'key-for-a-0001').expect(201);
  await t.hold(b, eventId, ['A4']).expect(409);
  await t.pay(b, hold.id, 'key-for-b-0001').expect(404);
});
