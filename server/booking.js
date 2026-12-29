import mongoose from 'mongoose';
import { Event, Hold, Order, Seat } from './models.js';
import { AppError, isDuplicateKey } from './errors.js';

export const publicSeat = (s, now = new Date()) => ({
  label: s.label,
  status: s.status === 'held' && s.holdExpiresAt <= now ? 'free' : s.status,
  v: s.v,
});

const FREE = { $set: { status: 'free' }, $unset: { holdId: 1, holdExpiresAt: 1 }, $inc: { v: 1 } };

async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    // withTransaction retries the whole callback on write conflicts.
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function createBooking({ holdMs, maxSeats, onSeatsChanged = () => {} }) {
  async function broadcast(eventId, labels) {
    if (!labels.length) return;
    const seats = await Seat.find({ eventId, label: { $in: labels } }).lean();
    onSeatsChanged(String(eventId), seats.map((s) => publicSeat(s)));
  }

  async function upcomingEvent(eventId) {
    const event = await Event.findById(eventId).lean();
    if (!event) throw new AppError(404, 'Event not found');
    if (event.startsAt <= new Date()) throw new AppError(410, 'This event has already started');
    return event;
  }

  async function hold(userId, eventId, labels) {
    const wanted = [...new Set(labels)];
    if (!wanted.length || wanted.length > maxSeats) throw new AppError(400, `Pick 1 to ${maxSeats} seats`);
    await upcomingEvent(eventId);

    const seats = await Seat.find({ eventId, label: { $in: wanted } }).lean();
    if (seats.length !== wanted.length) throw new AppError(400, 'One of those seats does not exist');

    // Cheap early "no" so a rush on one seat does not open hundreds of transactions.
    // The transaction below is what actually decides.
    const mine = await Hold.findOne({ userId, eventId, status: 'active' }).lean();
    const now0 = new Date();
    const taken = seats.filter(
      (s) => publicSeat(s, now0).status !== 'free' && !(s.status === 'held' && String(s.holdId) === String(mine?._id)),
    );
    const conflict = (list) => new AppError(409, 'Someone else got there first', { taken: list });
    if (taken.length) throw conflict(taken.map((s) => s.label));

    let touched;
    let created;
    try {
      created = await transaction(async (session) => {
        const now = new Date();
        touched = new Set(wanted);
        // Choosing again replaces your earlier hold, and only if the new one succeeds.
        const old = await Hold.find({ userId, eventId, status: 'active' }).session(session);
        for (const h of old) {
          await Seat.updateMany({ holdId: h._id, status: 'held' }, FREE, { session });
          h.status = 'released';
          await h.save({ session });
          h.labels.forEach((l) => touched.add(l));
        }
        const expiresAt = new Date(now.getTime() + holdMs);
        const [next] = await Hold.create([{ userId, eventId, labels: wanted, expiresAt }], { session });
        const res = await Seat.updateMany(
          {
            eventId,
            label: { $in: wanted },
            $or: [{ status: 'free' }, { status: 'held', holdExpiresAt: { $lte: now } }],
          },
          { $set: { status: 'held', holdId: next._id, holdExpiresAt: expiresAt }, $inc: { v: 1 } },
          { session },
        );
        // All or nothing: throwing aborts the transaction and undoes every seat.
        if (res.modifiedCount !== wanted.length) throw conflict(wanted);
        return next.toObject();
      });
    } catch (err) {
      if (isDuplicateKey(err)) throw new AppError(409, 'You already have a request in progress, try again');
      throw err;
    }
    await broadcast(eventId, [...touched]);
    return created;
  }

  async function release(userId, holdId) {
    const released = await transaction(async (session) => {
      const h = await Hold.findOne({ _id: holdId, userId }).session(session);
      if (!h) throw new AppError(404, 'Hold not found');
      if (h.status !== 'active') return null;
      await Seat.updateMany({ holdId: h._id, status: 'held' }, FREE, { session });
      h.status = 'released';
      await h.save({ session });
      return h.toObject();
    });
    if (released) await broadcast(released.eventId, released.labels);
  }

  // Fake payment: creating the order is the "charge". It can happen at most once per hold.
  async function pay(userId, holdId, idempotencyKey) {
    const replay = async () => {
      const byKey = await Order.findOne({ userId, idempotencyKey }).lean();
      if (byKey && String(byKey.holdId) !== String(holdId)) {
        throw new AppError(422, 'This payment key was already used for another booking');
      }
      const order = byKey || (await Order.findOne({ userId, holdId }).lean());
      return order && { order, replayed: true };
    };
    const earlier = await replay();
    if (earlier) return earlier;

    let order;
    try {
      order = await transaction(async (session) => {
        const now = new Date();
        const h = await Hold.findOne({ _id: holdId, userId }).session(session);
        if (!h) throw new AppError(404, 'Hold not found');
        const gone = new AppError(410, 'Your hold has expired. Pick your seats again.');
        // Expiry is checked here, on the server, whether or not the sweeper has run.
        if (h.status !== 'active' || h.expiresAt <= now) throw gone;
        const event = await Event.findById(h.eventId).session(session);
        if (!event || event.startsAt <= now) throw new AppError(410, 'This event has already started');
        const _id = new mongoose.Types.ObjectId();
        const res = await Seat.updateMany(
          { holdId: h._id, status: 'held', holdExpiresAt: { $gt: now } },
          { $set: { status: 'sold', orderId: _id }, $unset: { holdId: 1, holdExpiresAt: 1 }, $inc: { v: 1 } },
          { session },
        );
        if (res.modifiedCount !== h.labels.length) throw gone;
        h.status = 'paid';
        await h.save({ session });
        const [created] = await Order.create(
          [{ _id, userId, eventId: h.eventId, holdId: h._id, labels: h.labels, amount: event.price * h.labels.length, idempotencyKey }],
          { session },
        );
        return created.toObject();
      });
    } catch (err) {
      // A twin request may have won while this one was running.
      const winner = await replay();
      if (winner) return winner;
      throw err;
    }
    await broadcast(order.eventId, order.labels);
    return { order, replayed: false };
  }

  // Frees seats whose hold ran out. Each update re-checks the expiry, so it cannot free a new hold.
  async function sweep(now = new Date()) {
    const stale = await Seat.find({ status: 'held', holdExpiresAt: { $lte: now } }).lean();
    const changed = new Map();
    for (const seat of stale) {
      const res = await Seat.updateOne({ _id: seat._id, status: 'held', holdExpiresAt: { $lte: now } }, FREE);
      if (!res.modifiedCount) continue;
      const key = String(seat.eventId);
      changed.set(key, [...(changed.get(key) || []), seat.label]);
    }
    await Hold.updateMany({ status: 'active', expiresAt: { $lte: now } }, { status: 'expired' });
    for (const [eventId, labels] of changed) await broadcast(eventId, labels);
    return [...changed.values()].flat().length;
  }

  return { hold, release, pay, sweep };
}
