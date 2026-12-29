const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

export function loadConfig(env = process.env, overrides = {}) {
  const config = {
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/seatlock?replicaSet=rs0',
    jwtSecret: env.JWT_SECRET || (env.NODE_ENV === 'production' ? '' : 'dev-only-secret'),
    port: int(env.PORT, 3000),
    holdMs: int(env.HOLD_SECONDS, 300) * 1000,
    sweepMs: int(env.SWEEP_MS, 1000),
    maxSeats: 6,
    trustProxy: int(env.TRUST_PROXY, 0),
    adminEmail: env.ADMIN_EMAIL?.trim().toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD,
    // requests per window, per client IP (auth, api) or per signed-in user (booking)
    limits: {
      api: int(env.LIMIT_API, 300),
      auth: int(env.LIMIT_AUTH, 20),
      demo: int(env.LIMIT_DEMO, 30),
      booking: int(env.LIMIT_BOOKING, 30),
    },
    ...overrides,
  };
  if (!config.jwtSecret) throw new Error('JWT_SECRET is required in production');
  if (env.NODE_ENV === 'production' && !env.MONGODB_URI) throw new Error('MONGODB_URI is required in production');
  return config;
}
