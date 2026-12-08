# Kairoseth Mobility Manager

> **EN:** Self-hosted, AI-assisted CRM and operations management for transport, vehicle trading and brokerage, with an approval-controlled MCP interface.
>
> **ES:** CRM y gestión operativa autogestionados, asistidos por IA, para transporte, compraventa e intermediación de vehículos, con interfaz MCP y aprobaciones controladas.

**Status / Estado:** v0.1.0 · pre-alpha · 2026-12-08. Synthetic CRM UI accepted; real federated CRM reads and post-expiry token renewal through private local MCP on OVH validated. Private identity, encrypted recovery, confidential OAuth, disabled-owner routing and disposable MFA enrollment certified. All five jobs passed in CI 47686622054 for da58b7687402023e92c79c880acb234840cabf0e. Restricted HTTPS MCP and OAuth discovery deployed on OVH with 14 static responses unchanged, anonymous MCP 401 and six sensitive paths 404 (owner-provided evidence). Real owner MFA enrollment, exact ChatGPT callback and authenticated remote status-only ChatGPT V3 call confirmed on 2026-12-08 (b9b653f). Post-enrollment encrypted identity backup and isolated credential-metadata recovery passed CI 48060473518 and the owner-operated OVH procedure at 3943eaf. Off-host retention of the new encrypted archive verified by operator-provided macOS checksum evidence. Durable status-only owner activation and boot enablement accepted on OVH; subsequent authenticated V3 status call succeeded. Remote refresh/revocation and actual reboot recovery remain pending. Aggregate-only dashboard integration passed all five CI jobs in run 48068969648 and was deployed on OVH at 52ad526. Live aggregate IPC read, authenticated V3 dashboard-read status, refreshed tool discovery and first real remote aggregate dashboard call confirmed on 2026-12-08. 10B.1 accepted. Limited read-only record lists and pure calculation tools passed all five CI jobs in run 48071832223 and deployed on OVH at f9a6ef2. Live record IPC probes and authenticated V3 records-read status confirmed on 2026-12-08; all eight remote tools discovered and functionally verified; one initial dashboard error recovered on explicit repeat, cause unverified. No contact fields or writes enabled. No CRM writes or external actions enabled. See [pilot gates](docs/pilot-gates.md) and [roadmap](docs/roadmap.md) for detailed evidence.

[Public portfolio](https://github.com/Emmakex/Emmakex/blob/main/docs/PORTFOLIO.md) · [Documentation standard](https://github.com/Emmakex/Emmakex/blob/main/docs/DOCUMENTATION_STANDARD.md)

## Scope / Alcance

- Commercial CRM: clients, contacts, opportunities, proposals and reviewed outreach.
- Transport: quotes, jobs, routes, own fleet, maintenance and operating margins.
- Automotive: vans and passenger cars, sourcing, appraisal, stock, brokerage, sale and warranty records.
- Finance: separate business-line results, shared overhead and estimated margins.
- Premium, accessible operator UI and a first-party authenticated MCP gateway.

Target users: small transport businesses, independent vehicle traders and mixed mobility businesses. Initially a single-owner workspace; multi-tenant commercialization is a future acceptance gate, not a current capability.

## Architecture / Arquitectura

The existing private Google Sheets CRM is the initial business system of record. MongoDB is proposed for durable technical state (plans, approvals, idempotency, audit), not a competing CRM. Node.js + TypeScript and the official MCP SDK form the implemented core; an eventual Next.js UI is planned. Reuse tested patterns from Social Media Manager without sharing its credentials, databases, sessions or service identity.

## Documentation

- [Architecture and data ownership](docs/architecture.md)
- [MCP tool contract](docs/mcp-contract.md)
- [OAuth protected-resource lab](docs/oauth-resource.md)
- [Private OAuth rollout gates](docs/connection-rollout.md)
- [Core lab and validation evidence](docs/core-lab.md)
- [CRM integration](docs/crm-integration.md)
- [Google Sheets read-only adapter and staging gate](docs/sheets-reader.md)
- [Dedicated Google identity and authentication](docs/google-auth.md)
- [OVH federation and live evidence](docs/ovh-federation.md)
- [Private runtime supervision and evidence](docs/private-runtime.md)
- [Private identity backup and recovery evidence](docs/private-backup.md)
- [Premium UX and accessibility](docs/ux.md)
- [Deployment and release gates](docs/deployment.md)
- [Roadmap](docs/roadmap.md)
- [Security](SECURITY.md)
- [License](LICENSE)

## Installation and tests

For local synthetic development with Node.js 22.16.0:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm test
npm start
```

The local stdio server exposes seven read/calculation tools against synthetic data. See [CI evidence](https://github.com/Emmakex/mobility-manager/actions/runs/47513358972). A dedicated read-only adapter successfully queried the real workbook from Cloud Shell and subsequently passed real federated MCP reads from OVH; see [live evidence](docs/ovh-federation.md). Actual host boot test and credential lifecycle, remote MCP gateway, live write and production certification remain separate gates.

Copyright (c) 2026 Eduardo Yauri. All rights reserved. Public repository visibility does not grant an open-source license. Do not commit credentials, private spreadsheet identifiers, personal data or production configuration.
