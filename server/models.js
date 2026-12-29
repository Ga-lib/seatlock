import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const id = { type: Schema.Types.ObjectId, required: true };

const userSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String },
    passwordHash: String,
    role: { type: String, enum: ['user', 'admin', 'guest'], default: 'user' },
    expiresAt: Date, // only set for demo guests
  },
  { timestamps: true },
);
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
// TTL is used only to tidy up demo accounts. Seat holds never depend on it.
userSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const eventSchema = new Schema({
  title: { type: String, required: true },
  venue: { type: String, required: true },
  startsAt: { type: Date, required: true },
  price: { type: Number, required: true },
  rows: { type: Number, required: true },
  cols: { type: Number, required: true },
});

// One document per seat, so MongoDB detects two writers on the same seat.
const seatSchema = new Schema({
  eventId: id,
  label: { type: String, required: true },
  status: { type: String, enum: ['free', 'held', 'sold'], default: 'free' },
  holdId: Schema.Types.ObjectId,
  holdExpiresAt: Date,
  orderId: Schema.Types.ObjectId,
  v: { type: Number, default: 0 }, // bumps on every change so clients can drop stale updates
});
seatSchema.index({ eventId: 1, label: 1 }, { unique: true });
seatSchema.index({ status: 1, holdExpiresAt: 1 });
seatSchema.index({ holdId: 1 });

const holdSchema = new Schema({
  userId: id,
  eventId: id,
  labels: [String],
  expiresAt: { type: Date, required: true },
  status: { type: String, enum: ['active', 'paid', 'released', 'expired'], default: 'active' },
});
// A user can have only one active hold per event.
holdSchema.index({ userId: 1, eventId: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
holdSchema.index({ status: 1, expiresAt: 1 });

const orderSchema = new Schema(
  {
    userId: id,
    eventId: id,
    holdId: id,
    labels: [String],
    amount: { type: Number, required: true },
    idempotencyKey: { type: String, required: true },
  },
  { timestamps: true },
);
// These two indexes are what make a repeated pay request unable to book twice.
orderSchema.index({ holdId: 1 }, { unique: true });
orderSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });

export const User = model('User', userSchema);
export const Event = model('Event', eventSchema);
export const Seat = model('Seat', seatSchema);
export const Hold = model('Hold', holdSchema);
export const Order = model('Order', orderSchema);
export const models = [User, Event, Seat, Hold, Order];
