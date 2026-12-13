# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# CI-only disposable Keycloak realm: verify FGAP v2 with a real service-account token.
import os, json, pathlib, ssl, http.client, secrets, uuid, sys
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
    require(expected(adm(BASE),200)["adminPermissionsEnabled"] is True)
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
    stage="SERVICE_TOKEN"
    token=expected(call(TOKEN,"POST",dict(grant_type="client_credentials",client_id=client,client_secret=secret)),200)["access_token"]
    def delegated(path,method="GET",body=None):return call(path,method,body,token)
    stage="STAFF_CREATION"
    email="mobility-fixture-staff@example.invalid"
    template=dict(username=email,email=email,firstName="Fixture",lastName="Staff",enabled=False,emailVerified=False,requiredActions=["UPDATE_PASSWORD","CONFIGURE_TOTP"],groups=["/mobility-web-staff"],credentials=[dict(type="password",value=secrets.token_urlsafe(24)+"!Aa7",temporary=True)])
    staff=created(delegated(BASE+"/users","POST",template))
    path=BASE+"/users/"+staff
    u=expected(delegated(path),200);require(u["id"]==staff and u["enabled"] is False and set(u["requiredActions"])=={"UPDATE_PASSWORD","CONFIGURE_TOTP"})
    gs=expected(delegated(path+"/groups"),200);require(len(gs)==1 and gs[0]["id"]==group)
    # Match the production adapter's exact username and email queries.
    for field in ("username","email"):
        rows=expected(delegated(BASE+"/users?"+urlencode({field:email,"exact":"true","max":"2"})),200)
        require(len(rows)==1 and rows[0]["id"]==staff)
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
