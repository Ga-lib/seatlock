# Known issues and limits

- Payment is fake. No payment provider, refunds or receipts.
- Render's free service sleeps when idle, so the first visit can take about a minute. Expired holds are still treated as free.
- One server instance. Running more would need a shared Socket.io adapter and shared rate-limit storage.
- Rate limits are kept in memory and reset on restart. Guest accounts can still be made from many addresses.
- No cap on open WebSocket connections.
- No email verification or password reset.
- Admins can add events but cannot edit or delete them.
- Sample events fill up if many people use the demo; a fresh one is only added after the old one has passed.
- The JWT is kept in `localStorage`.
- Changing `ADMIN_EMAIL` does not remove the old admin's role.
- The load test ran on one small local machine, not on the free hosting.
- The Atlas free cluster pauses after long inactivity and must be resumed by hand.
- Each live check sells three seats in the sample events.
