import http from 'node:http';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { createBooking } from './booking.js';
import { models } from './models.js';
import { seed } from './seed.js';

export async function startServer(config) {
  // Atlas connection strings often name no database. Use "seatlock" then, not the shared "test".
  const named = /^mongodb(\+srv)?:\/\/[^/]+\/[^?]+/.test(config.mongoUri);
  await mongoose.connect(config.mongoUri, { maxPoolSize: 50, ...(!named && { dbName: 'seatlock' }) });
  // Collections and unique indexes must exist before the first transaction.
  for (const m of models) await m.init();
  await seed(config);

  let io;
  const booking = createBooking({
    holdMs: config.holdMs,
    maxSeats: config.maxSeats,
    onSeatsChanged: (eventId, seats) => io.to(`event:${eventId}`).emit('seats', { eventId, seats }),
  });
  const server = http.createServer(createApp(config, booking));
  io = new Server(server, { maxHttpBufferSize: 1000 });
  io.on('connection', (socket) => {
    // Read-only channel: clients can only choose which event to watch.
    socket.on('watch', async (eventId, ack) => {
      if (typeof eventId !== 'string' || !/^[a-f0-9]{24}$/i.test(eventId)) return;
      for (const room of socket.rooms) if (room !== socket.id) await socket.leave(room);
      await socket.join(`event:${eventId}`);
      if (typeof ack === 'function') ack();
    });
  });

  let sweeping = false;
  const sweeper = setInterval(async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      await booking.sweep();
    } catch (err) {
      console.error('sweep failed:', err.message);
    } finally {
      sweeping = false;
    }
  }, config.sweepMs);

  await new Promise((resolve) => server.listen(config.port, resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  async function stop() {
    clearInterval(sweeper);
    await new Promise((resolve) => io.close(resolve));
    await mongoose.disconnect();
  }
  return { server, io, booking, url, stop };
}
