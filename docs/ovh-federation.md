# Phase 03D — OVH workload identity federation candidate

Decision date: 2026-12-05. Real one-shot Sheets adapter read already passed from Cloud Shell. Continuous OVH access is not yet demonstrated.

## Architecture and boundary

Prefer Google's Workload Identity Federation with an independently trusted OIDC workload issuer. Use a dedicated Mobility identity, distinct issuer realm/signing keys, audience and immutable subject, not a ChatGPT user token or another product's credentials. A dedicated realm on a verified compatible identity platform may be evaluated only after isolation and capacity review; do not modify Social Media Manager's issuer or reuse its clients. A locally self-signed JWT with a static uploaded public key is not selected as a shortcut. WIF avoids Google service-account keys; it still depends on secure external workload credentials, issuer key management and rotation.

The new adapter exchanges a current OIDC JWT via Google's STS, then uses the resulting federated credential only for IAM Credentials generateAccessToken on the dedicated CRM reader service account. STS requires the cloud-platform scope for this step; authorization must be restricted in IAM. Final access token is requested with spreadsheets.readonly and 600-second lifetime. The workbook grants Reader only. No write operation or wider role is added by application code. Google verifies the external assertion; local format checking is not cryptographic validation.

Private settings (all mutually exclusive with manual Google token or JSON key mode):

