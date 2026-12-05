# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline private realm configuration generator. Never imports or deploys a realm."""
import json, os, pathlib, re, secrets, sys, uuid
from urllib.parse import urlsplit
PUBLIC_ORIGIN="https://mobility.kairoseth.com"
LAB_ORIGIN="https://localhost:18443"
LAB_RESOURCE="https://mobility.example.test/mcp"
FIXTURE_CALLBACK="https://chatgpt.com/connector/oauth/mobility-ci-fixture"
STABLE_CALLBACK="https://chatgpt.com/connector_platform_oauth_redirect"
REALM="mobility-connection"
CLIENT="mobility-chatgpt"
SCOPE="mobility:read"

def validate_callback(value):
    if value==STABLE_CALLBACK: return value
    p=urlsplit(value)
    if p.scheme!="https" or p.netloc!="chatgpt.com" or p.query or p.fragment or not re.fullmatch(r"/connector/oauth/[A-Za-z0-9_-]+",p.path) or value!="https://chatgpt.com"+p.path:
        raise ValueError("INVALID_EXACT_CALLBACK")
    return value

def build_config(callback, *, fixture=False):
    validate_callback(callback)
    if fixture and callback not in (FIXTURE_CALLBACK,STABLE_CALLBACK):
        raise ValueError("INVALID_FIXTURE_CALLBACK")
    if not fixture and callback==FIXTURE_CALLBACK:
        raise ValueError("FIXTURE_CALLBACK_FORBIDDEN")
    origin=LAB_ORIGIN if fixture else PUBLIC_ORIGIN
    resource=LAB_RESOURCE if fixture else PUBLIC_ORIGIN+"/mcp"
    data=dict(password=secrets.token_hex(32),rpSecret=secrets.token_hex(32),clientSecret=secrets.token_hex(32),subject=str(uuid.uuid4()),
              username="synthetic-owner" if fixture else "mobility-owner",issuer=origin+"/realms/"+REALM,resource=resource,callback=callback)
    disabled=dict(standardFlowEnabled=False,directAccessGrantsEnabled=False,implicitFlowEnabled=False,serviceAccountsEnabled=False)
    base=dict(enabled=True,protocol="openid-connect",publicClient=False,clientAuthenticatorType="client-secret",defaultClientScopes=[],optionalClientScopes=[],fullScopeAllowed=False,**disabled)
    rp=dict(base,clientId=CLIENT,secret=data["rpSecret"],standardFlowEnabled=True,redirectUris=[callback],webOrigins=[],attributes={"pkce.code.challenge.method":"S256"},optionalClientScopes=[SCOPE],
        protocolMappers=[{"name":"subject-identity","protocol":"openid-connect","protocolMapper":"oidc-sub-mapper","config":{"access.token.claim":"true","introspection.token.claim":"true","lightweight.claim":"false"}}])
    rs=dict(base,clientId=resource,secret=data["clientSecret"],attributes={"resource_url":resource})
    realm=dict(realm=REALM,enabled=True,sslRequired="all",registrationAllowed=False,resetPasswordAllowed=False,accessTokenLifespan=120,
        attributes={"frontendUrl":origin},users=[dict(id=data["subject"],username=data["username"],enabled=True,firstName="Mobility",lastName="Owner",
            email="owner@example.test" if fixture else None,emailVerified=fixture,requiredActions=[],credentials=[dict(type="password",value=data["password"],temporary=False)])],
        clientScopes=[dict(name=SCOPE,protocol="openid-connect",attributes={"include.in.token.scope":"true"},protocolMappers=[{"name":"resource-audience","protocol":"openid-connect","protocolMapper":"oidc-audience-mapper","config":{"included.client.audience":resource,"access.token.claim":"true","id.token.claim":"false","introspection.token.claim":"true"}}])],
        clients=[rp,rs])
    if not fixture:
        # Production owner cannot authenticate before reviewed enrollment.
        del realm["users"][0]["email"]
        realm["users"][0]["enabled"]=False
        realm["users"][0]["requiredActions"]=["UPDATE_PASSWORD","CONFIGURE_TOTP"]
        realm["users"][0]["credentials"][0]["temporary"]=True
        realm["bruteForceProtected"]=True
    return data,realm

def write_package(directory,callback,*,fixture=False):
    directory=pathlib.Path(directory)
    if directory.is_symlink() or not directory.is_dir() or directory.stat().st_uid!=os.getuid() or directory.stat().st_mode&0o077:
        raise ValueError("PRIVATE_DIRECTORY_REQUIRED")
    data,realm=build_config(callback,fixture=fixture)
    for name,value in (("private.json",data),("realm.json",realm)):
        fd=os.open(directory/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,"w") as f: json.dump(value,f)
    return data

if __name__=="__main__":
    try:
        if len(sys.argv)!=3 or sys.argv[1]!="prepare" or os.getuid()==0 or os.environ.get("GITHUB_ACTIONS")=="true":
            raise ValueError("OPERATOR_PREPARE_ONLY")
        validate_callback(sys.argv[2])
        if sys.argv[2]==FIXTURE_CALLBACK: raise ValueError("FIXTURE_CALLBACK_FORBIDDEN")
        os.umask(0o077)
        path=pathlib.Path.home()/".mobility-connection-staging"
        path.mkdir(mode=0o700,exist_ok=False)
        write_package(path,sys.argv[2])
        print("MOBILITY_PRIVATE_CONNECTION_PACKAGE_READY")
        print("NO_REALM_IMPORTED")
    except Exception:
        print("MOBILITY_CONNECTION_PACKAGE_PREPARATION_FAILED",file=sys.stderr)
        sys.exit(1)
