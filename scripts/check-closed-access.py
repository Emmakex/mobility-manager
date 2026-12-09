# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-operated closed realm audit. No configuration or account changes."""
import fcntl,http.client,json,os,pathlib,socket,ssl,stat,sys
from urllib.parse import urlencode
from connection_realm_config import load_production_package
from web_client_config import WEB_CLIENT,WEB_CALLBACK

HOME=pathlib.Path.home()
ROOT=HOME/".mobility-identity-staging"
BASE="/admin/realms/mobility-connection"
MASTER="/realms/master/protocol/openid-connect/token"
stage="PREFLIGHT"

def require(ok):
    if not ok: raise ValueError("CHECK_FAILED")

def main():
    global stage
    require(len(sys.argv)==1 and os.getuid()!=0 and socket.gethostname().split(".")[0]=="kairoseth-devops-01" and os.environ.get("GITHUB_ACTIONS")!="true")
    require(ROOT.is_dir() and not ROOT.is_symlink() and ROOT.stat().st_uid==os.getuid() and stat.S_IMODE(ROOT.stat().st_mode)==0o700)
    lock=os.open(ROOT/".tls-rotation.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    fd=os.open(ROOT/"config.json",os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<=65536)
        admin=json.loads(f.read(65537))
    owner=load_production_package(HOME/".mobility-connection-staging")
    ctx=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    def call(path,token=None,form=None):
        require((path==MASTER and form is not None and token is None) or (form is None and token is not None and (path==BASE or path.startswith(BASE+"/"))))
        conn=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
        h={"Accept":"application/json"}
        body=None
        if form is not None:
            body=urlencode(form).encode();h["Content-Type"]="application/x-www-form-urlencoded"
        if token is not None:h["Authorization"]="Bearer "+token
        try:
            conn.request("POST" if form is not None else "GET",path,body,h)
            res=conn.getresponse();raw=res.read(262145)
            require(res.status==200 and len(raw)<=262144)
            return json.loads(raw)
        finally:conn.close()
    stage="ADMIN_AUTH"
    token=call(MASTER,form=dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"]))["access_token"]
    del admin
    stage="CLOSED_REALM"
    realm=call(BASE,token)
    require(realm.get("realm")=="mobility-connection" and realm.get("enabled") is True)
    require(realm.get("registrationAllowed") is False and realm.get("resetPasswordAllowed") is False)
    require(realm.get("bruteForceProtected") is True)
    print("MOBILITY_PUBLIC_REGISTRATION_AND_RECOVERY_DISABLED")
    stage="OWNER_AUTHENTICATORS"
    u=call(BASE+"/users/"+owner["subject"],token)
    require(u["id"]==owner["subject"] and u["username"]==owner["username"] and u.get("enabled") is True)
    types={x.get("type") for x in call(BASE+"/users/"+owner["subject"]+"/credentials",token)}
    require({"password","otp"}.issubset(types))
    print("MOBILITY_OWNER_PASSWORD_AND_OTP_ENROLLED")
    stage="PRIVATE_WEB_CLIENT"
    clients=call(BASE+"/clients?"+urlencode({"clientId":WEB_CLIENT}),token)
    require(len(clients)==1 and clients[0]["clientId"]==WEB_CLIENT)
    c=call(BASE+"/clients/"+clients[0]["id"],token)
    require(c.get("enabled") is True and c.get("publicClient") is False and c.get("standardFlowEnabled") is True)
    for k in ("directAccessGrantsEnabled","implicitFlowEnabled","serviceAccountsEnabled","fullScopeAllowed"):
        require(c.get(k) is False)
    require(c.get("redirectUris")==[WEB_CALLBACK] and c.get("attributes",{}).get("pkce.code.challenge.method")=="S256")
    print("MOBILITY_PRIVATE_WEB_CLIENT_RESTRICTED")
    print("NO_KEYCLOAK_CONFIG_CHANGES")
    print("MOBILITY_CLOSED_ACCESS_AUDIT_OK")

if __name__=="__main__":
    try: main()
    except Exception:
        print("MOBILITY_CLOSED_ACCESS_AUDIT_FAILED_STAGE="+stage,file=sys.stderr)
        sys.exit(1)
