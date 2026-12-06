# Phase 10A — pilot gates after UI acceptance

The owner accepted the synthetic UI on 2026-12-06. Do not reopen UI development without a defect. The enrollment fix in d9a857ca993c1b49bff2a00ae74afc978e3ea4ca is undergoing CI 47681875147; that exact run must be inspected before treating the blocker as resolved. No production enrollment, service deployment or public route is authorized by UI acceptance.

1. CI gate: require the actual disposable password update, OTP enrollment, new password plus fresh OTP login, status-only MCP tool call, disposable account disabled, and all five jobs successful. Diagnose any remaining failure without relaxing MFA, TLS, token validation or route allowlists.
2. Private host gate: inspect current installed gateway, issuer, workload identity, candidate proxy and Unix bridge; verify exact callback, owner disabled, CRM write boundary, backups and port availability. Reuse existing infrastructure, no changes to other products. Review a bounded deployment and rollback plan before execution.
3. Owner enrollment gate: separately authorize the real owner enrollment window; do not request password, OTP seed, tokens or secrets in chat. Verify fresh MFA and disable/rollback on failure. No public admin surface.
4. Status-only connection gate: separately authorize minimum public routes and exact OAuth client registration; verify denied paths and unauthenticated responses. MCP must expose only status, CRM disabled and writes disabled.
5. Read-only CRM gate: verify existing federated read path, schema, permission boundary and scoped data under authenticated access before any writes. External mail/calendar actions and approvals remain separate gates.

Acceptance is evidence-driven. The previous status-only deployment and private recovery evidence are useful but do not by themselves prove the new enrollment flow. No new paid infrastructure, new permissions or external writes.
