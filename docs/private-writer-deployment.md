# Supervised private writer deployment — release gate

Status: candidate only. PR #49 integrated at 2834122; post-merge CI 48825768931 passed. No live writer permission granted.

## Stage (no activation)

After exact candidate CI passes, verify host and installed web/proxy baseline, root-owned code/dependencies, current package manifest, existing private socket modes, all four production services, journal/key custody and current disabled writer state. Stage root-owned code and candidate units without starting or enabling writer sockets or supplying window.json. Never install a writable checkout as the runtime. Do not copy the journal key into the release tree. Preserve existing reader and identity credentials. The review service must remain unable to read the original key or reader/web credentials.

Before any activation, provision a dedicated non-login mobility-writer UID/GID, not used by proxy, web, gateway or reader. Transfer ownership of the journal directory only under separately approved offline custody (current empty directory is root:root 0700); root retains the original key 0600; systemd passes the key and distinct writer identity via LoadCredential. Validate group membership, socket peer access and root ownership. The grid and owner-session sockets are writer-group only, review socket is web-group only, and the public proxy cannot access any internal socket directly except its existing web socket. Configure named inherited FDs; verify actual systemd descriptor names on host. Review all unit dependencies and effective overrides before changing running services. No boot enablement of writer sockets.

## First live operation (separate authorization)

Verify effective workbook/ancestor sharing and no external editors, including owner's agreement not to edit directly during the entire window. A local file lock cannot enforce Google Sheets exclusivity. Independently validate Google WIF/account closed baseline and prepare coordinated bounded enable/disable, temporary workbook writer permission and rollback with readback. A root-provisioned window attestation is not itself proof of cloud state. No live grant or window file included here. A fresh window id is consumed before attempting an approved write and a crash lock blocks subsequent operations; reconcile manually, never delete markers to retry. Verify remaining window and owner again around token acquisition. Do not allow direct owner edits until writer permission is revoked, tokens no longer usable, and operation reconciliation complete. Do not widen Google scopes beyond the reviewed Sheets grant.

Deploy web and proxy together only after unit and socket validation, with exact rollback preserving all prior config and code. Caddy candidate extends header timeout only for POST /app/clients; all other routes unchanged. Confirm public unauthenticated POST cannot write. Start writer only for the approved window. Preview exact real customer name/line and confirm individually through owner session. Validate journal outcome, close local/cloud permission, verify read-only service. Never add a fictitious customer to live CRM. Back up encrypted populated journal off-host and verify isolated restore; Mac key custody remains provisional.

## Release

No version 1.0 claim until live operation and closure are verified. User provisioning remains a separate required capability; PR #28 must be revisited rather than claiming account creation is available. The runtime still needs host preflight, exact staging/rollback and cloud-window orchestration. This PR does not automatically install any units or activate services.
