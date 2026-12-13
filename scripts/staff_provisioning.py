# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Shared disabled-first provisioning for owner operation and disposable CI."""
import uuid
from urllib.parse import urlencode, urlsplit

BASE="/admin/realms/mobility-connection"
CLIENT="mobility-staff-enroller"
GROUP="mobility-web-staff"
POLICY="mobility-staff-service-only"
PERMISSION="mobility-staff-group-only"
SCOPES=["view","view-members","manage-members","manage-membership"]

def require(v):
    if not v: raise ValueError("STAFF_PROVISION_CHECK")

def expected(r,status):
    if r[0]!=status: raise ValueError("STAFF_PROVISION_HTTP_"+str(r[0]))
    return r[2]

def created(r):
    expected(r,201)
    ident=urlsplit(r[1]).path.rsplit("/",1)[-1]
    require(str(uuid.UUID(ident))==ident)
    return ident

def groups(adm):
    return expected(adm(BASE+"/groups?"+urlencode({"search":GROUP,"exact":"true","max":"2"})),200)

def clients(adm):
    return expected(adm(BASE+"/clients?"+urlencode({"clientId":CLIENT})),200)

def find_scope(adm):
    matches=[s for s in expected(adm(BASE+"/client-scopes"),200) if s.get("name")=="kc-admin-api"]
    require(len(matches)==1 and matches[0].get("protocol")=="openid-connect")
    return str(uuid.UUID(matches[0]["id"]))

def authz_path(adm):
    p=expected(adm(BASE+"/clients?"+urlencode({"clientId":"admin-permissions"})),200)
    require(len(p)==1 and p[0]["clientId"]=="admin-permissions")
    return BASE+"/clients/"+str(uuid.UUID(p[0]["id"]))+"/authz/resource-server"

def check_absent(adm,realm):
    require(groups(adm)==[] and clients(adm)==[])
    find_scope(adm)
    if realm.get("adminPermissionsEnabled") is True:
        path=authz_path(adm)
        for name in (POLICY,PERMISSION):
            require(expected(adm(path+"/policy?"+urlencode({"name":name,"max":"2"})),200)==[])

def stage_disabled(adm,secret,record):
    # Caller holds operator lock, checks closed realm, and authorizes FGAP.
    realm=expected(adm(BASE),200)
    require(realm.get("adminPermissionsEnabled") is True)
    check_absent(adm,realm)
    cid=created(adm(BASE+"/clients","POST",dict(
        clientId=CLIENT,secret=secret,enabled=False,protocol="openid-connect",
        publicClient=False,serviceAccountsEnabled=True,standardFlowEnabled=False,
        directAccessGrantsEnabled=False,implicitFlowEnabled=False,fullScopeAllowed=False,
        defaultClientScopes=[],optionalClientScopes=[])))
    record("client",cid)
    actual=expected(adm(BASE+"/clients/"+cid),200)
    require(actual["id"]==cid and actual["clientId"]==CLIENT)
    for k in ("enabled","publicClient","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","fullScopeAllowed"):
        require(actual.get(k) is False)
    require(actual.get("serviceAccountsEnabled") is True)
    require(expected(adm(BASE+"/clients/"+cid+"/client-secret"),200)["value"]==secret)
    service=str(uuid.UUID(expected(adm(BASE+"/clients/"+cid+"/service-account-user"),200)["id"]))
    record("service",service)
    require(expected(adm(BASE+"/users/"+service+"/groups"),200)==[])
    group=created(adm(BASE+"/groups","POST",{"name":GROUP}))
    record("group",group)
    g=expected(adm(BASE+"/groups/"+group),200)
    require(g["id"]==group and g["path"]=="/"+GROUP)
    require(expected(adm(BASE+"/groups/"+group+"/members"),200)==[])
    authz=authz_path(adm)
    expected(adm(authz+"/policy/user","POST",dict(name=POLICY,logic="POSITIVE",users=[service])),201)
    record("policy-created",POLICY)
    expected(adm(authz+"/permission/scope","POST",dict(name=PERMISSION,resourceType="Groups",resources=[group],scopes=SCOPES,policies=[POLICY])),201)
    record("permission-created",PERMISSION)
    scope=find_scope(adm)
    expected(adm(BASE+"/clients/"+cid+"/optional-client-scopes/"+scope,"PUT"),204)
    optional=expected(adm(BASE+"/clients/"+cid+"/optional-client-scopes"),200)
    defaults=expected(adm(BASE+"/clients/"+cid+"/default-client-scopes"),200)
    require([s["id"] for s in optional]==[scope] and not defaults)
    require(expected(adm(BASE+"/clients/"+cid),200)["enabled"] is False)
    return {"clientId":cid,"serviceSubject":service,"groupId":group}
