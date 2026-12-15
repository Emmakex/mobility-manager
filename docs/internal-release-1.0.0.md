# Internal 1.0.0 release candidate — 2026-12-15

Scope: single-company private CRM, transport and automotive. This is a proposed internal pilot release, not commercial SaaS or unrestricted write access. Existing owner-approved single-operation production write is certified; future write windows require separate reviewed authorization and a safe lifecycle. The retained seal and journal must not be deleted to reopen the initial empty-journal controller.

## Observed production acceptance

Runtime baseline: 1cb30ce01b2173ca37003c0fc83d8296e7a6c3f5; [CI 49616845605](https://github.com/Emmakex/mobility-manager/actions/runs/49616845605), all five jobs passed. Earlier staff enrollment and login were reported by owner; no claim of complete employee lifecycle management or all-module write support.

- [PR #75 write and closure evidence](https://github.com/Emmakex/mobility-manager/pull/75#issuecomment-7746611936): single acknowledged operation with expected-state observation; four authenticated encrypted journal records, zero unresolved or review-required outcomes. Local close and independent disabled cloud/Drive baseline readbacks verified.
- [Off-host backup](https://github.com/Emmakex/mobility-manager/pull/75#issuecomment-7746773821) and [external ciphertext recovery](https://github.com/Emmakex/mobility-manager/pull/75#issuecomment-7746971489): local and Mac checksums verified; safe extraction, exact matching ciphertext manifest, four records. Original key separately verified in the owner Mac encrypted vault on 2026-12-11. Actual decryption of the external archive using the external key was not repeated; authenticated isolated OVH copy audit passed. This is not a full workbook backup or complete replacement-host recovery.
- [Reconciliation](https://github.com/Emmakex/mobility-manager/pull/75#issuecomment-7747038918): all four approved created-client fields matched the subsequent read-only MCP Google Sheets observation; no unresolved operations. No customer data or key material recorded.
- MCP records-read status confirms CRM enabled and writes disabled. The owner browser is the primary operator interface; MCP remains read-only and calculations.

## Remaining release gates

- Record conservative residual credential lifetime elapsed and fresh disabled local/cloud/Drive observations. The elapsed-time gate is an operational bound based on configured lifetimes and conditional issuance cutoff, not a direct observation of every issued token or assurance of future provider behavior.
- Review exact candidate CI, dependency/license evidence and release scope. Do not tag or publish 1.0.0 until accepted.
- Preserve the original journal, seal, window receipt, separate key custody and encrypted backups. Do not reopen, auto-replay or deploy a general writer as part of release.
- Future routine CRM writes, repeat-window lifecycle and other module writes, employee edit/disable lifecycle, commercial readiness, full external-key restore and full system-of-record disaster recovery remain outside certified scope. No new infrastructure, SaaS, billing, deployment or permission changes.

The version metadata in this branch is a release candidate preparation only; it does not certify publication or deployment.
