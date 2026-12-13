# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-only OVH plan and disabled-first staff identity staging. No user creation."""
import fcntl, http.client, json, os, pathlib, secrets, socket, ssl, stat, sys, time
from urllib.parse import urlencode
from connection_realm_config import load_production_package
from staff_provisioning import BASE, CLIENT, require, expected, check_absent, stage_disabled

HOME=pathlib.Path.home()
ROOT=HOME/".mobility-identity-staging"
MASTER="/realms/master/protocol/openid-connect/token"
stage="PREFLIGHT"

def private_json(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<=65536)
        return json.loads(f.read(65537))

def save(path,value):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"w") as f:
        json.dump(value,f);f.flush();os.fsync(f.fileno())
    d=os.open(path.parent,os.O_DIRECTORY|os.O_RDONLY|os.O_NOFOLLOW)
    try:os.fsync(d)
    finally:os.close(d)

def main():
    global stage
    require(len(sys.argv) in (2,3) and sys.argv[1] in ("plan","stage"))
    mode=sys.argv[1]
    require((mode=="plan" and len(sys.argv)==2) or (mode=="stage" and len(sys.argv)==3))
    require(os.getuid()!=0 and socket.gethostname().split(".")[0]=="kairoseth-devops-01" and os.environ.get("GITHUB_ACTIONS")!="true")
    require(ROOT.is_dir() and not ROOT.is_symlink() and ROOT.stat().st_uid==os.getuid() and stat.S_IMODE(ROOT.stat().st_mode)==0o700)
    lock=os.open(ROOT/".tls-rotation.lock",os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    cfg=load_production_package(HOME/".mobility-connection-staging")
    ctx=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    def call(path,method="GET",body=None,token=None):
        require(path==MASTER or path==BASE or path.startswith(BASE+"/"))
        if mode=="plan":require(method=="GET" or path==MASTER)
        conn=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
        h={"Accept":"application/json"};data=None
        if token:h["Authorization"]="Bearer "+token
        if body is not None:
            form=path==MASTER
            data=(urlencode(body) if form else json.dumps(body)).encode()
            h["Content-Type"]="application/x-www-form-urlencoded" if form else "application/json"
        try:
            conn.request(method,path,data,h);res=conn.getresponse();raw=res.read(262145);require(len(raw)<=262144)
            return res.status,res.getheader("Location",""),json.loads(raw) if raw else None
        finally:conn.close()
    admin=private_json(ROOT/"config.json")
    a=expected(call(MASTER,"POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"])),200)["access_token"]
    del admin
    def adm(path,method="GET",body=None):return call(path,method,body,a)
    stage="BASELINE"
    realm=expected(adm(BASE),200)
    require(realm["realm"]=="mobility-connection" and realm["enabled"] is True)
    for k in ("registrationAllowed","resetPasswordAllowed","duplicateEmailsAllowed"):
        require(realm.get(k) is False)
    require(realm.get("bruteForceProtected") is True)
    ownerpath=BASE+"/users/"+cfg["subject"]
    before=expected(adm(ownerpath),200)
    require(before["id"]==cfg["subject"] and before["username"]==cfg["username"] and before["enabled"] is True and not before["requiredActions"])
    require({x["type"] for x in expected(adm(ownerpath+"/credentials"),200)}=={"password","otp"})
    check_absent(adm,realm)
    # Snapshot exact existing client representations for unchanged-state readback.
    existing={}
    for name in ("mobility-web","mobility-chatgpt",cfg["resource"]):
        matches=expected(adm(BASE+"/clients?"+urlencode({"clientId":name})),200)
        require(len(matches)==1 and matches[0]["clientId"]==name)
        ident=matches[0]["id"]
        existing[ident]=expected(adm(BASE+"/clients/"+ident),200)
    print("MOBILITY_STAFF_PRODUCTION_PLAN_OK",flush=True)
    print("FGAP_ALREADY_ENABLED="+("YES" if realm.get("adminPermissionsEnabled") is True else "NO"),flush=True)
    if mode=="plan":
        print("NO_KEYCLOAK_CONFIG_CHANGES\nNO_STAFF_ACCOUNTS\nNO_CRM_WRITES");return
    stage="BACKUP_AND_CONSENT"
    # The supplied path is a fresh owner-operated verified encrypted backup.
    # This checks age and archive checksum, not off-host custody or restore freshness.
    backup=pathlib.Path(sys.argv[2])
    require(backup.is_absolute() and backup.parent==HOME/".mobility-backups" and backup.name.startswith("identity.") and not backup.is_symlink() and backup.is_dir())
    require(backup.stat().st_uid==os.getuid() and stat.S_IMODE(backup.stat().st_mode)==0o700 and 0<=time.time()-backup.stat().st_mtime<=3600)
    import hashlib
    archive=backup/"identity.tar.gpg"
    fd=os.open(archive,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno());require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o600)
        digest=hashlib.file_digest(f,"sha256").hexdigest()
    sums=backup/"SHA256SUMS"
    fd=os.open(sums,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"r") as f:
        s=os.fstat(f.fileno());require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and s.st_size<4096)
        require(f.read().strip().split()==[digest,"identity.tar.gpg"])
    with open("/dev/tty","w") as tty:
        tty.write("Verified encrypted backup and exclusive owner maintenance required. Enable FGAP if needed and stage only a disabled staff service? Type STAGE DISABLED STAFF IDENTITY: ");tty.flush()
    with open("/dev/tty","r") as tty:
        require(tty.readline().strip()=="STAGE DISABLED STAFF IDENTITY")
    work=HOME/".mobility-staff-staging"
    work.mkdir(mode=0o700,exist_ok=False)
    save(work/"intent.json",{"mode":"disabled-stage","ownerSubject":cfg["subject"],"fgapBefore":realm.get("adminPermissionsEnabled") is True,"createdAt":int(time.time()),"backupSha256":digest})
    secret=secrets.token_hex(32)
    # Persist secret privately before any provider mutation, to support reconciliation.
    save(work/"secret.json",{"clientSecret":secret})
    def record(kind,ident):
        save(work/("receipt-"+kind+".json"),{"kind":kind,"id":ident})
    stage="FGAP"
    if realm.get("adminPermissionsEnabled") is not True:
        expected(adm(BASE,"PUT",{"adminPermissionsEnabled":True}),204)
    require(expected(adm(BASE),200)["adminPermissionsEnabled"] is True)
    stage="DISABLED_SERVICE"
    result=stage_disabled(adm,secret,record)
    stage="VERIFY_EXISTING"
    after=expected(adm(ownerpath),200)
    for k in ("id","username","enabled","requiredActions"):
        require(before[k]==after[k])
    for ident,v in existing.items():require(expected(adm(BASE+"/clients/"+ident),200)==v)
    save(work/"client.json",{"ownerSubject":cfg["subject"],"groupId":result["groupId"],"serviceSubject":result["serviceSubject"],"clientSecret":secret})
    save(work/"staged.json",{"clientId":result["clientId"],"groupId":result["groupId"],"serviceSubject":result["serviceSubject"],"enabled":False})
    print("MOBILITY_STAFF_IDENTITY_STAGED_DISABLED")
    print("NO_STAFF_ACCOUNTS\nNO_STAFF_RUNTIME_ACTIVATION\nNO_CRM_WRITES")
if __name__=="__main__":
    os.umask(0o077)
    try:main()
    except Exception:
        print("MOBILITY_STAFF_PROVISION_FAILED_STAGE="+stage,file=sys.stderr)
        print("DO_NOT_RETRY_PARTIAL_STAGE",file=sys.stderr)
        sys.exit(1)
