# Decisions

| Decision | Why |
| --- | --- |
| One document per seat | Two writers on the same seat collide inside MongoDB, so one of them must lose. |
| Multi-seat holds use a transaction | Either every seat is taken or none is. |
| Expiry is checked on every hold, pay and read | The sweeper only tidies up and sends live updates. Correctness does not depend on it, or on a TTL index. |
| Unique indexes on `orders.holdId` and `(userId, idempotencyKey)` | A repeated pay request returns the first order instead of making another. |
| One active hold per user per event (partial unique index) | Stops one account locking a whole hall. A new hold replaces the old one only if it succeeds. |
| Socket.io is read-only | All changes go through the HTTP API, so auth, validation and rate limits live in one place. |
| Each seat has a version number | A phone ignores an update older than what it already shows. |
| Demo guests are real accounts that expire | The demo uses the same code path as a signed-up user. |
| Admin comes from environment variables | No public way to become admin. |
| Tests run against a real MongoDB replica set | Mocks cannot show write conflicts. |
