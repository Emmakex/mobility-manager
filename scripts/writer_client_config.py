# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline representation for a disabled, dedicated writer workload."""
import re
ISSUER="https://mobility-issuer.kairoseth.com/realms/mobility-workload"
CLIENT="mobility-writer-workload"
AUDIENCE="mobility-google-wif-writer"
def writer_client(secret):
    if not isinstance(secret,str) or not re.fullmatch(r"[a-f0-9]{64}",secret):
        raise ValueError("WRITER_SECRET_INVALID")
    return dict(clientId=CLIENT,enabled=False,protocol="openid-connect",
        publicClient=False,clientAuthenticatorType="client-secret",secret=secret,
        serviceAccountsEnabled=True,standardFlowEnabled=False,
        directAccessGrantsEnabled=False,implicitFlowEnabled=False,fullScopeAllowed=False,
        redirectUris=[],webOrigins=[],defaultClientScopes=[],optionalClientScopes=[],
        protocolMappers=[
          dict(name="subject",protocol="openid-connect",protocolMapper="oidc-sub-mapper",
               config={"access.token.claim":"true","introspection.token.claim":"true"}),
          dict(name="google-audience",protocol="openid-connect",protocolMapper="oidc-audience-mapper",
               config={"included.custom.audience":AUDIENCE,"access.token.claim":"true","id.token.claim":"false","introspection.token.claim":"true"})
        ])
