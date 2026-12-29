import { loadConfig } from './config.js';
import { startServer } from './server.js';

try {
  const config = loadConfig();
  const app = await startServer(config);
  console.log(`SeatLock listening on port ${app.server.address().port}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.stop().then(() => process.exit(0)));
} catch (err) {
  // Never print the connection string.
  console.error('Startup failed:', err.message.replace(/mongodb(\+srv)?:\/\/\S+/g, '[connection string hidden]'));
  process.exit(1);
}
