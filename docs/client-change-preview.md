# Phase 07C.1 — non-executable client change preview (candidate)

Initial deliberately narrow pure function for existing client records only. Uses the public Clientes header names for four allowed literal text fields: Nombre o empresa, Sector, Municipio, Notas. All other fields, formulas, row selection, arbitrary ranges, links, contact preferences, commercial state and financial data are excluded. Reject incomplete snapshots, no-op patches, formula-like prefixes, control characters, empty names and excessive lengths. A future adapter must derive the snapshot and revision from authenticated workspace records; caller-supplied values do not prove authenticity.

The preview shows before and after values in fixed field order. SHA-256 fingerprint binds client identifier, snapshot revision, normalized selected baseline and exact diff. A changed baseline, revision, target or proposed value changes the fingerprint. This is only an integrity comparison for review; a hash is not a signature, approval, authentication credential or authorization. Every result is preview-only and executable=false. No API calls, tokens, approval issuance, apply operation, persistent journal, remote exposure or real CRM mutation. Do not treat matching fingerprints as permission to write.

The next stages require independent owner review, durable storage and reconciliation, workspace binding, revision verification, restricted adapter permissions, and negative tests before any real write is enabled. No modification of the Google read-only credential or the open MFA enrollment gate. Six synthetic tests pending CI.

07B passed six tests in CI 47658630698 core (175 automated tests total); four of five jobs passed, enrollment still fails at PASSWORD_UPDATE.
