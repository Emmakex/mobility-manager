# 10C.6 — Dedicated writer identity and custody gate

## Evidence accepted

PR #29 at 0c77ac633151aaa6bb36044f20ec71d35f175a99 passed all five CI jobs in run 48301224504 and merged at c00d284ecb852ec9afc08cbad0855ac03c75bdc1. Operator-provided OVH transcript confirmed MOBILITY_CLIENT_GRID_READ_OK, NO_CRM_WRITES and MOBILITY_PHASE_10C5_LIVE_READ_OK, exit 0. No provider values, identifiers or credentials recorded.

## Candidate boundary (not deployed)

Keep existing reader identity, issuer client, pool and Viewer role unchanged. Proposed writer service account mobility-crm-writer and separate pool mobility-writer/private-oidc; dedicated writer issuer client/subject and verified audience must be independently provisioned and bound by exact issuer, client and subject conditions. No shared reader grant, permanent key, broad IAM role or project-wide grant. Separate OS principal, owner-only credential directory and an isolated one-operation runtime. The new isolatedWriterToken module makes at most one STS exchange and one IAM token request, fixed endpoints, fixed Sheets scope, 600-second lifetime, no cache or retry. It accepts a trusted injected subject provider, not an actual issuer configuration; Google provider policy and local verified assertion supplier remain mandatory. No production caller is wired.

Important: the Sheets OAuth write scope is not restricted to a tab or cell; a Google Sheets Editor grant applies to the workbook. The application RAW request validator restricts the intended operation but is not a provider-enforced permission boundary. Before a live pilot, review actual Drive sharing including inherited/group access, protected ranges, every other editing identity and owner-controlled editing discipline. Google Sheets has no atomic compare-and-swap for this write; a local lock alone cannot establish exclusivity over external editors. If exclusive custody cannot be demonstrated, do not enable writes; use an authoritative transactional store or other separately reviewed design instead.

## Activation gates

1. Review read-only inventory of existing permissions, protected ranges and workload trust; no new grant.
2. Certify separate issuer/client, WIF subject and OS/runtime isolation on synthetic fixtures, including denial of reader assertion at writer provider and writer assertion at reader provider.
3. Review encrypted journal key custody, durable intent and recovery, exclusive editor controls and revocation. No actual write token or credential until separately authorized.
4. After explicit owner approval, bounded pilot for exactly one reviewed client create; revoke temporary access after reconciliation, never retry ambiguous mutations. No public registration, MCP write tool or automatic deployment.

This PR implements only the isolated token exchange candidate and synthetic tests; no Google resources, access changes, tokens, production routes or real records are created.

## Separate signed assertion candidate

The new privateWriterIssuerSubject is fixed to the existing private workload realm and loopback TLS endpoint, but uses a distinct confidential client mobility-writer-workload, exact audience mobility-google-wif-writer, and a separately pinned service-account subject. Reader config is rejected before network; writer assertions require RSA signature verification, exact issuer, client, subject, single audience and short lifetime. Synthetic signed-token tests cover wrong signature, claims and reciprocal reader/writer rejection even with the same realm signing key. The choice of the same realm avoids another identity server, but issuer administrators and realm signing keys remain a shared trust boundary. No writer client, secret, mapper, subject, WIF provider or OS account has been provisioned; real provider-side cross-denial and credential custody remain unverified. No production integration.

## 10C.6.1 certification and 10C.6.2 disabled cloud staging

PR #30 passed all five CI jobs in 48303026714 and merged at b5b75f1d44a36b39dc5541f48589c630acfa37f8. The next candidate is scripts/google-writer-wif-provision.sh. It requires the public-only export of a real, distinct writer issuer service-account subject (not yet provisioned), exact issuer, client and audience, and an explicit dedicated Google project. The plan mode uses only read operations to verify the existing reader provider, different subject, no existing writer account/pool and no direct project IAM binding for the future writer. Apply creates a separate service account, disables it, creates a separate pool and disabled provider, verifies empty direct service-account IAM policy and unchanged reader provider. No IAM binding, key, API enablement, token, workbook sharing or Sheets operation. This does not certify inherited IAM or actual Drive sharing. On any partial failure stop and inspect the new resources; do not retry blindly, automatically adopt or remove them. Offline tests substitute a fake gcloud, not actual Google calls. The real writer issuer client and public export, independent review of this script, exact CI and separate operator approval remain prerequisites to running apply. See https://docs.cloud.google.com/sdk/gcloud/reference/iam/workload-identity-pools/providers/create-oidc and https://docs.cloud.google.com/iam/docs/service-accounts-disable-enable .
