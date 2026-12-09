# Closed-system access and operational custody — 10C.7 proposal

Owner discussion 2026-12-09: Mobility Manager is an internal, closed system, not a public SaaS. Prefer no public self-service account recovery. This document proposes acceptance criteria; it is not evidence that production identity settings, backup or MFA have already been configured.

## Human access

- No public registration, forgot-password endpoint, reset-email/SMS delivery, public recovery form or public account discovery.
- Owner/admin creates named staff accounts and assigns least-privilege roles through private administration only; private account creation remains a separate implementation task.
- Lost password: verify the employee through an established internal channel, set a new temporary credential via trusted administration, require password change at next login, revoke existing sessions and audit the action without logging credentials. No retrieval or disclosure of old passwords.
- Owner/admin MFA is recommended. Enroll a separately controlled backup authenticator or offline recovery codes where supported; verify owner access before enforcing MFA. No new public recovery endpoint. Loss of owner access is handled through the existing restricted operator/issuer administration, not the public web or MCP.
- No shared staff accounts, no automatic role escalation, no exposure of admin credentials to web/MCP. No email delivery service required for recovery.

## Machine identities and secrets

- Keep the existing independent reader and writer identities. Preserve the writer disabled until explicitly authorized.
- Google tokens are short-lived via WIF. Do not create service account keys or persistent token files.
- For lost or compromised workload credentials, disable/revoke affected access, rotate the client secret through private trusted operator administration, replace only the intended private projection, verify the expected subject/client/issuer and scopes, and verify denial of stale credentials as applicable. Never transmit secrets through GitHub, chat, logs or command-line arguments. Account for already issued tokens until expiry or verified revocation.
- A TLS certificate rollover uses the existing maintenance lock and current trusted CA; do not casually regenerate realm signing keys or subjects. If the realm is lost, restore from verified backup or explicitly re-establish provider trust after review.
- No automatic recovery or identity activation on ambiguous failures.

## Operational recovery is not account recovery

- Maintain encrypted, access-controlled off-host backup of identity state and necessary operational data. Record backup age, custody and an offline restore procedure. No real backup archive or key in the repository.
- Encrypted approval/intent journal: retain the original encryption key separately from encrypted journal snapshots; a password reset cannot recover encrypted records. Preserve durable intent/outcome ordering and never resume an ambiguous mutation automatically. If state or key is unavailable, keep writes disabled, restore into an isolated environment, reconcile with authoritative records before resuming.
- Prefer the owner's existing secured offline custody mechanism for decryption material and emergency access, rather than building a new recovery UI or new online secret service. Specific backup medium, retention, recovery objective and restore verification require owner approval. Do not assume backups exist.
- Review actual effective IAM (including inherited/group access), workbook permissions/protected ranges, concurrent editors and pinned JWKS before any live write. A local lock does not exclude external Sheets editors.

## Next implementation gates

1. Close PR #34 for the accepted denial-only transient runtime.
2. Verify actual private login configuration and existing operator custody, without printing secret contents. Document minimal manual rotation/restore procedure and one isolated synthetic journal restore check; do not add a general-purpose recovery API.
3. Separately approve a limited identity-only activation pilot without workbook write access, with revocation and cleanup.
4. Only after effective permissions and exclusive writer custody are established, perform an individually approved one-write client creation pilot. Then connect the owner/admin web workflow. Account creation and admin password reset remain private UI work and require their own authorization boundaries.

No deployment, account changes, IAM changes, backup creation, secrets, or production writes are authorized by this document.
