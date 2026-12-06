# Delivery gates

| Phase | Gate | Status |
| --- | --- | --- |
| 00 | Repository and reserved-rights notice | Complete |
| 01 | Architecture, security, CRM contract, UX and deployment criteria | Baseline documented |
| 02 | TypeScript core, typed MCP read/calculation tools, synthetic adapters, CI | Complete — synthetic lab only |
| 03 | Read-only CRM staging, schema and formula checks | Cloud Shell live read passed; private OVH issuer installed; Google WIF configured; real OVH MCP read and token renewal passed; isolated workload credential read passed; private health service installed; live recovery passed; boot configuration enabled and live health passed; live TLS rollover passed; TLS timer installed and initial check passed; encrypted local backup and isolated PostgreSQL restore passed; full isolated issuer recovery from actual encrypted backup passed; off-host encrypted copy verified; first unattended TLS renewal, scheduled backups and remaining credential lifecycle pending |
| 04 | OAuth gateway and independent approvals with negative tests | 04A protected-resource and loopback HTTP lab passed 77 tests and all 3 CI jobs; 04B confidential Keycloak OAuth/PKCE laboratory passed 80 tests and 4 CI jobs; 04C persistent dual-realm lab and refresh revocation passed 83 tests and 4 CI jobs; 04D limited OVH preflight passed, gateway port 18083 free; 04E private TLS introspection and public blocking passed 86 tests and 4 CI jobs; 04F status-only gateway and 04G atomic TLS projection passed 89 tests and 4 jobs each; 04H live maintenance upgrade and no-op passed; 04I RFC9207 and stable callback lab passed 91 tests and 4 jobs; 04J production-shaped import passed 92 tests and 5 jobs; 04K both live OVH realms and CRM health independently verified; 04L dual-realm encrypted recovery passed 92 tests and 5 jobs; 04M projection and fixed-port smoke passed 95 tests and 5 jobs; 04N actual dual archive and isolated restoration verified on OVH; 04O gateway installer syntax and hosted CI passed 95 tests and 5 jobs; 04P encrypted off-host copy verified; 04Q private gateway installed and negative checks verified on OVH; 04R central HTTPS edge preflight completed, candidate port occupied; 04S routing test typing failure corrected; 04T bounded proxy candidate, core test assertion syntax failed; 04U corrected typed fixtures and real upstream proxy smoke under CI; actual callback confirmation, enrollment, public routing and approvals pending |
| 05 | Transport quotes, job and fleet domain | Pending |
| 06 | Automotive appraisal, inventory, brokerage, sales | Pending |
| 07 | Financial reporting, reconciliation, reviewed CRM writes | Pending |
| 08 | Mail Manager and Calendar integration; explicit approvals | Pending |
| 09 | Premium accessible web UI, usability and accessibility tests | Pending |
| 10 | Isolated OVH deployment, staged pilot and recovery | Pending |
| 11 | Release 1.0.0, evidence, dependency/license and security review | Pending |

Each gate requires evidence; mocks do not prove production readiness. No automatic live deployment or paid infrastructure expansion without approval. Validate transport, vehicle-trading, tax, consumer and privacy obligations before commercial operations. The first implementation slice is complete as a local stdio lab against synthetic records. Real one-shot CRM adapter read has passed in Cloud Shell and real federated MCP reads passed on OVH. Real renewal after token expiry passed; supervised operation and remote MCP remain separate gates. Do not start live external writes prematurely.
