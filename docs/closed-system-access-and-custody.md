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

## 10C.7.1 — Minimal implementation

The existing realm generator already specifies registrationAllowed=false, resetPasswordAllowed=false, owner enrollment with UPDATE_PASSWORD/CONFIGURE_TOTP and brute-force protection. No new public feature is needed. The owner-operated scripts/check-closed-access.py audits the actual private connection realm, enrolled owner password and OTP credential types, and exact private web client restrictions through the existing pinned local administration connection. It takes the TLS maintenance lock and emits fixed status codes only. No account change or email is made. OTP enrollment alone is not proof of MFA enforcement across all authentication flows; review actual login policy separately if needed. The audit must pass on OVH before treating configuration as verified.

The synthetic test/client-journal-restore.test.ts copies a quiescent encrypted journal into a separate private directory, opens it with the original synthetic key, rejects a wrong key, and verifies a durable unresolved write intent cannot be executed again after restore. It does not create, copy or restore real data, exercise actual backup media, or prove that a stale backup includes all intents.

### Owner-only operating procedure

Keep writes disabled until custody is established. Use existing owner-controlled encrypted backup storage, not a new internet service. Before backup, stop new write admissions and wait for in-flight operations to finish or record their ambiguous outcome. Retain all journal records, including intent files and pending artifacts requiring reconciliation. Do not copy a live changing journal. Store a complete encrypted snapshot with integrity manifest and revision/time marker, and keep the original journal encryption key in separate controlled offline custody. The key must never be shown in terminal output, chat, logs or Git. Maintain a verified off-host copy and key access procedure. Restore only to an isolated private path, verify completeness and decryptability, and compare with current authoritative records and any later receipts. A stale snapshot may omit an already attempted mutation, so even a cryptographically valid restore must not reopen writes automatically. Rotate lost machine secrets via private administration instead of building account recovery. Actual backup medium, retention, key storage, completeness and restore exercise are still owner-dependent and unverified. No production journal backup, access changes or writes performed by this candidate.


## 10C.11 — Encrypted journal custody manifest

PR #41 merged as 608df92 after narrow IAM token issuance and confirmed local/manual cloud closure. No live write or Sheets grant. Before introducing a production journal, agree the private journal location, separate offline key custody and an owner-controlled encrypted off-host copy (the existing Mac backup workflow is a possible medium, not an assumption that this journal already exists).

The read-only scripts/journal-custody-manifest.py helper takes explicit --confirm-quiescent and a canonical absolute private directory, either manifest or compare with a second separately restored encrypted directory. Run as the journal owner, not root unless root is that owner. It validates owner/mode, record names, regular files, bounds and basic filename dependencies, rejects pending files, symlinks, hardlinks and observed changes during inspection. It emits only a deterministic aggregate digest, record count and count of intents without an outcome. No record contents, IDs or keys printed. Record this digest/count with a trusted dated backup receipt separately; do not rely on an untrusted manifest beside the backup. An empty directory is not evidence that no earlier writes occurred. The helper does not establish quiescence, decryptability, semantic correctness, snapshot freshness, absence of all uncertain outcomes or actual authorization. Compare requires distinct directories and compares the source again; it is not a transactional lock. Existing isolated synthetic journal restore test still verifies key and replay refusal. Before any real recovery, separately verify key custody, decrypt/validate all records in isolation and reconcile against authoritative data and any later receipts. Keep writes disabled, never auto-replay. No backup or keys created, no production deployment authorized by this change.


## 10C.12 — Isolated authenticated recovery audit

After verifying the ciphertext manifest against a trusted independent receipt, the owner may inspect an isolated, quiescent restored copy using the original raw 32-byte AES key in a separate owner-only 0600 regular file, outside the restored journal directory. Use the existing pinned Node runtime and the exact reviewed code with dependencies installed:

    node --experimental-strip-types scripts/audit-isolated-client-journal.ts --confirm-isolated-quiescent /absolute/private/restored-journal /absolute/private/key-file

Paths above are placeholders; no production journal or key location is assumed. The command authenticates every record with its filename-bound AEAD, checks schema, plan integrity, cross-record references, times and approval/intent/outcome dependencies. Emits aggregate counts only, including missing outcomes and outcomes requiring owner review (uncertain transport or observation other than expected). Acknowledged expected-state outcomes are historical observations, not proof of current authoritative state. No record payload or key is printed. The input key buffer is cleared on exit; no guarantee of memory erasure throughout the process. Do not copy keys into the backup, Git or chat.

