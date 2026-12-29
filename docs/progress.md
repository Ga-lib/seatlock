# Progress

## 2026-12-29
- Server, React app, 18 tests, CI workflow, load test and two-browser check written.
- Checked locally: tests pass, two-browser check passes.
- CI passed on GitHub (commit da54201). The first run failed because the browser check used the wrong port; fixed.
- Live at https://seatlock-86rb.onrender.com (Render free, Singapore; Atlas free cluster in Mumbai, shared with another project, own `seatlock` database).
- First live deploys failed because the database did not answer in time. Startup now retries.
- Live check added and passing: two phone-sized browsers, one winner per seat, repeated payment, rate limit per visitor.
- Admin account set on Render. Admin login and the Add event page open on the live site; saving an event there has not been tried (it is tested locally and in CI).
