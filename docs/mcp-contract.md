# MCP interface contract · proposed v0.1

All names and schemas below are planned, not available tools. Use official SDK, authenticated remote transport and negotiated protocol version; validate current specification before implementation.

| Tool | Class | Result |
| --- | --- | --- |
| mobility_get_dashboard | Read | KPI snapshot, source, timestamp |
| crm_list_clients | Read | Filtered, paginated clients |
| crm_list_opportunities | Read | Filtered opportunities |
| transport_calculate_quote | Calculate | Estimate and assumptions |
| transport_calculate_margin | Calculate | Direct margin, per km, per hour |
| vehicle_evaluate_purchase | Calculate | Costs, expected margin, scenarios |
| vehicle_list_inventory | Read | Stock records |
| finance_get_profitability | Read | Line and consolidated summary |
| crm_plan_upsert_client | Plan | Exact proposed record diff |
| crm_plan_proposal | Plan | Exact draft and recipients if relevant |
| mobility_get_plan | Read | Immutable plan and state |
| approval_get_status | Read | Independent approval state |
| mobility_apply_plan | Write | Receipt; requires valid server-side approval |
| mobility_get_receipt | Read | Applied/verified/unknown outcome |
| audit_list_events | Read | Redacted scoped events |

Phase 1 tools: read and pure calculation, synthetic only until staging validation. No external send, purchase, payment, contract commitment or live update tool exposed until gated.

## Common contract

Identity and workspace resolved server-side, never trusted from arbitrary arguments. Bounded limits, cursor, stable record IDs, strict enum/amount/date validation; no unrestricted query, formula or URL fields. Represent money in integer cents or exact decimal with currency and explicit VAT basis; quantities include units. Return typed errors, trace ID, source, as-of timestamp and warnings without secrets. Do not invent missing fields.

## Approval lifecycle

draft → planned → approved → applying → applied → verified; expired/rejected/cancelled before apply, failed on definite rejection, unknown when outcome is ambiguous. Plan binds canonical payload hash, actor, workspace, target, record revision, expiry and nonce. Changes invalidate approval. Approve on independent authenticated owner surface; MCP cannot self-approve. Durable unique operation key, atomic consume and claim, bounded retries only before definite side effects. Re-read state after apply. Do not claim exactly-once Google Sheets semantics; resolve unknown outcomes by reconciliation.

## Acceptance

Validate schemas, authorization, read-only tools, determinism, rounding, input bounds, unknown outcomes, concurrency, replay, plan expiry, tamper rejection and redacted logs. Use synthetic data and fake adapters in CI.