Never invoke from the web or MCP. Quiescence and isolation are operator responsibilities, not proved by the audit. An empty/stale but valid snapshot may omit records; compare to the separately trusted backup receipt and later receipts, reconcile against authoritative data and keep writes disabled. No automatic replay, no real backup or key creation, no actual production restore authorization. Offline tests cover correct/wrong key, missing approval, tampering and uncertain outcome. Actual media and separate key custody remain owner-dependent.


## 10C.13 — Initial custody evidence (2026-12-11)

Owner confirmed root-only private directories, operational raw 32-byte key installed with 0600 permissions, web user denied access, independent password-based reopening of the encrypted Mac image and key match, then image ejected. Initial journal manifest: zero records and zero unresolved intents. All four services active. Mac backup of the empty journal verified by archive checksum. Evidence in PR #43 comments 7622350595, 7622393616, 7624269290, 7624342570. The Mac vault is a provisional same-device recovery medium; FileVault and the separate encrypted image do not establish physical independence, populated restore or future backup freshness. No writer activation or CRM writes.

## 10C.14 — Restricted writer composition

The internal restricted-client-writer candidate composes the already reviewed executor with the constrained Sheets transport, requires an independently established custody check inside the exclusive-writer boundary, rejects journals with unresolved or ambiguous historical outcomes before requesting a token, and permits one attempt per instance. No web/MCP route, live credential or service installation is added. Injected synthetic tests cover denial without custody, ambiguous transport and refusal of subsequent attempts. A callback is not evidence that custody is real; no production implementation of that callback or external-editor lock is supplied. Sheets has no atomic compare-and-set for this workflow; a process lock cannot prevent the owner or other external editors from changing the sheet. Before a live pilot, decide whether to enforce a dedicated, operationally exclusive write window with owner abstention and verified effective access, or migrate authoritative writes to a transactional database and use Sheets as a read projection. Do not silently change the system of record. Existing journal audit is conservative: unresolved outcomes block new writes; a reviewed reconciliation mechanism remains to be implemented. No live permissions requested.


## 10C.15 — Private review worker boundary

PR #44 merged at 4840ecc after all five CI jobs passed. The candidate Unix HTTP review worker accepts only bounded begin/submit messages and an opaque session handle, rejects supplied identity/role claims and requires a trusted owner resolver and current matching owner. Only a fixed route, no TCP, no credential/error payload logging by the worker. A socket alone does not establish authentication: the future production service needs restrictive filesystem permissions, a trusted independent live session resolver, CSRF-preserving web adapter and a controller that composes the restricted writer rather than the lab executor. No systemd unit, production listener, token resolver or production controller wired here. Synthetic tests only. Google Sheets remains the current authoritative store; external edits must be excluded before a real write, and ambiguous journal outcomes must be reconciled. No live permissions or writes.


## 10C.16 — Web review adapter candidate

The web review port accepts an asynchronous begin operation and a narrow presentation result. A bounded Unix HTTP adapter forwards opaque session handles and forms, validates responses, does not retry and rechecks the owner. The worker strips internal plan metadata; unavailable review service leaves GET in read-only mode, while ambiguous POST failure explicitly warns not to repeat. The existing lab controller remains compatible; production runtime is unchanged. The production session authority, restrictive socket ownership, real restricted-writer composition and external editor exclusion remain unimplemented gates. No IAM changes, deployment or CRM writes.


## 10C.17–18 — Integrated private review and writer candidate

PR #47 merged at 57592113 following five successful CI jobs. Consolidate the session authority from #48 and restricted worker composition on the current main base, avoiding stacked-branch conflicts. The worker resolves the configured owner through the private session authority, retains the existing review/CSRF flow, and explicitly dispatches confirmation through the restricted writer with custody and unresolved-journal gates. A synthetic end-to-end Unix-socket test exercises login, preview, confirmation, one simulated RAW write, replay denial, custody denial and logout. No real network calls or production service installed. Live deployment still requires restrictive socket identities, journal custody, verified credential and grid-reader wiring, an enforceable external-editor policy, populated recovery exercise and individual approval for any live write. The local lock callback is not a guarantee of Google Sheets exclusivity.
