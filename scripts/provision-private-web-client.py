# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-operated, local-only additive client provisioning. No realm or owner changes."""
import http.client,json,os,pathlib,re,secrets,ssl,stat,sys,uuid,socket
from urllib.parse import urlencode,urlsplit
from connection_realm_config import load_production_package
from web_client_config import web_client, WEB_CLIENT
HOME=pathlib.Path.home()
ROOT=HOME/".mobility-identity-staging"
BASE="/admin/realms/mobility-connection"
CLIENTS=BASE+"/clients"
stage="PREFLIGHT"
def require(v):
    if not v:raise ValueError("CHECK_FAILED")
def private(path,maxsize=65536):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<=maxsize)
        data=f.read(maxsize+1);require(len(data)<=maxsize)
        return json.loads(data)
def save(path,v):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"w") as f:
        json.dump(v,f);f.flush();os.fsync(f.fileno())
def main(mode,work):
    global stage
    require(os.getuid()!=0 and socket.gethostname().split(".")[0]=="kairoseth-devops-01" and os.environ.get("GITHUB_ACTIONS")!="true")
    require(work.parent==HOME and work.name.startswith(".mobility-web-install.") and not work.is_symlink() and work.is_dir() and work.stat().st_uid==os.getuid() and stat.S_IMODE(work.stat().st_mode)==0o700)
    cfg=load_production_package(HOME/".mobility-connection-staging")
    ctx=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    def call(path,method="GET",data=None,token=None):
        require(path.startswith((BASE+"/", "/realms/master/protocol/openid-connect/token")) or path==BASE)
        conn=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
        h={"Accept":"application/json"};body=None
        if token:h["Authorization"]="Bearer "+token
        if data is not None:
            form=path.startswith("/realms/master/")
            body=(urlencode(data) if form else json.dumps(data)).encode()
            h["Content-Type"]="application/x-www-form-urlencoded" if form else "application/json"
        try:
            conn.request(method,path,body,h);res=conn.getresponse();raw=res.read(262145);require(len(raw)<=262144)
            return res.status,res.getheader("Location",""),json.loads(raw) if raw else None
        finally:conn.close()
    admin=private(ROOT/"config.json")
    s,_,v=call("/realms/master/protocol/openid-connect/token","POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"]))
    require(s==200);token=v["access_token"];del admin,v
    def get(path):
        s,_,v=call(path,token=token);require(s==200);return v
    def lookup(name):return get(CLIENTS+"?"+urlencode({"clientId":name}))
    def unique(name):
        a=lookup(name);require(len(a)==1 and a[0]["clientId"]==name);return a[0]
    def delete_created(receipt):
        require(receipt["clientId"]==WEB_CLIENT and str(uuid.UUID(receipt["id"]))==receipt["id"])
        current=unique(WEB_CLIENT);require(current["id"]==receipt["id"])
        s,_,_=call(CLIENTS+"/"+receipt["id"],"DELETE",token=token);require(s==204 and lookup(WEB_CLIENT)==[])
    if mode=="rollback":
        stage="ROLLBACK"
        delete_created(private(work/"client-receipt.json"))
        print("MOBILITY_WEB_CLIENT_ROLLBACK_OK");return
    require(mode=="apply")
    stage="BASELINE"
    realm=get(BASE)
    require(realm["realm"]=="mobility-connection" and realm["enabled"] and not realm["registrationAllowed"] and realm["bruteForceProtected"])
    u=get(BASE+"/users/"+cfg["subject"])
    require(u["id"]==cfg["subject"] and u["username"]==cfg["username"] and u["enabled"] and not u["requiredActions"])
    require({x["type"] for x in get(BASE+"/users/"+cfg["subject"]+"/credentials")}=={"password","otp"})
    for name,key in (("mobility-chatgpt","rpSecret"),(cfg["resource"],"clientSecret")):
        existing=unique(name)
        require(get(CLIENTS+"/"+existing["id"]+"/client-secret")["value"]==cfg[key])
    require(lookup(WEB_CLIENT)==[])
    require(not (work/"web.json").exists() and not (work/"client-receipt.json").exists())
    secret=secrets.token_hex(32);representation=web_client(secret)
    stage="CREATE_CLIENT"
    s,loc,_=call(CLIENTS,"POST",representation,token);require(s==201)
    # Pin rollback to the newly created UUID returned by Keycloak, never a name-only delete.
    ident=urlsplit(loc).path.rsplit("/",1)[-1];require(str(uuid.UUID(ident))==ident)
    receipt={"clientId":WEB_CLIENT,"id":ident}
    save(work/"client-receipt.json",receipt)
    try:
        stage="VERIFY_CLIENT"
        v=unique(WEB_CLIENT);require(v["id"]==ident)
        actual=get(CLIENTS+"/"+ident)
        for k in ("clientId","enabled","publicClient","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","serviceAccountsEnabled","fullScopeAllowed","redirectUris","defaultClientScopes","optionalClientScopes"):
            require(actual[k]==representation[k])
        require(actual["attributes"]["pkce.code.challenge.method"]=="S256")
        require(get(CLIENTS+"/"+ident+"/client-secret")["value"]==secret)
        save(work/"web.json",{"clientSecret":secret,"membership":{"workspaceId":"mobility-owner","ownerSubject":cfg["subject"],"members":[{"subject":cfg["subject"],"role":"owner","enabled":True}]}})
    except Exception:
        delete_created(receipt);(work/"client-receipt.json").unlink();raise
    print("MOBILITY_WEB_CLIENT_PROVISIONED")
    print("EXISTING_OWNER_AND_MCP_UNCHANGED")
if __name__=="__main__":
    try:
        require(len(sys.argv)==3 and sys.argv[1] in ("apply","rollback"))
        main(sys.argv[1],pathlib.Path(sys.argv[2]))
    except Exception:
        print("MOBILITY_WEB_CLIENT_FAILED_STAGE="+stage,file=sys.stderr);sys.exit(1)
