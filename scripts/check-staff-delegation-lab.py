# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# CI-only disposable Keycloak realm: verify FGAP v2 with a real service-account token.
import os, json, pathlib, ssl, http.client, secrets, uuid, sys, base64
from urllib.parse import urlencode, urlsplit
from connection_realm_config import load_production_package
if os.environ.get("GITHUB_ACTIONS")!="true" or os.environ.get("RUNNER_ENVIRONMENT")!="github-hosted":
    raise SystemExit("CI_ONLY")
ROOT=pathlib.Path.home()/".mobility-identity-staging"
BASE="/admin/realms/mobility-connection"
TOKEN="/realms/mobility-connection/protocol/openid-connect/token"
stage="BASELINE"
def require(v):
    if not v:raise ValueError("CHECK_FAILED")
def call(path,method="GET",body=None,token=None):
    ctx=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    conn=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
    headers={"Accept":"application/json"};data=None
    if token:headers["Authorization"]="Bearer "+token
    if body is not None:
        form=path.endswith("/protocol/openid-connect/token")
        data=(urlencode(body) if form else json.dumps(body)).encode()
        headers["Content-Type"]="application/x-www-form-urlencoded" if form else "application/json"
    try:
        conn.request(method,path,data,headers);res=conn.getresponse();raw=res.read(262145);require(len(raw)<=262144)
        return res.status,res.getheader("Location",""),json.loads(raw) if raw else None
    finally:conn.close()
def expected(r,status):
    if r[0]!=status:
        print("MOBILITY_FGAP_HTTP_STATUS="+str(r[0])+" EXPECTED="+str(status),flush=True)
        raise ValueError("HTTP_STATUS")
    return r[2]
def created(r):
    expected(r,201);ident=urlsplit(r[1]).path.rsplit("/",1)[-1];require(str(uuid.UUID(ident))==ident);return ident
