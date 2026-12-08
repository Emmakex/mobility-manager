# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline client representation only. No Keycloak calls or production provisioning."""
import re
WEB_CLIENT = "mobility-web"
WEB_CALLBACK = "https://mobility.kairoseth.com/app/callback"

def web_client(secret):
    if not isinstance(secret, str) or not re.fullmatch(r"[a-f0-9]{64}", secret):
        raise ValueError("INVALID_WEB_CLIENT_SECRET")
    return dict(
        clientId=WEB_CLIENT, enabled=True, protocol="openid-connect",
        publicClient=False, clientAuthenticatorType="client-secret", secret=secret,
        standardFlowEnabled=True, directAccessGrantsEnabled=False,
        implicitFlowEnabled=False, serviceAccountsEnabled=False,
        fullScopeAllowed=False, redirectUris=[WEB_CALLBACK], webOrigins=[],
        defaultClientScopes=[], optionalClientScopes=[],
        attributes={"pkce.code.challenge.method":"S256"},
        protocolMappers=[
            {"name":"web-subject", "protocol":"openid-connect", "protocolMapper":"oidc-sub-mapper",
             "config":{"access.token.claim":"true","introspection.token.claim":"true","lightweight.claim":"false"}},
            {"name":"web-audience", "protocol":"openid-connect", "protocolMapper":"oidc-audience-mapper",
             "config":{"included.client.audience":WEB_CLIENT,"access.token.claim":"true","id.token.claim":"false","introspection.token.claim":"true"}}
        ])
