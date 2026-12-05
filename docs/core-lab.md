# Core lab · v0.1.0 development baseline

Node.js 22.16.0, TypeScript 5.9.3, official MCP TypeScript SDK v1.32.2 and Zod 4.1.13 pinned from the Social Media Manager baseline. The lockfile retains only reachable dependencies from that baseline. This is a local synthetic lab; all dependencies are development dependencies until packaging is designed.

Run `npm ci --ignore-scripts --no-audit --no-fund`, `npm run typecheck`, `npm test`, and `npm start` (stdio JSON-RPC, not a web server). No external network calls in the tools. Local process access is the trust boundary; do not expose via HTTP or bridge to untrusted callers. OAuth, identity, persistence, real CRM and independent approvals remain future gates.

Seven read/calculation tools, synthetic data only. Finance uses integer EUR cents, basis points, metres and minutes, nearest rounding for ratios (ties away from zero), upward rounding for quotes, null for zero denominators. No tax treatment, purchase, quote issuance or messaging. Negative margins are preserved.

CI installs locked dependencies, typechecks and exercises actual SDK discovery and calls via in-memory transport. No credentials, database service or deployment. Passing CI is required before phase acceptance; a green build is not production certification.