def run():
    global stage
    cfg=load_production_package(pathlib.Path.home()/".mobility-connection-staging")
    admin=json.loads((ROOT/"config.json").read_text())
    a=expected(call("/realms/master/protocol/openid-connect/token","POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"])),200)["access_token"]
    del admin
    def adm(path,method="GET",body=None):return call(path,method,body,a)
    owner=cfg["subject"];ownerpath=BASE+"/users/"+owner
    before=expected(adm(ownerpath),200);require(before["enabled"] is False)
    stage="FGAP_ENABLE"
    expected(adm(BASE,"PUT",{"adminPermissionsEnabled":True}),204)
    realm=expected(adm(BASE),200)
    require(realm["adminPermissionsEnabled"] is True)
    require(realm.get("duplicateEmailsAllowed") is False)
    require(realm.get("registrationAllowed") is False)
    stage="STAFF_GROUPS"
    group=created(adm(BASE+"/groups","POST",{"name":"mobility-web-staff"}))
    other=created(adm(BASE+"/groups","POST",{"name":"mobility-fixture-outside"}))
    stage="SERVICE_ACCOUNT"
    secret=secrets.token_hex(32)
    client="mobility-staff-enroller"
    cid=created(adm(BASE+"/clients","POST",dict(clientId=client,secret=secret,enabled=True,protocol="openid-connect",publicClient=False,serviceAccountsEnabled=True,standardFlowEnabled=False,directAccessGrantsEnabled=False,implicitFlowEnabled=False,fullScopeAllowed=False,defaultClientScopes=[],optionalClientScopes=[])))
    service=expected(adm(BASE+"/clients/"+cid+"/service-account-user"),200)["id"]
    perm=expected(adm(BASE+"/clients?"+urlencode({"clientId":"admin-permissions"})),200)
    require(len(perm)==1)
    authz=BASE+"/clients/"+perm[0]["id"]+"/authz/resource-server"
    stage="STAFF_POLICY"
    expected(adm(authz+"/policy/user","POST",dict(name="mobility-staff-service-only",logic="POSITIVE",users=[service])),201)
    expected(adm(authz+"/permission/scope","POST",dict(name="mobility-staff-group-only",resourceType="Groups",resources=[group],scopes=["view","view-members","manage-members","manage-membership"],policies=["mobility-staff-service-only"])),201)
    stage="ADMIN_API_SCOPE"
    # Keycloak 26.8.2 requires the built-in scope AND the realm Admin API audience.
    # Assign it only to this disposable client, as an optional scope; no admin roles.
    scopes=expected(adm(BASE+"/client-scopes"),200)
    matches=[s for s in scopes if s.get("name")=="kc-admin-api"]
    require(len(matches)==1 and matches[0].get("protocol")=="openid-connect")
    scope_id=str(uuid.UUID(matches[0]["id"]))
    expected(adm(BASE+"/clients/"+cid+"/optional-client-scopes/"+scope_id,"PUT"),204)
    optional=expected(adm(BASE+"/clients/"+cid+"/optional-client-scopes"),200)
    defaults=expected(adm(BASE+"/clients/"+cid+"/default-client-scopes"),200)
    require([s["id"] for s in optional]==[scope_id] and not defaults)
    require(expected(adm(BASE+"/clients/"+cid),200)["fullScopeAllowed"] is False)
    stage="UNSCOPED_TOKEN_DENIED"
    grant=dict(grant_type="client_credentials",client_id=client,client_secret=secret)
    unscoped=expected(call(TOKEN,"POST",grant),200)["access_token"]
    expected(call(ownerpath,token=unscoped),401)
    del unscoped
    stage="SERVICE_TOKEN"
    token=expected(call(TOKEN,"POST",{**grant,"scope":"kc-admin-api"}),200)["access_token"]
    # Decode only for diagnostic assertions, never as an authorization decision.
    payload=token.split(".")[1]
    claims=json.loads(base64.urlsafe_b64decode(payload+"="*(-len(payload)%4)))
    issuer=claims["iss"]
    require(isinstance(issuer,str) and issuer.endswith("/realms/mobility-connection"))
    audience=issuer.removesuffix("/realms/mobility-connection")+BASE
    aud=claims.get("aud",[])
    require(audience in ([aud] if isinstance(aud,str) else aud))
    require("kc-admin-api" in claims.get("scope","").split())
    require(claims.get("azp")==client and claims.get("sub")==service)
    require(not claims.get("resource_access",{}).get("realm-management",{}).get("roles",[]))
    print("MOBILITY_FGAP_ADMIN_API_SCOPE_AND_AUDIENCE_OK",flush=True)
    def delegated(path,method="GET",body=None):return call(path,method,body,token)
    stage="STAFF_CREATION"
    email="mobility-fixture-staff@example.invalid"
    template=dict(username=email,email=email,firstName="Fixture",lastName="Staff",enabled=False,emailVerified=False,requiredActions=["UPDATE_PASSWORD","CONFIGURE_TOTP"],groups=["/mobility-web-staff"],credentials=[dict(type="password",value=secrets.token_urlsafe(24)+"!Aa7",temporary=True)])
    staff=created(delegated(BASE+"/users","POST",template))
    print("MOBILITY_FGAP_STAFF_CREATED_DISABLED",flush=True)
    stage="STAFF_EXACT_READ"
    path=BASE+"/users/"+staff
    u=expected(delegated(path),200);require(u["id"]==staff and u["enabled"] is False and set(u["requiredActions"])=={"UPDATE_PASSWORD","CONFIGURE_TOTP"})
    stage="STAFF_GROUP_READ"
    gs=expected(delegated(path+"/groups"),200);require(len(gs)==1 and gs[0]["id"]==group)
    require(expected(delegated(path+"/groups/count"),200)["count"]==1)
    actual=expected(adm(path+"/groups"),200)
    require(len(actual)==1 and actual[0]["id"]==group)
    stage="NO_GLOBAL_USER_QUERY"
    # No realm-management query-users/view-users/manage-users role. Exact UUID
    # readback is sufficient; user creation itself enforces uniqueness.
    expected(delegated(BASE+"/users"),403)
    for field in ("username","email"):
        expected(delegated(BASE+"/users?"+urlencode({field:email,"exact":"true","max":"2"})),403)
    expected(delegated(ownerpath),403)
    stage="DUPLICATE_BOUNDARY"
    expected(delegated(BASE+"/users","POST",template),409)
    outside_email="mobility-fixture-private@example.invalid"
    outside=created(adm(BASE+"/users","POST",{
        **template,"username":outside_email,"email":outside_email,
        "groups":["/mobility-fixture-outside"]
    }))
    outside_path=BASE+"/users/"+outside
    expected(delegated(outside_path),403)
    new_name="mobility-fixture-collision@example.invalid"
    expected(delegated(BASE+"/users","POST",{
        **template,"username":new_name,"email":outside_email
    }),409)
    require(expected(adm(BASE+"/users?"+urlencode({"username":new_name,"exact":"true"})),200)==[])
    require(len(expected(adm(BASE+"/users?"+urlencode({"email":outside_email,"exact":"true"})),200))==1)
    require(expected(adm(outside_path),200)["enabled"] is False)
    print("MOBILITY_FGAP_DUPLICATES_DENIED_WITHOUT_GLOBAL_QUERY",flush=True)
    stage="STAFF_ENABLE"
    expected(delegated(path,"PUT",{"enabled":True}),204)
    require(expected(delegated(path),200)["enabled"] is True)
    print("MOBILITY_FGAP_STAFF_CREATE_ENABLE_OK",flush=True)
    stage="NEGATIVE_BOUNDARY"
    # Disposable owner and outside group: even a harmless update must be denied.
    for p,m,d in [(ownerpath,"PUT",{"enabled":False}),(ownerpath+"/reset-password","PUT",dict(type="password",value=secrets.token_urlsafe(24)+"!Aa7",temporary=True)),(ownerpath+"/groups/"+group,"PUT",None),(BASE+"/groups/"+other,"PUT",{"name":"mobility-fixture-outside"}),(BASE,"PUT",{"registrationAllowed":False}),(BASE+"/clients/"+cid,"PUT",{"enabled":True}),(path+"/groups/"+other,"PUT",None)]:
        expected(delegated(p,m,d),403)
    for i,groups in enumerate(([],["/mobility-fixture-outside"],["/mobility-web-staff","/mobility-fixture-outside"])):
        address="mobility-denied-"+str(i)+"@example.invalid"
        expected(delegated(BASE+"/users","POST",{**template,"username":address,"email":address,"groups":groups}),403)
        require(expected(adm(BASE+"/users?"+urlencode({"username":address,"exact":"true"})),200)==[])
    owner_after=expected(adm(ownerpath),200)
    require(owner_after["id"]==before["id"] and owner_after["enabled"]==before["enabled"] and owner_after["requiredActions"]==before["requiredActions"])
    print("MOBILITY_FGAP_OWNER_REALM_CLIENT_OUTSIDE_GROUP_DENIED",flush=True)
    print("MOBILITY_FGAP_STAFF_DELEGATION_LAB_OK",flush=True)
if __name__=="__main__":
    try:run()
    except Exception:
        print("MOBILITY_FGAP_FAILED_STAGE="+stage,file=sys.stderr,flush=True)
        sys.exit(1)
