# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Recover only the receipt-pinned disabled writer, without new grants or secret output."""
import http.client,json,os,pathlib,ssl,stat,sys,uuid,socket,fcntl
from urllib.parse import urlencode
from writer_client_config import verify_writer_config,CLIENT,AUDIENCE,ISSUER
import re,base64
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
def save(path,v):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"w") as f:
        json.dump(v,f);f.flush();os.fsync(f.fileno())
def main(mode):
    global stage
    require(os.getuid()!=0 and socket.gethostname().split(".")[0]=="kairoseth-devops-01" and os.environ.get("GITHUB_ACTIONS")!="true")
    require(ROOT.is_dir() and not ROOT.is_symlink() and ROOT.stat().st_uid==os.getuid() and stat.S_IMODE(ROOT.stat().st_mode)==0o700)
    require(OUT.is_dir() and not OUT.is_symlink() and OUT.stat().st_uid==os.getuid() and stat.S_IMODE(OUT.stat().st_mode)==0o700)
    receipt=private(OUT/"client-receipt.json")
    require(set(receipt)=={"clientId","id"} and receipt["clientId"]==CLIENT and str(uuid.UUID(receipt["id"]))==receipt["id"])
    fd=os.open(ROOT/".tls-rotation.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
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
    stage="BASELINE"
    realm=get(BASE);require(realm["realm"]=="mobility-workload" and realm["enabled"] and not realm["registrationAllowed"] and realm["accessTokenLifespan"]==300)
    reader=unique(cfg["clientId"]);before=client(reader);reader_user=user(reader)
    require(before["enabled"] and before["serviceAccountsEnabled"] and not before["publicClient"] and reader_user["enabled"])
    require(get(BASE+"/clients/"+reader+"/client-secret")["value"]==cfg["clientSecret"])
    stage="INSPECT_RECEIPT"
    ident=unique(CLIENT);require(ident==receipt["id"] and ident!=reader)
    actual=client(ident)
    stage="VERIFY_DISABLED_WRITER"
    require(actual.get("enabled") is False)
    try:
        verify_writer_config(actual,allow_default_scopes=True)
    except ValueError as exc:
        codes={"DEFAULT_SCOPES_INVALID","WRITER_CONFIG_MISMATCH","WRITER_MAPPER_COUNT","WRITER_MAPPER_NAME","WRITER_MAPPER_TYPE","WRITER_MAPPER_CONFIG"}
        print("WRITER_CONFIG_CHECK="+(str(exc) if str(exc) in codes else "UNKNOWN"),file=sys.stderr)
        raise
    require(not any(p.exists() or p.is_symlink() for p in (OUT/"client.json",OUT/"public-identity.json")))
    subject_user=user(ident);subject=subject_user["id"]
    require(str(uuid.UUID(subject))==subject and subject!=reader_user["id"] and subject_user["username"]=="service-account-"+CLIENT and subject_user["enabled"] is True)
    stage="VERIFY_SCOPE_LINKS"
    prefix=BASE+"/clients/"+ident
    defaults=get(prefix+"/default-client-scopes")
    require(isinstance(defaults,list) and len(defaults)<=32 and get(prefix+"/optional-client-scopes")==[])
    require(sorted(s["name"] for s in defaults)==sorted(actual["defaultClientScopes"]))
    require(len({s["id"] for s in defaults})==len(defaults) and all(str(uuid.UUID(s["id"]))==s["id"] for s in defaults))
    stage="VERIFY_PUBLIC_KEYS"
    s,_,keys=call(PUBLIC+"/certs");require(s==200)
    require(all(not set(k).intersection({"d","p","q","dp","dq","qi","k"}) for k in keys["keys"]))
    public=[{f:k[f] for f in ("kty","use","alg","kid","n","e")} for k in keys["keys"] if (k.get("kty"),k.get("use"),k.get("alg"))==("RSA","sig","RS256")]
    require(1<=len(public)<=8 and len({k["kid"] for k in public})==len(public))
    for k in public:
        require(re.fullmatch(r"[A-Za-z0-9_-]{1,256}",k["kid"]) and re.fullmatch(r"[A-Za-z0-9_-]{1,1400}",k["n"]) and re.fullmatch(r"[A-Za-z0-9_-]{1,16}",k["e"]))
        n=int.from_bytes(base64.urlsafe_b64decode(k["n"]+"="*(-len(k["n"])%4)),"big")
        e=int.from_bytes(base64.urlsafe_b64decode(k["e"]+"="*(-len(k["e"])%4)),"big")
        require(2048<=n.bit_length()<=8192 and e>=3 and e%2==1)
    stage="VERIFY_EXISTING_SECRET"
    secret=get(prefix+"/client-secret")["value"]
    require(isinstance(secret,str) and re.fullmatch(r"[a-f0-9]{64}",secret) and secret!=cfg["clientSecret"])
    if mode=="plan":
        print("WRITER_DISABLED_SCOPE_RECOVERY_PLAN_OK")
        print("DEFAULT_SCOPE_LINKS_TO_REMOVE="+str(len(defaults)))
        print("NO_KEYCLOAK_CONFIG_CHANGES")
        return
    stage="REMOVE_ONLY_WRITER_SCOPE_LINKS"
    for scope in defaults:
        require(client(ident).get("enabled") is False)
        status,_,_=call(prefix+"/default-client-scopes/"+scope["id"],"DELETE",token=token)
        require(status==204)
    stage="VERIFY_RECOVERED_CONFIG"
    verify_writer_config(client(ident))
    require(get(prefix+"/default-client-scopes")==[] and get(prefix+"/optional-client-scopes")==[])
    require(user(ident)==subject_user and get(prefix+"/client-secret")["value"]==secret)
    stage="VERIFY_DISABLED_TOKEN_DENIAL"
    s,_,v=call(PUBLIC+"/token","POST",dict(grant_type="client_credentials",client_id=CLIENT,client_secret=secret))
    require(s in (400,401,403) and isinstance(v,dict) and not v.get("access_token"))
    require(client(reader)==before and user(reader)==reader_user and get(BASE+"/clients/"+reader+"/client-secret")["value"]==cfg["clientSecret"])
    stage="SAVE_PRIVATE_AND_PUBLIC"
    save(OUT/"client.json",dict(clientId=CLIENT,clientSecret=secret,issuer=ISSUER,audience=AUDIENCE))
    save(OUT/"public-identity.json",dict(issuer=ISSUER,audience=AUDIENCE,clientId=CLIENT,subject=subject,jwks={"keys":sorted(public,key=lambda k:k["kid"])}))
    print("MOBILITY_WRITER_ISSUER_DISABLED_OK")
    print("WRITER_DEFAULT_SCOPES_REMOVED")
    print("WRITER_TOKEN_DENIED")
    print("READER_CLIENT_UNCHANGED")
    print("PUBLIC_IDENTITY_EXPORTED")
    print("NO_CRM_WRITES")
if __name__=="__main__":
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ("plan","recover"))
        main(sys.argv[1])
    except Exception:
        print("MOBILITY_WRITER_RECOVERY_FAILED_STAGE="+stage,file=sys.stderr);sys.exit(1)
