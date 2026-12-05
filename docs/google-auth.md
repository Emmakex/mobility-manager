# Phase 03B — Dedicated Google identity

Use one dedicated identity with Viewer access only to the mobility workbook, no Drive-wide permissions, no domain-wide delegation and no other application data. The Sheets API scope is `https://www.googleapis.com/auth/spreadsheets.readonly`. Google Cloud access and workbook sharing are separate administrative steps; both steps were completed for the initial Cloud Shell test, as recorded in the live evidence.

## Authentication decision

Prefer keyless Workload Identity Federation when a suitable independently trusted workload identity provider is available. The existing external token-file mode supports a separately managed short-lived token source; this release does not implement federation or its token-refresh supervisor. For private OVH staging only, an optional dedicated service-account JSON credential can be used if the owner explicitly accepts long-lived-key risk and organizational policy permits it. Do not disable an organization security constraint to create a key. Never reuse another project's credentials.

References: [Google server-to-server OAuth](https://developers.google.com/identity/protocols/oauth2/service-account) and [Google service account key guidance](https://docs.cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys).

## Implementation

- Exactly one credential mode: MOBILITY_CRM_TOKEN_FILE or MOBILITY_CRM_SERVICE_ACCOUNT_FILE (absolute path). MOBILITY_CRM_WORKBOOK_ID is privately configured.
- Service account mode signs a five-minute RS256 assertion with exact token audience, readonly scope and no delegated subject. Exchanges at the fixed Google HTTPS endpoint. Tokens cached in memory; renew 60 seconds before expiration; concurrent requests share one exchange. A failed refresh fails closed; no stale-token fallback.
- Credential files must be owner-only regular files, non-symlink, bounded size; store outside repository in an owner-only directory. Restrict service account privileges and sharing. No key, assertion, token, workbook ID or raw provider response in logs. JSON key mode does not enforce provider-side scope independently if response omits scope; its request is fixed to read-only and the viewer role provides an additional boundary.
- Local stdio only, no public gateway. No new runtime dependencies.

## Owner-controlled activation

1. In Google Cloud Console, create or select a dedicated Mobility project, enable Google Sheets API, create a dedicated service account without project-wide IAM roles. Prefer keyless federation if feasible.
2. Share only the private mobility workbook with that identity as Viewer. Verify that it has no other workbook permissions. Do not make the workbook public.
3. For an explicitly approved private JSON-key fallback, generate a dedicated key only if permitted; transfer securely to OVH outside the repo, owner-only directory and file mode 0600. Revoke/delete old keys and remove temporary copies. Never paste key contents into chat or public issues.
4. Configure the two private settings (workbook ID and exactly one credential path) in the private staging process environment. Run `npm run check:sheets` from the exact tested checkout with locked dependencies. Output must be a redacted status summary only. Confirm successful real provider read; verify no writes and viewer sharing. Repeat check in the same process after token renewal in a later controlled integration test.
5. If policy prevents key creation, use federation or an approved short-lived token issuer; do not broaden permissions. Stop on any schema/authentication error.

No credentials or real provider calls in CI. Synthetic tests validate signing, fixed endpoints, cache and refresh, concurrent exchange, error boundaries, scope mismatch, file access and configuration. Phase 03 now has a successful one-shot Cloud Shell adapter read; persistent OVH authentication is still open. OAuth for ChatGPT is a separate Phase 04.

## CI evidence · 2026-12-05

- Code commit [`8e54e67`](https://github.com/Emmakex/mobility-manager/commit/8e54e67f1bdf6b489cd9192f7daece91fbae3fee).
- [CI run 47515740514](https://github.com/Emmakex/mobility-manager/actions/runs/47515740514): locked install, typecheck and 45/45 tests passed, zero failures. Ten new tests exercise synthetic RSA signing, refresh, scope, configuration and file handling. This CI run used simulated exchanges only; see subsequent live evidence for the separately verified temporary token.

## Live read evidence · 2026-12-05

Owner-provided Cloud Shell output for code commit [`bc3bdd1`](https://github.com/Emmakex/mobility-manager/commit/bc3bdd114961ad5df3d45fc32542b999c259b94d) confirms:

- Isolated Node.js 22.16.0 archive checksum passed; locked dependency install succeeded.
- Dedicated service identity obtained a short-lived Sheets readonly token after two transient IAM permission-denied responses.
- `npm run check:sheets` returned `{"ok":true,"source":"google-sheets","capacityPerTab":300,"checked":"25-tab metadata and headers; dashboard and finance; 6 bounded source tables; formula sentinels"}`.
- Smoke script reported `MOBILITY_CRM_LIVE_READ_OK`, `NO_PERMANENT_KEYS_CREATED`, `NO_CRM_WRITES` and `TEMPORARY_IAM_PERMISSION_REMOVED`.
- Separately verified CRM sharing metadata shows the dedicated service account has Reader access, not Writer, and no public grant was added.
- [GitHub Actions run 47518307726](https://github.com/Emmakex/mobility-manager/actions/runs/47518307726): 48/48 tests passed, including typecheck and metadata field-mask regression tests.

This validates a real one-shot read through the application adapter from Cloud Shell. It does not validate live MCP protocol calls against the real workbook, continuous renewal, OVH connectivity, gateway OAuth or production operation. No secrets, workbook IDs or actual record contents are included here. Persistent OVH credential provisioning remains open.
