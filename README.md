# Kairoseth Mobility Manager

> **EN:** Self-hosted, AI-assisted CRM and operations management for transport, vehicle trading and brokerage, with an approval-controlled MCP interface.
>
> **ES:** CRM y gestión operativa autogestionados, asistidos por IA, para transporte, compraventa e intermediación de vehículos, con interfaz MCP y aprobaciones controladas.

**Status / Estado:** architecture baseline · pre-alpha · 2026-12-05. No executable release or production deployment yet.

[Public portfolio](https://github.com/Emmakex/Emmakex/blob/main/docs/PORTFOLIO.md) · [Documentation standard](https://github.com/Emmakex/Emmakex/blob/main/docs/DOCUMENTATION_STANDARD.md)

## Scope / Alcance

- Commercial CRM: clients, contacts, opportunities, proposals and reviewed outreach.
- Transport: quotes, jobs, routes, own fleet, maintenance and operating margins.
- Automotive: vans and passenger cars, sourcing, appraisal, stock, brokerage, sale and warranty records.
- Finance: separate business-line results, shared overhead and estimated margins.
- Premium, accessible operator UI and a first-party authenticated MCP gateway.

Target users: small transport businesses, independent vehicle traders and mixed mobility businesses. Initially a single-owner workspace; multi-tenant commercialization is a future acceptance gate, not a current capability.

## Architecture / Arquitectura

The existing private Google Sheets CRM is the initial business system of record. MongoDB is proposed for durable technical state (plans, approvals, idempotency, audit), not a competing CRM. Node.js + TypeScript, official MCP SDK and an eventual Next.js UI are planned. Reuse tested patterns from Social Media Manager without sharing its credentials, databases, sessions or service identity.

## Documentation

- [Architecture and data ownership](docs/architecture.md)
- [MCP tool contract](docs/mcp-contract.md)
- [CRM integration](docs/crm-integration.md)
- [Premium UX and accessibility](docs/ux.md)
- [Deployment and release gates](docs/deployment.md)
- [Roadmap](docs/roadmap.md)
- [Security](SECURITY.md)
- [License](LICENSE)

## Installation and tests

No executable code exists yet. Installation, test commands, supported runtime versions and integration requirements will be documented after the first tested implementation. No production service, connector, live write or certification is claimed.

Copyright (c) 2026 Eduardo Yauri. All rights reserved. Public repository visibility does not grant an open-source license. Do not commit credentials, private spreadsheet identifiers, personal data or production configuration.
