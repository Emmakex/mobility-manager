# Kairoseth Mobility Manager

> **EN:** Self-hosted, AI-assisted CRM and operations management for transport, vehicle trading and brokerage, with an approval-controlled MCP interface.
>
> **ES:** CRM y gestión operativa autogestionados, asistidos por IA, para transporte, compraventa e intermediación de vehículos, con interfaz MCP y aprobaciones controladas.

**Status / Estado:** v0.1.0 · pre-alpha · 2026-12-06. 102 automated tests passed; real federated CRM reads and post-expiry token renewal through local MCP on OVH passed. Private health service, controlled recovery, boot enablement and manual TLS rollover and initial TLS timer check validated on OVH; encrypted identity archive, isolated PostgreSQL restore and full issuer recovery validated on OVH and off-host encrypted copy verified (actual host reboot pending); synthetic protected HTTP gateway certified; confidential OAuth issuer lab certified; persistent dual-realm, refresh revocation and direct private introspection lab certified; status-only OAuth and atomic TLS trust projection certified in hosted labs; installed maintenance upgrade validated on OVH; RFC9207 callback lab and disabled owner config certified; controlled private production-shaped import certified in hosted CI; live private dual-realm import verified; encrypted dual-realm recovery certified in hosted CI; actual dual archive and isolated recovery verified on OVH; off-host dual copy verified; fixed-port status gateway certified in hosted CI; private status-only gateway installed and negative checks verified on OVH; central HTTPS edge preflight completed; strict public routing and disabled-owner real proxy certified in hosted CI; fixed private proxy smoke passed; full disposable MFA enrollment remains blocked at the password form; no public ingress or remote connector yet.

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
