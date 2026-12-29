// Turns a single local mongod started with --replSet rs0 into a replica set (needed for transactions).
import mongoose from 'mongoose';

const conn = await mongoose.createConnection('mongodb://127.0.0.1:27017/admin?directConnection=true').asPromise();
try {
  await conn.db.admin().command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] } });
} catch (err) {
  if (err.codeName !== 'AlreadyInitialized') throw err;
}
for (;;) {
  const hello = await conn.db.admin().command({ hello: 1 });
  if (hello.isWritablePrimary) break;
  await new Promise((r) => setTimeout(r, 500));
}
console.log('replica set ready');
await conn.close();
