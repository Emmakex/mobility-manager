# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Disposable hosted CI only: toggle the already enrolled synthetic owner."""
import json,os,pathlib,ssl,http.client,sys
from urllib.parse import urlencode
from connection_realm_config import load_production_package
if os.environ.get("GITHUB_ACTIONS")!="true" or os.environ.get("RUNNER_ENVIRONMENT")!="github-hosted":
    raise SystemExit("CI_ONLY")
root=pathlib.Path.home()/".mobility-identity-staging"
cfg=load_production_package(pathlib.Path.home()/".mobility-connection-staging")
assert len(sys.argv)==2 and sys.argv[1] in ("enable","disable")
enabled=sys.argv[1]=="enable"
ctx=ssl.create_default_context(cafile=str(root/"tls.crt"))
def call(path,method="GET",body=None,token=None):
    c=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
    h={"Accept":"application/json"};data=None
    if token:h["Authorization"]="Bearer "+token
    if body is not None:
        form=path.startswith("/realms/master/")
        data=(urlencode(body) if form else json.dumps(body)).encode()
        h["Content-Type"]="application/x-www-form-urlencoded" if form else "application/json"
    try:
        c.request(method,path,data,h);r=c.getresponse();raw=r.read(262145)
        assert len(raw)<=262144
        return r.status,json.loads(raw) if raw else None
    finally:c.close()
admin=json.loads((root/"config.json").read_text())
s,v=call("/realms/master/protocol/openid-connect/token","POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"]))
assert s==200
a=v["access_token"];del admin,v
path="/admin/realms/mobility-connection/users/"+cfg["subject"]
s,u=call(path,token=a)
assert s==200 and u["id"]==cfg["subject"] and not u["requiredActions"] and u["enabled"] is not enabled
s,_=call(path,"PUT",{"enabled":enabled},a)
assert s==204
s,u=call(path,token=a)
assert s==200 and u["enabled"] is enabled
print("MOBILITY_DISPOSABLE_OWNER_STATE_OK")
