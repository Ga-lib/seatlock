# SeatLock

[![CI](https://github.com/Ga-lib/seatlock/actions/workflows/ci.yml/badge.svg)](https://github.com/Ga-lib/seatlock/actions/workflows/ci.yml)

Event booking with timed seat locking. Pick seats, hold them for 5 minutes, pay (demo only). Everyone watching the same event sees seats change live.

**Live demo:** https://seatlock-86rb.onrender.com (tap **Try the demo**, no sign-up; the free server may take about a minute to wake)

| Events | Your hold | What others see | Booked |
| --- | --- | --- | --- |
| <img src="docs/screenshots/1-events.png" width="200" alt="Event list"> | <img src="docs/screenshots/2-your-hold.png" width="200" alt="Seat map with a countdown"> | <img src="docs/screenshots/3-other-person-sees-held.png" width="200" alt="Same seats shown as held"> | <img src="docs/screenshots/5-booked.png" width="200" alt="Booking confirmed"> |

Screenshots are from a local run at phone size.

## How it works

```mermaid
flowchart LR
  P[Phone: React] -- HTTP: hold, pay --> A[Express API]
  A -- transactions --> M[(MongoDB)]
  A -- after commit --> S[Socket.io]
  S -- seat changes --> P
  T[Sweeper, every second] -- frees expired holds --> M
  T --> S
```

The rules that must not break:

- **No double booking.** One document per seat. A hold is a transaction that updates only seats that are free or expired; if the count is short, it all rolls back.
- **Expiry is decided by the server.** Hold and pay compare against the server clock, even if the sweeper has not run.
- **Paying twice books once.** The app sends an `Idempotency-Key`, and unique indexes allow one order per hold.
- **Abuse limits.** Input is validated with Zod, and sign-in, demo and booking requests are rate limited.

## Tests

18 tests run against a real MongoDB replica set, on every push.

| Case | Result |
| --- | --- |
| 100 users request one seat at once | 1 wins, 99 get "taken" |
| 30 users skip the early check and go straight to the transaction, 5 rounds | 1 winner each round |
| 40 overlapping 3-seat requests | no seat in two holds, no partial holds |
| 50 copies of one pay request | 1 order |
| 20 pay requests with different keys for one hold | 1 order |
| Pay after expiry, with the sweeper off | refused |

CI also opens two separate browsers and checks that one sees the other hold, buy and release seats.

### On the live site

[`live.yml`](.github/workflows/live.yml) runs against the deployed site from GitHub Actions. Results from 29 Dec 2026:

| Case | Result |
| --- | --- |
| Two phone-sized browsers (390 px wide) | Each saw the other's hold, sale and release without reloading |
| 10 guests request one seat at once | 1 wins, 9 refused |
| Same payment sent 5 times at once | 1 order, 1 ticket |
| Sign-in limit with a forged address on every request | Limit still counts down; a second machine gets its own |

This is a correctness check, not a load test of the free hosting.

## Load test

`npm run loadtest`, run once on 29 December 2026. 2 CPUs, 8 GB RAM, Node 22, MongoDB 8 on the same machine, load generator on the same machine, rate limits raised.

| Scenario | Result |
| --- | --- |
| Seat map reads, 50 connections, 15 s | 911 req/s, p50 52 ms, p97.5 92 ms, 0 errors |
| 1000 users after one seat, 100 at a time | 1 won, 999 refused; 512 req/s; p50 119 ms, p95 803 ms, p99 1628 ms |
| Hold then pay, 153 seats, 30 at a time | 153 booked, 0 failed, 0 sold twice; 136 bookings/s; pay p95 143 ms |

These are local numbers. Free hosting will be slower.

## Run it

Needs Node 22 and MongoDB running as a replica set (`mongod --replSet rs0`), or a MongoDB Atlas cluster.

```bash
npm ci
npm run rs:init        # local mongod only, once
npm run build
npm start              # http://localhost:3000
npm test
```

For Atlas or production, set the variables in [`.env.example`](.env.example). [`render.yaml`](render.yaml) describes the Render service.

## Limits

Payment is fake, it runs as one server instance, and the free host sleeps when idle. The full list is in [docs/known-issues.md](docs/known-issues.md). Design choices are in [docs/decisions.md](docs/decisions.md).
