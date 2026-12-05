# Security and privacy

Copyright (c) 2026 Eduardo Yauri.

This document defines planned controls, not implemented or independently certified capabilities.

- Public repository: synthetic fixtures only. No private CRM IDs, client records, VINs linked to persons, addresses, tokens, OAuth secrets, signed approvals, private deployment configuration or backups.
- Authenticate MCP requests and validate authorization for each tool, workspace and record. Reject unknown inputs and unauthorized access by default.
- Separate OAuth issuer/resource concerns; exact HTTPS callback allowlists, PKCE S256, state, short-lived audience-bound access tokens and replay protection. Follow the MCP authorization specification applicable at implementation. Do not trust model-supplied identity or approval flags.
- Restrict provider scopes and destinations; use dedicated identities and encrypted credentials (AES-256-GCM with unique nonce and separately managed keys where applicable). Never return secrets to the model.
- High-impact writes require immutable previews and independent owner approval bound to actor, workspace, target, payload hash, expiry and nonce. Consume atomically. No automatic purchases, payments, customer outreach or contract commitments.
- Use durable idempotency records, redacted audit events and explicit reconciliation for uncertain provider writes. Never blindly retry an ambiguous external effect. No claim of rollback for irreversible operations.
- Minimize data; review legal basis, applicable marketing restrictions, retention, access and deletion procedures, processor arrangements and transfers before live personal-data processing. No blanket permission to contact public business addresses.
- Keep production, staging and other Kairoseth products isolated. No credentials in CI; hosted runner with least privileges, synthetic tests and explicit deployment approval.

Before activation: negative tests for cross-workspace access, expired approval, tampering, duplicate submission, concurrent writes, OAuth replay, log leakage and partial provider failure. Test backups and recovery with synthetic data. Report vulnerabilities privately to the maintainer; do not disclose secrets in public issues. No supported production versions yet.
