# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Receipt-pinned local issuer control. Enable only with an armed independent guard."""
import http.client,json,os,pathlib,ssl,stat,sys,uuid,socket,fcntl
from urllib.parse import urlencode
from writer_client_config import verify_writer_config,CLIENT,AUDIENCE,ISSUER
import re,subprocess
HOME=pathlib.Path.home()
ROOT=HOME/".mobility-identity-staging"
OUT=HOME/".mobility-writer-staging"
BASE="/admin/realms/mobility-workload"
PUBLIC="/realms/mobility-workload/protocol/openid-connect"
MASTER="/realms/master/protocol/openid-connect/token"
stage="PREFLIGHT"
def require(v):
    if not v: raise ValueError("CHECK_FAILED")
def private(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<=65536)
        return json.loads(f.read(65537))
def main(mode):
    global stage
    require(os.getuid()!=0 and socket.gethostname().split(".")[0]=="kairoseth-devops-01" and os.environ.get("GITHUB_ACTIONS")!="true")
    require(ROOT.is_dir() and not ROOT.is_symlink() and ROOT.stat().st_uid==os.getuid() and stat.S_IMODE(ROOT.stat().st_mode)==0o700)
    require(OUT.is_dir() and not OUT.is_symlink() and OUT.stat().st_uid==os.getuid() and stat.S_IMODE(OUT.stat().st_mode)==0o700)
    receipt=private(OUT/"client-receipt.json")
    require(set(receipt)=={"clientId","id"} and receipt["clientId"]==CLIENT and str(uuid.UUID(receipt["id"]))==receipt["id"])
    fd=os.open(ROOT/".tls-rotation.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    # Disable is allowed to wait for the bounded probe to release the TLS lock.
    fcntl.flock(fd,fcntl.LOCK_EX if mode=="disable" else fcntl.LOCK_EX|fcntl.LOCK_NB)
    ctx=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    def call(path,method="GET",data=None,token=None):
        require(path==MASTER or path==BASE or path.startswith((BASE+"/",PUBLIC+"/")))
        conn=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
        h={"Accept":"application/json"};body=None
        if token:h["Authorization"]="Bearer "+token
        if data is not None:
            form=path==MASTER or path==PUBLIC+"/token"
            body=(urlencode(data) if form else json.dumps(data)).encode()
            h["Content-Type"]="application/x-www-form-urlencoded" if form else "application/json"
        try:
            conn.request(method,path,body,h);res=conn.getresponse();raw=res.read(262145);require(len(raw)<=262144)
            return res.status,res.getheader("Location",""),json.loads(raw) if raw else None
        finally:conn.close()
    cfg=private(ROOT/"config.json")
    require(cfg["clientId"]=="mobility-workload" and cfg["issuer"]==ISSUER and cfg["audience"]=="mobility-google-wif")
    stage="ADMIN_AUTH"
    s,_,v=call(MASTER,"POST",dict(grant_type="password",client_id="admin-cli",username=cfg["adminUser"],password=cfg["adminPassword"]))
    require(s==200);token=v["access_token"]
    def get(path):
        s,_,v=call(path,token=token);require(s==200);return v
    def lookup(name):return get(BASE+"/clients?"+urlencode({"clientId":name}))
    def unique(name):
        a=lookup(name);require(len(a)==1 and a[0]["clientId"]==name);return a[0]["id"]
    def client(id):return get(BASE+"/clients/"+id)
    def user(id):return get(BASE+"/clients/"+id+"/service-account-user")
    if mode=="disable":
        stage="DISABLE_RECEIPT_PINNED_WRITER"
        ident=unique(CLIENT);require(ident==receipt["id"])
        prefix=BASE+"/clients/"+ident
        actual=client(ident)
        require(actual["id"]==ident and actual["clientId"]==CLIENT)
        if actual.get("enabled") is not False:
            # Emergency disable does not depend on broader preflight passing.
            s,_,_=call(prefix,"PUT",dict(clientId=CLIENT,enabled=False,authorizationServicesEnabled=False),token)
            require(s==204)
        require(client(ident).get("enabled") is False)
        print("WRITER_CLIENT_DISABLED_CONFIRMED")
        return
    stage="BASELINE"
    realm=get(BASE);require(realm["realm"]=="mobility-workload" and realm["enabled"] and not realm["registrationAllowed"] and realm["accessTokenLifespan"]==300)
    reader=unique(cfg["clientId"]);before=client(reader);reader_user=user(reader)
    require(before["enabled"] and before["serviceAccountsEnabled"] and not before["publicClient"] and reader_user["enabled"])
    require(get(BASE+"/clients/"+reader+"/client-secret")["value"]==cfg["clientSecret"])
    stage="VERIFY_WRITER"
    ident=unique(CLIENT);require(ident==receipt["id"] and ident!=reader)
    prefix=BASE+"/clients/"+ident
    baseline=client(ident)
    verify_writer_config(baseline)
    require(baseline.get("authorizationServicesEnabled",False) is False and baseline.get("type") is None)
    require(get(prefix+"/default-client-scopes")==[] and get(prefix+"/optional-client-scopes")==[])
    subject=user(ident)
    require(subject["id"]!=reader_user["id"] and subject["username"]=="service-account-"+CLIENT and subject["enabled"] is True)
    stage="VERIFY_PRIVATE_PROJECTION"
    local=private(OUT/"client.json")
    secret=get(prefix+"/client-secret")["value"]
    require(isinstance(secret,str) and re.fullmatch(r"[a-f0-9]{64}",secret) and secret!=cfg["clientSecret"])
    require(local==dict(clientId=CLIENT,clientSecret=secret,issuer=ISSUER,audience=AUDIENCE))
    exported=private(OUT/"public-identity.json")
    stage="VERIFY_LIVE_SIGNING_KEYS"
    s,_,keys=call(PUBLIC+"/certs");require(s==200)
    require(all(not set(k).intersection({"d","p","q","dp","dq","qi","k"}) for k in keys["keys"]))
    fields=("kty","use","alg","kid","n","e")
    public=[{f:k[f] for f in fields} for k in keys["keys"] if (k.get("kty"),k.get("use"),k.get("alg"))==("RSA","sig","RS256")]
    require(1<=len(public)<=8 and len({k["kid"] for k in public})==len(public))
    require(exported==dict(issuer=ISSUER,clientId=CLIENT,audience=AUDIENCE,subject=subject["id"],jwks={"keys":sorted(public,key=lambda k:k["kid"])}))
    require(before["enabled"] and reader_user["enabled"])
    print("WRITER_RECEIPT_AND_PRIVATE_PROJECTION_OK")
    print("WRITER_LIVE_JWKS_MATCH")
    if mode=="plan":
        print("WRITER_DISABLED")
        print("NO_KEYCLOAK_CONFIG_CHANGES")
        print("MOBILITY_LOCAL_WRITER_PILOT_PLAN_OK")
        return
    stage="VERIFY_ARMED_GUARD"
    require(mode=="enable")
    timer="mobility-writer-pilot-rollback.timer"
    guard=pathlib.Path("/opt/mobility-writer-pilot-guard")
    require(guard.is_dir() and not guard.is_symlink() and guard.stat().st_uid==0 and stat.S_IMODE(guard.stat().st_mode)==0o755)
    require(subprocess.check_output(["systemctl","show",timer,"-p","ActiveState","--value"],text=True).strip()=="active")
    require(subprocess.check_output(["systemctl","show",timer,"-p","SubState","--value"],text=True).strip()=="waiting")
    # The enable job is itself time-limited by systemd; the rollback job stops it
    # before issuing the independent disable request.
    require(subprocess.check_output(["systemctl","show","mobility-writer-pilot-enable.service","-p","ActiveState","--value"],text=True).strip() in ("active","activating"))
    stage="ENABLE_WRITER_ONLY"
    s,_,_=call(prefix,"PUT",dict(clientId=CLIENT,enabled=True,authorizationServicesEnabled=False),token)
    require(s==204)
    current=client(ident)
    require(current.get("enabled") is True)
    verify_writer_config(dict(current,enabled=False))
    require(dict(current,enabled=False)==baseline)
    require(get(prefix+"/client-secret")["value"]==secret and user(ident)==subject)
    require(client(reader)==before and user(reader)==reader_user)
    print("WRITER_TEMPORARILY_ENABLED")
    print("READER_CLIENT_UNCHANGED")

if __name__=="__main__":
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ("plan","enable","disable"))
        main(sys.argv[1])
    except Exception:
        print("MOBILITY_LOCAL_WRITER_CONTROL_FAILED_STAGE="+stage,file=sys.stderr)
        sys.exit(1)
