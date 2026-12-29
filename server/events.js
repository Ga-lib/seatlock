import mongoose from 'mongoose';
import { Event, Seat } from './models.js';

export const rowName = (i) => String.fromCharCode(65 + i);

export async function createEvent(data) {
  const session = await mongoose.startSession();
  try {
    let event;
    await session.withTransaction(async () => {
      [event] = await Event.create([data], { session });
      const seats = [];
      for (let r = 0; r < data.rows; r++) {
        for (let c = 1; c <= data.cols; c++) seats.push({ eventId: event._id, label: `${rowName(r)}${c}` });
      }
      await Seat.insertMany(seats, { session });
    });
    return event;
  } finally {
    await session.endSession();
  }
}
