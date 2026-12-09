# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Read-only receipt-pinned diagnostic; no writer token, configuration changes or secret output."""
import http.client,json,os,pathlib,ssl,stat,sys,uuid,socket,fcntl
from urllib.parse import urlencode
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
    expected=writer_client("a"*64)
    print("WRITER_RECEIPT_MATCH")
    print("WRITER_DISABLED="+str(actual.get("enabled") is False))
    keys=("clientId","enabled","protocol","publicClient","clientAuthenticatorType","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","serviceAccountsEnabled","fullScopeAllowed","redirectUris","webOrigins","defaultClientScopes","optionalClientScopes")
    def shape(v):
        if v is None:return "null"
        if isinstance(v,list):return "empty_list" if not v else "nonempty_list"
        if isinstance(v,bool):return "true" if v else "false"
        return type(v).__name__
    for k in keys:
        if k not in actual:print("FIELD_MISSING="+k)
        elif actual[k]!=expected[k]:print("FIELD_MISMATCH="+k+":"+shape(actual[k]))
    stage="INSPECT_MAPPERS"
    m=actual.get("protocolMappers")
    if not isinstance(m,list):
        print("MAPPERS_MISSING")
    else:
        print("MAPPER_COUNT="+str(len(m)))
        for e in expected["protocolMappers"]:
            found=[v for v in m if v.get("name")==e["name"]]
            if len(found)!=1:print("MAPPER_CARDINALITY="+e["name"]+":"+str(len(found)));continue
            v=found[0]
            print("MAPPER_TYPE_MATCH="+e["name"]+":"+str(v.get("protocolMapper")==e["protocolMapper"]))
            conf=v.get("config") or {}
            for k,val in e["config"].items():
                if conf.get(k)!=val:print("MAPPER_CONFIG_MISMATCH="+e["name"]+":"+k+":"+("missing" if k not in conf else "different"))
            print("MAPPER_EXTRA_CONFIG_COUNT="+e["name"]+":"+str(len(set(conf)-set(e["config"]))))
    stage="INSPECT_SUBJECT"
    s,_,v=call(BASE+"/clients/"+ident+"/service-account-user",token=token)
    print("SERVICE_ACCOUNT_HTTP="+str(s))
    if s==200 and isinstance(v,dict):
        print("SUBJECT_DISTINCT="+str(bool(v.get("id")) and v.get("id")!=reader_user["id"]))
        print("SERVICE_ACCOUNT_NAME_MATCH="+str(v.get("username")=="service-account-"+CLIENT))
        print("SERVICE_ACCOUNT_ENABLED="+str(v.get("enabled") is True))
    print("PRIVATE_CONFIG_PRESENT="+str((OUT/"client.json").exists()))
    print("PUBLIC_EXPORT_PRESENT="+str((OUT/"public-identity.json").exists()))
    print("NO_KEYCLOAK_CONFIG_CHANGES")
    print("MOBILITY_WRITER_INSPECTION_OK")
if __name__=="__main__":
    try:
        require(len(sys.argv)==1)
        main("inspect")
    except Exception:
        print("MOBILITY_WRITER_INSPECTION_FAILED_STAGE="+stage,file=sys.stderr);sys.exit(1)