- MOBILITY_CRM_WORKBOOK_ID
- MOBILITY_CRM_FEDERATION_SUBJECT_FILE (owner-only regular file containing fresh external JWT; atomic replacement by approved issuer-side supervisor)
- MOBILITY_CRM_FEDERATION_AUDIENCE (full //iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/POOL/providers/PROVIDER identifier)
- MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT (dedicated mobility-crm-reader email)

The adapter caches the final token in memory and renews on demand, coalesces concurrent requests, re-reads the subject file on renewal and fails closed on failure. It does NOT mint or refresh the external OIDC assertion. A dedicated issuer client/subject supervisor and actual Google pool/provider provisioning are still required. No generic endpoints, secrets or production configuration in Git.

## Ordered acceptance gates

1. Run scripts/ovh-preflight.sh privately as the existing operator; reports only bounded capacity, tools, time sync, candidate listeners, DNS and credential-free HTTPS reachability. No sudo, configuration, install, service change or secrets. Port status is not a reservation. Confirm enough capacity and preserve other workloads.
2. Select trusted issuer deployment and dedicated service identity, with separate keys, scoped audience, short-lived JWT and rotation/revocation. Use established issuer implementation, not a custom authorization server. Verify JWT claims and issuer trust before creating Google provider. No public admin or token route by default.
3. In Google Cloud enable STS if needed; create a dedicated pool and provider with exact issuer, dedicated audience, immutable subject mapping and restrictive attribute condition. Grant roles/iam.workloadIdentityUser on ONLY the reader service account to the exact federated subject principal. Review existing policy, no pool-wide wildcard, no project-wide Token Creator grant, no additional workbook access.
4. Test valid assertion, wrong subject/audience, expiry and revoked trust; verify live adapter read and actual local MCP protocol against real workbook. Verify renewal within the same process, issuer failure and recovery, restart, revocation and cleanup. No raw tokens or CRM records in evidence.
5. Only after these gates, prepare a supervised private OVH runtime with rollback. Remote ChatGPT OAuth is separate; no public MCP endpoint yet.

Official references:
- https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-providers
- https://docs.cloud.google.com/iam/docs/best-practices-for-using-workload-identity-federation
- https://docs.cloud.google.com/iam/docs/reference/sts/rest/v1/TopLevel/token
- https://docs.cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/generateAccessToken

CI uses synthetic JWTs and mocked HTTPS responses; no actual federation, trusted issuer, cloud changes or OVH installation claimed.

## Private issuer lab and infrastructure decision

The operator's read-only OVH preflight completed. DNS resolution, clock synchronization and outbound HTTPS connectivity to the Google endpoints succeeded. Available resources justify an isolated laboratory evaluation, not automatic production allocation; an occupied candidate port and substantial allocated swap require capacity and listener rechecks before deployment. No host-specific inventory, addresses or private config are published. Use an isolated Node 22 runtime rather than changing the global runtime.

Google supports uploading an OIDC issuer's public JWKS to a WIF provider when discovery is not publicly accessible (official instructions linked above). Prefer an independently administered, private dedicated Keycloak instance for this initial workload-only experiment, with public JWKS explicitly uploaded after review. Do not expose issuer admin or token routes, reuse Social Media Manager's realm, or issue application tokens from a home-grown signer. Static uploaded public JWKS require a documented controlled key-rotation and revocation procedure. The issuer still has private signing material and a client credential; this is keyless for the Google service account only.

The new GitHub-hosted CI lab uses the exact Keycloak image digest previously exercised by the sister project. It is a disposable dev-mode test instance, not a deployment template. Random synthetic credentials, independent realm, loopback ephemeral HTTPS port, one-day lab certificate, bounded resources, no real Google calls or provider access. Checks discovery, service-account subject through the synthetic admin API, signed JWT via the public JWKS, exact issuer/audience/client, lifetime, two client-credentials exchanges, wrong secret and disabled password grant. Never print tokens or private configuration. No claim of production compatibility or successful Google STS until the separate live test. The next gate after successful lab is an independently scoped private issuer staging design, including persistence, backups, TLS, dedicated OS identity and key rotation. Do not deploy the lab script on OVH; it refuses non-GitHub-hosted environments.

## First real issuer CI result

Run [47521532973](https://github.com/Emmakex/mobility-manager/actions/runs/47521532973): core 59/59 passed, disposable Keycloak discovery passed, issuer lab failed at ADMIN_SUBJECT_LOOKUP. The remaining token checks did not execute. Inspection of the exact [ClientResource.java](https://github.com/keycloak/keycloak/blob/26.8.2/services/src/main/java/org/keycloak/services/resources/admin/ClientResource.java) and [ModelToRepresentation.java](https://github.com/keycloak/keycloak/blob/26.8.2/server-spi-private/src/main/java/org/keycloak/models/utils/ModelToRepresentation.java) shows the dedicated service-account endpoint returns a normal UserRepresentation and the conversion does not populate serviceAccountClientId. The original assertion demanded that field. The revised lab uses the exact verified client UUID and its enabled service account, checks the generated service-account username, and independently binds both signed token subjects to the returned user ID. It also separates admin token, client lookup, user lookup and signature failure stages. This is a source-supported candidate correction, not yet proof that the original failure was exclusively this field. No authorization policy weakened and no OVH changes.

## Issuer compatibility accepted; private persistence candidate

[Run 47521799194](https://github.com/Emmakex/mobility-manager/actions/runs/47521799194) at commit `0d05af8` passed core 59/59 and the disposable real issuer: TLS, JWKS signature, independently resolved service-account subject, exact audience, repeated client-credentials exchanges and invalid credential/password-grant rejection.

Private staging candidate: fixed Compose project mobility-identity-staging, separate persistent PostgreSQL volume and Keycloak realm; no shared credentials or networks, no public proxy, no DB host port, loopback HTTPS 18446, bounded container memory/CPU/logs, no auto-restart. Both images pinned; PostgreSQL digest was previously tested by the sister project (CI 47134253963), not yet tested by Mobility until the new job passes. Use `bash scripts/identity-private.sh plan` first; `install` creates only this candidate after fresh headroom and conflict checks, with Node 22.16.0. Requires >=5 GiB available memory and >=20% disk free after a provisional 4 GiB reserve. No sudo or global changes. Plan can fail if Docker root filesystem is inaccessible to the operator; resolve with a read-only host check rather than bypassing the gate.

Staging TLS is seven-day local-only material, not public trust. Google can be configured later with reviewed uploaded public JWKS, exact issuer and restricted subject/audience. The checker verifies and exports public-only issuer identity to an owner-only file and compares it after container recreation; never output or transfer the private config directory. Database password and client/admin secrets are generated locally; Docker administrators are trusted and env-file values remain accessible to them. Bootstrap admin remains during staging; remove/rotate and establish dedicated OS identity, backup/restore, key rotation/revocation, resource supervision and TLS renewal before persistent production use. No Google pool or IAM change, no live workbook access, no Caddy changes. `stop` stops only this stack, preserving its volume; failed install preserves state for diagnosis. CI cleans only disposable runner resources. Production access remains blocked pending the actual persistence CI and host test.

## Private staging preflight and first persistence CI

Operator confirmed MOBILITY_IDENTITY_PLAN_OK and both pinned images cached on OVH. No installation was performed. [Run 47522128151](https://github.com/Emmakex/mobility-manager/actions/runs/47522128151) passed core 59/59 and disposable issuer, started both persistent candidate containers and reached HTTPS discovery, but failed DATABASE_PORT_EXPOSED before persistence testing. The compose manifest has no PostgreSQL host port; the original checker treated any output of docker compose port as exposure. This is a likely checker incompatibility, not proof of actual isolation. The revised checker inspects only Docker's actual publication fields, requires no explicit bindings, no publish-all, the dedicated network, running state and no actual published ports; negative unit tests exercise host network and published ports. No weakening to allow localhost DB publication. Repeat full persistence CI before installation. No real host data or secret in repository.
