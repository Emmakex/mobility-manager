# Kairoseth Mobility Manager

> **EN:** Self-hosted, AI-assisted CRM and operations management for transport, vehicle trading and brokerage, with an approval-controlled MCP interface.
>
> **ES:** CRM y gestión operativa autogestionados, asistidos por IA, para transporte, compraventa e intermediación de vehículos, con interfaz MCP y aprobaciones controladas.

**Status / Estado:** Internal v1.0.0 release candidate (not published). Private real CRM reads, MFA and one supervised production client creation with verified closure, encrypted audit, off-host ciphertext recovery and authoritative reconciliation accepted. Routine writes remain disabled. See [internal release acceptance](docs/internal-release-1.0.0.md) for precise evidence, remaining gates and limitations.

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

The local stdio server exposes seven read/calculation tools against synthetic data. See [CI evidence](https://github.com/Emmakex/mobility-manager/actions/runs/47513358972). A dedicated read-only adapter successfully queried the real workbook from Cloud Shell and subsequently passed real federated MCP reads from OVH; see [live evidence](docs/ovh-federation.md). The remote authenticated records-read MCP and one supervised production write have since been validated. See the internal release acceptance for remaining gates; routine write access is disabled.

Copyright (c) 2026 Eduardo Yauri. All rights reserved. Public repository visibility does not grant an open-source license. Do not commit credentials, private spreadsheet identifiers, personal data or production configuration.
