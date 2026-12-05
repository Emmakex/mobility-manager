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
