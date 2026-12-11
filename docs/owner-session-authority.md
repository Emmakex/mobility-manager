# 10C.17 — Owner session authority candidate

The current web runtime owns its in-memory WebSessions. The candidate private Unix authority resolves opaque session handles against that existing session store, uses fresh provider introspection and configured membership, and returns only a bounded owner projection. The review worker resolver independently pins the configured owner subject and checks expiry. No raw provider tokens, Google credentials or journal key are transferred. An opaque session handle remains a credential and must never be logged.

This is not independent authentication against a compromised web process: the authority is part of the trusted web authentication boundary. Before deployment, provision the owner subject from root-controlled configuration, restrict the Unix socket to the intended service identity, ensure it is not routed by Caddy, and verify socket ownership and peer access. No public registration, session endpoint or live service is added. No production runtime wiring, IAM changes, write access or CRM mutation. The future writer still needs exclusive custody and durable reconciliation gates.

Synthetic test uses the real WebSessions and policy with an injected identity provider to verify owner resolution, reader rejection, owner pinning, logout, revoked and expired sessions, and unavailable socket.
