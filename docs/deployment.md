# Deployment gates

Proposed public hostname: mobility.kairoseth.com (owner reports DNS configured; resolution, certificate and server routing not verified). Do not advertise a live MCP endpoint until checks pass.

Plan: isolated OVH service identity, application directory, environment, database credentials and backup boundary. Separate public HTTPS gateway and private application listener; Caddy routes only explicit paths. Proposed routes /healthz and /mcp, with OAuth metadata/authorization routes determined from the implemented protocol. Health endpoint exposes no secrets or business data. Default deny, private staging before production.

Before deployment: verify DNS A/AAAA, target host, certificate, available resources, port availability, existing proxy/service layout and backup strategy. Do not modify other products. Use pinned runtime, reproducible artifact, read-only CI, explicit deploy approval, health and authentication checks, rollback to previous verified release. Secrets outside Git and command history, restrictive file permissions, no production data in tests.

Release evidence: exact commit, test output, dependency/license review, artifact digest, staging health, OAuth discovery and negative tests, read-only CRM verification, recovery test. Only then activate individually authorized writes. If a provider write is uncertain, reconcile instead of retrying. No deployment has occurred at this baseline.
