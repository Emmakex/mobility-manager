# Phase 03A — Google Sheets read-only adapter

Uses Google Sheets REST v4 GET metadata and GET values:batchGet (UNFORMATTED_VALUE, FORMULA) against one privately configured workbook. Official API: https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet . No write method, public listener, automatic fallback to synthetic data or generic URL/query tool. Existing synthetic stdio remains the default.

Checks the 25 tab names and header schema, locale/timezone, dashboard and financial rows, bounded source tables (clients, opportunities, inventory, transport operations, vehicle sales, ledger), stable IDs, duplicates, orphan opportunity references, selected enum/amount values and formula presence at rows 2/301 in six calculated tables. It does not certify every formula, every row in all 25 tabs, all dropdowns, business consistency or a transactionally consistent snapshot. The six queried record tabs must fit the current 300-record calculation boundary; any occupied overflow row or grid above 1000 rows requires reviewed expansion. The public adapter never emits contact details, VINs, addresses, tokens or workbook identifiers. Client names are only returned through scoped local access; protect the process and records.

## Private staging procedure (one-shot Cloud Shell read passed)

Create a dedicated Google identity with viewer access to this workbook only, enable Sheets API, and obtain a short-lived access token with `https://www.googleapis.com/auth/spreadsheets.readonly` via a separately approved credential flow. Scope limits the API operation, not individual tabs or workbooks; limit sharing at the identity level. The adapter does not prove token scope. A dedicated service-account token provider is now implemented for explicitly approved private staging; see [Google identity and activation](google-auth.md). The external token-file mode remains available. Keep token in an owner-only regular file (mode 0600) outside repository, not in shell history or MCP arguments. Configure private environment variables:

- MOBILITY_CRM_WORKBOOK_ID (actual ID privately)
- MOBILITY_CRM_TOKEN_FILE (absolute path to the owner-only file)

Run `npm ci --ignore-scripts --no-audit --no-fund` then `npm run check:sheets` from private staging; output is status only. After success, `npm run start:sheets` starts local stdio with the read-only reader. No HTTP exposure or forwarding to untrusted clients until OAuth and per-tool authorization are implemented. No live data or credential in CI.

## Evidence boundary

The connected Google Sheets integration independently inspected all 25 real tabs and headers, dashboard, profitability and selected formula endpoints on 2026-12-05, in read-only mode. This is separate from the new runtime's access; the dedicated credential and one-shot adapter read were subsequently verified in Cloud Shell, as recorded below. CI uses synthetic HTTP responses and actual SDK tests. Do not label the full Phase 03 complete before real staging evidence.

## CI evidence · 2026-12-05

- Initial adapter: commit `3adc10e`, [run 47514757579](https://github.com/Emmakex/mobility-manager/actions/runs/47514757579), 32/32 tests passed.
- Hardened adapter: commit `39227ba`, [run 47514882239](https://github.com/Emmakex/mobility-manager/actions/runs/47514882239), 35/35 tests passed, including typecheck, weighted monetary rounding, canonical single-cell range normalization and actual SDK call/error-boundary tests with synthetic HTTP responses.
- Live workbook read-only inspection was performed through the connected Sheets integration, not the new runtime. No changes were made to the workbook. At this initial CI milestone dedicated credential provisioning and a real runtime smoke test were still open; see subsequent evidence below.

## Live troubleshooting · 2026-12-05

Owner-provided Cloud Shell output confirmed dedicated Google identity creation, temporary IAM permission propagation, successful readonly token issuance, and permission removal. The existing workbook viewer grant was separately verified. The first runtime read failed with PROVIDER_UNAVAILABLE. Review identified an unbalanced metadata fields mask; corrected and regression-tested. The subsequent live retest passed after this correction. The local smoke CLI reports only fixed operation names, numeric HTTP status and allowlisted network codes; no provider response, credential or record data. Run `bash scripts/cloud-shell-smoke.sh` with the dedicated project, service-account email and workbook ID supplied through private environment variables after installing locked dependencies and using Node 22.16.0. No standing IAM grant or key is created; a conditional temporary grant is removed on exit. The Cloud Shell live read subsequently passed; persistent OVH authentication remains pending.

## Live read evidence · 2026-12-05

Owner-provided Cloud Shell output for code commit [`bc3bdd1`](https://github.com/Emmakex/mobility-manager/commit/bc3bdd114961ad5df3d45fc32542b999c259b94d) confirms:

- Isolated Node.js 22.16.0 archive checksum passed; locked dependency install succeeded.
- Dedicated service identity obtained a short-lived Sheets readonly token after two transient IAM permission-denied responses.
- `npm run check:sheets` returned `{"ok":true,"source":"google-sheets","capacityPerTab":300,"checked":"25-tab metadata and headers; dashboard and finance; 6 bounded source tables; formula sentinels"}`.
- Smoke script reported `MOBILITY_CRM_LIVE_READ_OK`, `NO_PERMANENT_KEYS_CREATED`, `NO_CRM_WRITES` and `TEMPORARY_IAM_PERMISSION_REMOVED`.
- Separately verified CRM sharing metadata shows the dedicated service account has Reader access, not Writer, and no public grant was added.
- [GitHub Actions run 47518307726](https://github.com/Emmakex/mobility-manager/actions/runs/47518307726): 48/48 tests passed, including typecheck and metadata field-mask regression tests.

This validates a real one-shot read through the application adapter from Cloud Shell. It does not validate live MCP protocol calls against the real workbook, continuous renewal, OVH connectivity, gateway OAuth or production operation. No secrets, workbook IDs or actual record contents are included here. Persistent OVH credential provisioning remains open.
