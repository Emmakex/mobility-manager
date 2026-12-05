# Phase 03B — Dedicated Google identity

Use one dedicated identity with Viewer access only to the mobility workbook, no Drive-wide permissions, no domain-wide delegation and no other application data. The Sheets API scope is `https://www.googleapis.com/auth/spreadsheets.readonly`. Google Cloud access and workbook sharing are separate administrative steps; this document does not claim either has been provisioned.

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

No credentials or real provider calls in CI. Synthetic tests validate signing, fixed endpoints, cache and refresh, concurrent exchange, error boundaries, scope mismatch, file access and configuration. Phase 03 stays open until private identity and real runtime read are verified; OAuth for ChatGPT is a separate Phase 04.

## CI evidence · 2026-12-05

- Code commit [`8e54e67`](https://github.com/Emmakex/mobility-manager/commit/8e54e67f1bdf6b489cd9192f7daece91fbae3fee).
- [CI run 47515740514](https://github.com/Emmakex/mobility-manager/actions/runs/47515740514): locked install, typecheck and 45/45 tests passed, zero failures. Ten new tests exercise synthetic RSA signing, refresh, scope, configuration and file handling. Google token exchanges are simulated; no real service account, token or OVH deployment has been provisioned or verified.
