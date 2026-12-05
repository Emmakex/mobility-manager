# Core lab · v0.1.0 development baseline

Node.js 22.16.0, TypeScript 5.9.3, official MCP TypeScript SDK v1.32.2 and Zod 4.1.13 pinned from the Social Media Manager baseline. The lockfile retains only reachable dependencies from that baseline. This is a local synthetic lab; all dependencies are development dependencies until packaging is designed.

Run `npm ci --ignore-scripts --no-audit --no-fund`, `npm run typecheck`, `npm test`, and `npm start` (stdio JSON-RPC, not a web server). No external network calls in the tools. Local process access is the trust boundary; do not expose via HTTP or bridge to untrusted callers. OAuth, identity, persistence, real CRM and independent approvals remain future gates.

Seven read/calculation tools, synthetic data only. Finance uses integer EUR cents, basis points, metres and minutes, nearest rounding for ratios (ties away from zero), upward rounding for quotes, null for zero denominators. No tax treatment, purchase, quote issuance or messaging. Negative margins are preserved.

CI installs locked dependencies, typechecks and exercises actual SDK discovery and calls via in-memory transport. No credentials, database service or deployment. Passing CI is required before phase acceptance; a green build is not production certification.

## Evidence · 2026-12-05

- Code commit [`33e689a`](https://github.com/Emmakex/mobility-manager/commit/33e689abf8b2f131fa3d186b015b037d579f393e).
- [GitHub Actions run 47513358972](https://github.com/Emmakex/mobility-manager/actions/runs/47513358972): dependency install, TypeScript check, 16/16 tests passed (15 pure CRM/finance tests and one actual SDK handshake/discovery/call/rejection integration test).
- Independently ran the 15 dependency-free tests on Node 22.16.0 using source and test files with matching Git blob hashes; all passed. Local npm registry DNS was unavailable, so the full SDK test was verified in CI instead.
- No real CRM reads or writes, public listener, OAuth, deployment, dependency security certification or live financial operation was tested. Phase 03 requires a dedicated read-only adapter and explicit staging evidence.
