import mongoose from 'mongoose';
import request from 'supertest';
import { loadConfig } from '../server/config.js';
import { startServer } from '../server/server.js';
import { Event, Seat } from '../server/models.js';
import { createEvent } from '../server/events.js';

const base = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/seatlock_test?replicaSet=rs0';

export async function boot(name, overrides = {}) {
  const uri = base.replace('seatlock_test', `seatlock_test_${name}`);
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  const config = loadConfig({}, {
    mongoUri: uri,
    port: 0,
    sweepMs: 100,
    limits: { api: 100000, auth: 100000, demo: 100000, booking: 100000 },
    ...overrides,
  });
  const app = await startServer(config);
  const api = request(app.url);

  const guest = async () => (await api.post('/api/auth/demo').expect(201)).body.token;
  const guests = (n) => Promise.all(Array.from({ length: n }, guest));
  const newEvent = async (extra = {}) =>
    String((await createEvent({ title: 'Test show', venue: 'Test hall', startsAt: new Date(Date.now() + 86_400_000), price: 100, rows: 5, cols: 10, ...extra }))._id);
  const hold = (token, eventId, seats) => api.post('/api/holds').auth(token, { type: 'bearer' }).send({ eventId, seats });
  const pay = (token, holdId, key) =>
    api.post(`/api/holds/${holdId}/pay`).auth(token, { type: 'bearer' }).set('Idempotency-Key', key);
  const seat = (eventId, label) => Seat.findOne({ eventId, label }).lean();

  return { ...app, api, config, guest, guests, newEvent, hold, pay, seat, Event };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const count = (responses, status) => responses.filter((r) => r.status === status).length;
