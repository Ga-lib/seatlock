import bcrypt from 'bcryptjs';
import { Event, User } from './models.js';
import { createEvent } from './events.js';

const DAY = 86_400_000;
const SAMPLES = [
  { title: 'Rooftop indie night', venue: 'Demo Hall, Banani', inDays: 30, price: 800, rows: 8, cols: 10 },
  { title: 'Open-air film evening', venue: 'Demo Lawn, Uttara', inDays: 45, price: 350, rows: 7, cols: 9 },
  { title: 'Developer talks Dhaka', venue: 'Demo Auditorium, Gulshan', inDays: 60, price: 200, rows: 9, cols: 10 },
];

// Keeps the sample events upcoming and applies the admin account from the environment.
export async function seed({ adminEmail, adminPassword }) {
  for (const { inDays, ...sample } of SAMPLES) {
    if (await Event.exists({ title: sample.title, startsAt: { $gt: new Date() } })) continue;
    const startsAt = new Date(Date.now() + inDays * DAY);
    startsAt.setUTCHours(13, 0, 0, 0); // 7 pm in Dhaka
    await createEvent({ ...sample, startsAt });
  }
  if (adminEmail && adminPassword) {
    if (adminPassword.length < 12) {
      console.warn('ADMIN_PASSWORD is shorter than 12 characters, admin account not created');
      return;
    }
    await User.updateOne(
      { email: adminEmail },
      { $set: { role: 'admin', passwordHash: await bcrypt.hash(adminPassword, 10) }, $setOnInsert: { name: 'Admin' } },
      { upsert: true },
    );
  }
}
