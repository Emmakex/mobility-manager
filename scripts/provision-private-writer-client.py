# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Local owner-operated plan/apply candidate. Writer client stays disabled."""
import http.client,json,os,pathlib,re,secrets,ssl,stat,sys,uuid,socket,fcntl
from urllib.parse import urlencode,urlsplit
from writer_client_config import writer_client,CLIENT,AUDIENCE,ISSUER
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
    require(not OUT.exists() and not OUT.is_symlink())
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
    require(lookup(CLIENT)==[])
    s,_,keys=call(PUBLIC+"/certs");require(s==200)
    require(all(not set(k).intersection({"d","p","q","dp","dq","qi","k"}) for k in keys["keys"]))
    public=[{f:k[f] for f in ("kty","use","alg","kid","n","e")} for k in keys["keys"] if (k.get("kty"),k.get("use"),k.get("alg"))==("RSA","sig","RS256")]
    require(1<=len(public)<=8 and len({k["kid"] for k in public})==len(public))
    if mode=="plan":
        print("MOBILITY_WRITER_ISSUER_PLAN_OK")
        print("NO_KEYCLOAK_CONFIG_CHANGES")
        return
    stage="CREATE_DISABLED_CLIENT"
    OUT.mkdir(mode=0o700)
    secret=secrets.token_hex(32);representation=writer_client(secret)
    # Preserve the private receipt on partial failure for explicit review.
    s,loc,_=call(BASE+"/clients","POST",representation,token);require(s==201)
    ident=urlsplit(loc).path.rsplit("/",1)[-1];require(str(uuid.UUID(ident))==ident)
    save(OUT/"client-receipt.json",{"clientId":CLIENT,"id":ident})
    stage="VERIFY_DISABLED_CLIENT"
    require(unique(CLIENT)==ident)
    actual=client(ident)
    for k in ("clientId","enabled","protocol","publicClient","clientAuthenticatorType","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","serviceAccountsEnabled","fullScopeAllowed","redirectUris","webOrigins","defaultClientScopes","optionalClientScopes"):
        require(actual[k]==representation[k])
    def mappers(v):
        return sorted([(m["name"],m["protocolMapper"],m["config"]) for m in v["protocolMappers"]],key=lambda x:x[0])
    require(mappers(actual)==mappers(representation))
    require(get(BASE+"/clients/"+ident+"/client-secret")["value"]==secret)
    u=user(ident);subject=u["id"]
    require(str(uuid.UUID(subject))==subject and subject!=reader_user["id"] and u["username"]=="service-account-"+CLIENT)
    stage="VERIFY_DISABLED_TOKEN_DENIAL"
    s,_,v=call(PUBLIC+"/token","POST",dict(grant_type="client_credentials",client_id=CLIENT,client_secret=secret))
    require(s in (400,401,403) and isinstance(v,dict) and not v.get("access_token"))
    require(client(reader)==before and user(reader)==reader_user and get(BASE+"/clients/"+reader+"/client-secret")["value"]==cfg["clientSecret"])
    stage="SAVE_PRIVATE_AND_PUBLIC"
    save(OUT/"client.json",dict(clientId=CLIENT,clientSecret=secret,issuer=ISSUER,audience=AUDIENCE))
    save(OUT/"public-identity.json",dict(issuer=ISSUER,audience=AUDIENCE,clientId=CLIENT,subject=subject,jwks={"keys":sorted(public,key=lambda k:k["kid"])}))
    print("MOBILITY_WRITER_ISSUER_DISABLED_OK")
    print("WRITER_TOKEN_DENIED")
    print("READER_CLIENT_UNCHANGED")
    print("PUBLIC_IDENTITY_EXPORTED")
    print("NO_CRM_WRITES")
if __name__=="__main__":
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ("plan","apply"))
        main(sys.argv[1])
    except Exception:
        print("MOBILITY_WRITER_ISSUER_FAILED_STAGE="+stage,file=sys.stderr);sys.exit(1)
