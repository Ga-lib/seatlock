# Progress

## 2026-12-29
- Server, React app, 18 tests, CI workflow, load test and two-browser check written.
- Checked locally: tests pass, two-browser check passes.
- Next: confirm CI on GitHub, deploy to Render, check the live link.
- CI passed on GitHub (commit da54201). The first run failed because the browser check used the wrong port; fixed.
- Render service created (free, Singapore). Waiting for `MONGODB_URI` before the live link can work.
- Not yet done: live checks on the deployed site, live link in the README.
