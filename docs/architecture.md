# Architecture baseline · ADR-001

**Status:** accepted for initial implementation, 2026-12-05; subject to evidence at each release gate.

## Domain and boundaries

Independent product. No changes to Social Media Manager, Mail Manager, Site Manager or other deployments. Begin as a modular monolith, not microservices. Use Node.js + TypeScript, official MCP SDK with pinned supported versions, and a Next.js operator interface after core validation. Use explicit interfaces for CRM repository, identity, approval store, audit, mail and calendar providers.

```mermaid
flowchart TD
  U[ChatGPT / operator UI] --> G[Authenticated MCP gateway / API]
  G --> A[Authorization and approval policy]
  A --> D[Domain modules]
  D --> C[Commercial CRM]
  D --> T[Transport and fleet]
  D --> V[Automotive]
  D --> F[Finance]
  D --> S[CRM adapter: Google Sheets]
  A --> M[Durable technical state: MongoDB]
  D --> I[Mail and calendar adapters]
```

## Source-of-truth decision

Google Sheets is initially authoritative for business records. Do not mirror editable records into MongoDB with bidirectional sync. MongoDB stores technical state: workspaces/roles, approval plans, idempotency leases, receipts, audit and reconciliation. Any cache is disposable and explicitly non-authoritative. When migration is justified, define a controlled one-way migration, reconcile IDs and freeze writers before cutover.

Records: Client, Contact, Opportunity, Activity, Proposal, Outreach, Supplier, Contract, Service, TransportJob, Route, FleetVehicle, Maintenance, StockVehicle, PurchaseCandidate, Appraisal, Reconditioning, BuyerDemand, VehicleSale, Document/Warranty, FinancialMovement. Use stable IDs, line-of-business classification, referential integrity checks, actor and timestamps in technical audit. Own fleet is distinct from stock for resale.

## Runtime flows

Reads: validate identity and scope, obtain bounded data, return structured output with source and timestamp. Calculations: pure deterministic functions, explicit units and tax basis, no external writes. Low-risk CRM drafts/records: validate schema, idempotency, uniqueness, owner policy and expected record version. High-impact writes: plan → independent approval → apply → receipt → verify; uncertain effects go to reconciliation.

The CRM adapter must use header names, stable IDs and an allowlisted workbook configured privately. The gateway must not expose arbitrary spreadsheet formulas, arbitrary URLs or shell commands. Tools have strict typed schemas and bounded outputs.

## Financial semantics

Track transport and automotive independently; shared overhead is separate. Net-of-VAT amounts, all kilometers including empty return, hours, direct costs, warranty provision, commissions and cash flows have distinct fields. No double-counting between operational records and financial ledger. Margin is not tax profit or cash flow. No tax/legal certification implied.

## UX

Design for simple daily use: accessible dashboard, distinct business lines, contextual forms, explicit empty/error states, readable approvals and activity history. See [UX criteria](ux.md).

## Change policy

Keep services and secrets isolated. Reuse architectural patterns, not private deployment artifacts. Every external integration requires mock tests, least-privilege configuration, a private staging check and scoped live acceptance before production.
