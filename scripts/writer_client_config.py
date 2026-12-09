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

def verify_writer_config(actual, allow_default_scopes=False):
    """Allow only documented inert normalization, never unknown extra claims."""
    expected=writer_client("a"*64)
    for k in ("clientId","enabled","protocol","publicClient","clientAuthenticatorType","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","serviceAccountsEnabled","fullScopeAllowed","redirectUris","webOrigins","defaultClientScopes","optionalClientScopes"):
        if k=="defaultClientScopes" and allow_default_scopes:
            if not isinstance(actual.get(k),list) or not all(isinstance(s,str) and s for s in actual[k]):
                raise ValueError("DEFAULT_SCOPES_INVALID")
        elif actual.get(k)!=expected[k]:
            raise ValueError("WRITER_CONFIG_MISMATCH")
    mappers=actual.get("protocolMappers")
    if not isinstance(mappers,list) or len(mappers)!=2:
        raise ValueError("WRITER_MAPPER_COUNT")
    for e in expected["protocolMappers"]:
        matches=[m for m in mappers if m.get("name")==e["name"]]
        if len(matches)!=1:
            raise ValueError("WRITER_MAPPER_NAME")
        m=matches[0]
        if m.get("protocol")!=e["protocol"] or m.get("protocolMapper")!=e["protocolMapper"]:
            raise ValueError("WRITER_MAPPER_TYPE")
        config=dict(m["config"])
        if e["name"]=="google-audience":
            # Keycloak may materialize its documented false lightweight default.
            if config.get("lightweight.claim")=="false":
                del config["lightweight.claim"]
            # Keycloak 26.8.2 getEffectiveModel materializes UserInfo=false
            # from id.token.claim=false even for this audience mapper.
            if config.get("userinfo.token.claim")=="false":
                del config["userinfo.token.claim"]
            # Never normalize included.client.audience (even empty): it
            # takes precedence over included.custom.audience in Keycloak.
        if config!=e["config"]:
            raise ValueError("WRITER_MAPPER_CONFIG")
