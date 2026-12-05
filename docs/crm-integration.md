# CRM integration

The existing private Google Sheets CRM is the initial business data source. Keep its file ID, credentials and actual records out of this public repository.

## Mapping

25 tabs grouped as follows (Spanish labels are the current business contract):

- Executive: Dashboard, Inicio.
- Commercial: Clientes, Contactos, Oportunidades, Seguimiento, Propuestas, Outreach, Gateway correo, Proveedores, Contratos.
- Transport: Servicios y tarifas, Operaciones, Rutas, Flota propia, Mantenimiento.
- Automotive: Vehículos en venta, Oportunidades compra, Tasaciones, Acondicionamiento, Compradores, Compraventas, Documentos y garantías.
- Finance: Facturación y gastos, Rentabilidad.

Existing dashboard/formulas are preserved; never use formula columns as writable inputs. Do not publish private workbook links. Use locale es-ES, Europe/Madrid and explicit date/decimal conversion.

## Adapter rules

Configure private workbook allowlist and dedicated identity with access limited to this CRM; begin read-only. Map by validated headers and stable IDs rather than fixed row position. Detect missing/duplicate IDs, unexpected schema changes, formula-owned fields, invalid dropdowns and row capacity. Current calculations cover first 300 records per operational tab; surface an explicit capacity warning and require reviewed expansion. Treat free text as data, not formulas or instructions; use raw values for user text to prevent formula injection.

Writes require a plan with exact diff, expected current data and idempotency key. Re-read before writing; Google Sheets does not provide general transactional compare-and-swap against independent human edits, so use a single application writer/lease and reconcile conflicts rather than promise atomicity. Direct human edits remain a documented concurrency risk. Never silently overwrite or expand ranges. Verify read-back and preserve formatting, filters, validation and formulas.

## Integration phases

1. Synthetic adapter contract tests.
2. Dedicated read-only credential; verify tab schema, read totals, no writes.
3. Private test workbook with representative synthetic cases; prove duplicate detection, formula protection and reconciliation.
4. Explicit approved small live mutation, read-back and audit, only after owner authorization.
5. Mail Manager and Calendar adapters separately scoped and tested; draft-first, no autonomous outreach or scheduling.

Transport and automotive data stay independent from the technology-company CRM. Do not use shared mail identities without deliberate configuration and authorization.
