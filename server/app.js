import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Event, Hold, Order, Seat, User } from './models.js';
import { AppError, isDuplicateKey } from './errors.js';
import { publicSeat } from './booking.js';
import { createEvent } from './events.js';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const email = z.string().trim().toLowerCase().max(200).pipe(z.email());
const schemas = {
  signup: z.strictObject({ name: z.string().trim().min(1).max(60), email, password: z.string().min(8).max(72) }),
  login: z.strictObject({ email, password: z.string().min(1).max(72) }),
  hold: z.strictObject({ eventId: objectId, seats: z.array(z.string().regex(/^[A-L](?:[1-9]|10)$/)).min(1).max(6) }),
  payKey: z.string().regex(/^[A-Za-z0-9-]{8,64}$/, 'Send an Idempotency-Key header (8-64 letters, digits or -)'),
  event: z.strictObject({
    title: z.string().trim().min(3).max(80),
    venue: z.string().trim().min(3).max(80),
    startsAt: z.coerce.date().refine((d) => d > new Date(), 'Start time must be in the future'),
    price: z.number().int().min(0).max(100000),
    rows: z.number().int().min(1).max(12),
    cols: z.number().int().min(1).max(10),
  }),
};

function parse(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new AppError(400, `${issue.path.join('.') || 'input'}: ${issue.message}`);
}

export function createApp(config, booking) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet());

  const limiter = (limit, windowMs, byUser) =>
    rateLimit({
      limit,
      windowMs,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => (byUser ? req.user.id : ipKeyGenerator(req.ip)),
      message: { error: 'Too many requests. Wait a moment and try again.' },
    });
  const limits = {
    api: limiter(config.limits.api, 60_000),
    auth: limiter(config.limits.auth, 15 * 60_000),
    demo: limiter(config.limits.demo, 15 * 60_000),
    booking: limiter(config.limits.booking, 60_000, true),
  };

  app.get('/healthz', (req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ ok });
  });

  const api = express.Router();
  api.use(limits.api);
  api.use(express.json({ limit: '10kb' }));

  const session = (user) => ({
    token: jwt.sign({ sub: String(user._id), role: user.role }, config.jwtSecret, { expiresIn: '1d' }),
    user: { id: String(user._id), name: user.name, role: user.role },
  });
  const readUser = (req) => {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return null;
    try {
      const claims = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
      return { id: claims.sub, role: claims.role };
    } catch {
      return null;
    }
  };
  const auth = (req, res, next) => {
    req.user = readUser(req);
    next(req.user ? undefined : new AppError(401, 'Please log in'));
  };
  const admin = (req, res, next) => next(req.user.role === 'admin' ? undefined : new AppError(403, 'Admins only'));

  api.post('/auth/signup', limits.auth, async (req, res) => {
    const { name, email: address, password } = parse(schemas.signup, req.body);
    // The admin address is reserved so nobody can register it first.
    if (address === config.adminEmail) throw new AppError(409, 'That email is already registered');
    try {
      const user = await User.create({ name, email: address, passwordHash: await bcrypt.hash(password, 10) });
      res.status(201).json(session(user));
    } catch (err) {
      if (isDuplicateKey(err)) throw new AppError(409, 'That email is already registered');
      throw err;
    }
  });

  api.post('/auth/login', limits.auth, async (req, res) => {
    const { email: address, password } = parse(schemas.login, req.body);
    const user = await User.findOne({ email: address });
    const ok = user && (await bcrypt.compare(password, user.passwordHash));
    if (!ok) throw new AppError(401, 'Wrong email or password');
    res.json(session(user));
  });

  api.post('/auth/demo', limits.demo, async (req, res) => {
    const name = `Guest ${Math.floor(1000 + Math.random() * 9000)}`;
    const user = await User.create({ name, role: 'guest', expiresAt: new Date(Date.now() + 2 * 86_400_000) });
    res.status(201).json(session(user));
  });

  api.get('/events', async (req, res) => {
    const events = await Event.find({ startsAt: { $gt: new Date() } }).sort({ startsAt: 1 }).limit(50).lean();
    const counts = await Seat.aggregate([
      { $match: { eventId: { $in: events.map((e) => e._id) } } },
      {
        $group: {
          _id: '$eventId',
          free: {
            $sum: {
              $cond: [
                { $or: [{ $eq: ['$status', 'free'] }, { $and: [{ $eq: ['$status', 'held'] }, { $lte: ['$holdExpiresAt', new Date()] }] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]);
    const free = new Map(counts.map((c) => [String(c._id), c.free]));
    res.json(events.map(({ _id, __v, ...e }) => ({ id: String(_id), ...e, free: free.get(String(_id)) ?? 0 })));
  });

  api.get('/events/:id', async (req, res) => {
    const eventId = parse(objectId, req.params.id);
    const event = await Event.findById(eventId).lean();
    if (!event) throw new AppError(404, 'Event not found');
    const now = new Date();
    const seats = await Seat.find({ eventId }).lean();
    const user = readUser(req);
    const hold = user && (await Hold.findOne({ userId: user.id, eventId, status: 'active', expiresAt: { $gt: now } }).lean());
    const { _id, __v, ...fields } = event;
    res.json({
      event: { id: String(_id), ...fields },
      seats: seats.map((s) => publicSeat(s, now)),
      hold: hold ? holdView(hold) : null,
      serverTime: now,
      maxSeats: config.maxSeats,
    });
  });

  const holdView = (h) => ({ id: String(h._id), seats: h.labels, expiresAt: h.expiresAt });

  api.post('/holds', auth, limits.booking, async (req, res) => {
    const { eventId, seats } = parse(schemas.hold, req.body);
    const hold = await booking.hold(req.user.id, eventId, seats);
    res.status(201).json({ hold: holdView(hold), serverTime: new Date() });
  });

  api.delete('/holds/:id', auth, limits.booking, async (req, res) => {
    await booking.release(req.user.id, parse(objectId, req.params.id));
    res.status(204).end();
  });

  api.post('/holds/:id/pay', auth, limits.booking, async (req, res) => {
    const holdId = parse(objectId, req.params.id);
    const key = parse(schemas.payKey, req.get('idempotency-key'));
    const { order, replayed } = await booking.pay(req.user.id, holdId, key);
    res.status(replayed ? 200 : 201).json({
      order: { id: String(order._id), seats: order.labels, amount: order.amount },
      replayed,
      demo: true,
    });
  });

  api.get('/tickets', auth, async (req, res) => {
    const orders = await Order.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(50).lean();
    const events = await Event.find({ _id: { $in: orders.map((o) => o.eventId) } }).lean();
    const byId = new Map(events.map((e) => [String(e._id), e]));
    res.json(
      orders.map((o) => {
        const e = byId.get(String(o.eventId));
        return { id: String(o._id), seats: o.labels, amount: o.amount, title: e?.title, venue: e?.venue, startsAt: e?.startsAt };
      }),
    );
  });

  api.post('/admin/events', auth, admin, async (req, res) => {
    const event = await createEvent(parse(schemas.event, req.body));
    res.status(201).json({ id: String(event._id) });
  });

  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);

  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (req, res, next) => res.sendFile(path.join(dist, 'index.html'), (err) => err && next()));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side' : err.message, ...err.details });
  });

  return app;
}
