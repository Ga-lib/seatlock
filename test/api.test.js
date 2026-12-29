import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, count } from './helpers.js';

let t;
before(async () => {
  t = await boot('api', {
    adminEmail: 'admin@example.test',
    adminPassword: 'test-only-admin-pass',
    limits: { api: 100000, auth: 100000, demo: 100000, booking: 5 },
  });
});
after(async () => { await t.stop(); });

const account = { name: 'Rafi', email: 'rafi@example.test', password: 'test-only-pass' };

test('sign up, log in, and duplicate email', async () => {
  const created = await t.api.post('/api/auth/signup').send(account).expect(201);
  assert.equal(created.body.user.role, 'user');
  await t.api.post('/api/auth/signup').send(account).expect(409);
  await t.api.post('/api/auth/login').send({ email: 'RAFI@example.test', password: account.password }).expect(200);
  await t.api.post('/api/auth/login').send({ email: account.email, password: 'wrong-password' }).expect(401);
});

test('bad input is rejected', async () => {
  const token = await t.guest();
  const eventId = await t.newEvent();
  await t.api.post('/api/auth/login').send({ email: { $ne: null }, password: 'x' }).expect(400);
  await t.api.post('/api/auth/signup').send({ ...account, email: 'x@example.test', role: 'admin' }).expect(400);
  await t.api.post('/api/auth/signup').send({ ...account, email: 'y@example.test', password: 'short' }).expect(400);
  await t.hold(token, eventId, []).expect(400);
  await t.hold(token, eventId, ['Z99']).expect(400);
  await t.hold(token, 'nope', ['A1']).expect(400);
  await t.api.post('/api/holds').set('content-type', 'application/json').send('{broken').auth(token, { type: 'bearer' }).expect(400);
});

test('booking needs a login and pay needs an idempotency key', async () => {
  const eventId = await t.newEvent();
  await t.api.post('/api/holds').send({ eventId, seats: ['A1'] }).expect(401);
  await t.hold('forged.token.value', eventId, ['A1']).expect(401);
  const token = await t.guest();
  const { hold } = (await t.hold(token, eventId, ['A1']).expect(201)).body;
  await t.api.post(`/api/holds/${hold.id}/pay`).auth(token, { type: 'bearer' }).expect(400);
});

test('a key used for one booking cannot be reused for another', async () => {
  const eventId = await t.newEvent();
  const token = await t.guest();
  const first = (await t.hold(token, eventId, ['A2']).expect(201)).body.hold;
  await t.pay(token, first.id, 'reused-key-0001').expect(201);
  const second = (await t.hold(token, eventId, ['A3']).expect(201)).body.hold;
  await t.pay(token, second.id, 'reused-key-0001').expect(422);
});

test('only the admin can add events', async () => {
  const body = { title: 'New show', venue: 'New hall', startsAt: new Date(Date.now() + 86_400_000).toISOString(), price: 250, rows: 3, cols: 4 };
  await t.api.post('/api/admin/events').auth(await t.guest(), { type: 'bearer' }).send(body).expect(403);
  const login = await t.api.post('/api/auth/login').send({ email: 'admin@example.test', password: 'test-only-admin-pass' }).expect(200);
  const made = await t.api.post('/api/admin/events').auth(login.body.token, { type: 'bearer' }).send(body).expect(201);
  const view = await t.api.get(`/api/events/${made.body.id}`).expect(200);
  assert.equal(view.body.seats.length, 12);
});

test('booking requests are rate limited per user', async () => {
  const eventId = await t.newEvent();
  const token = await t.guest();
  const results = [];
  for (let i = 1; i <= 8; i++) results.push(await t.hold(token, eventId, [`B${i}`]));
  assert.equal(count(results, 201), 5);
  assert.equal(count(results, 429), 3);
  await t.hold(await t.guest(), eventId, ['C1']).expect(201);
});
