# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-operated activation of the already deployed private staff enrollment."""
import fcntl, http.client, json, os, pathlib, signal, socket, ssl, stat, subprocess, sys
from urllib.parse import urlencode
from connection_realm_config import load_production_package
from staff_provisioning import BASE, CLIENT, GROUP, require, expected, find_scope

HOME=pathlib.Path.home()
ROOT=HOME/".mobility-identity-staging"
STAGING=HOME/".mobility-staff-staging"
REPO=pathlib.Path(__file__).resolve().parents[1]
MASTER="/realms/master/protocol/openid-connect/token"
UNIT="mobility-staff-enrollment"
LINK=pathlib.Path("/etc/systemd/system/multi-user.target.wants/"+UNIT+".socket")
NODE="/opt/mobility-runtime/node/bin/node"
stage="PREFLIGHT"

def run(args, data=None, timeout=30):
    return subprocess.run(args,input=data,text=True,capture_output=True,check=True,timeout=timeout).stdout.strip()

def sudo(*args,timeout=30):
    return run(["sudo","-n",*args],timeout=timeout)

def state(unit):
    return run(["systemctl","show",unit,"-p","ActiveState","--value"])

def private_json(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<=65536)
        return json.loads(f.read(65537))

def interrupted(*_):
    raise InterruptedError()

def main():
    global stage
    require(len(sys.argv)==4 and sys.argv[1] in ("plan","activate"))
    mode,commit,ci=sys.argv[1:]
    require(os.getuid()!=0 and HOME==pathlib.Path("/home/ubuntu") and socket.gethostname().split(".")[0]=="kairoseth-devops-01" and os.environ.get("GITHUB_ACTIONS")!="true")
    import re
    require(re.fullmatch("[0-9a-f]{40}",commit) and ci.isdigit())
    require(run(["git","-C",str(REPO),"rev-parse","HEAD"])==commit)
    require(not run(["git","-C",str(REPO),"status","--porcelain","--untracked-files=no"]))
    if mode=="activate":
        r=json.loads(run(["curl","-q","-fsS","--max-time","25","https://api.github.com/repos/Emmakex/mobility-manager/actions/runs/"+ci]))
        require(r["head_sha"]==commit and r["status"]=="completed" and r["conclusion"]=="success" and r["event"]=="push" and r["head_branch"]=="main")
    for d in (ROOT,STAGING):
        require(d.is_dir() and not d.is_symlink() and d.stat().st_uid==os.getuid() and stat.S_IMODE(d.stat().st_mode)==0o700)
    locks=[]
    for p in (HOME/".mobility-web-upgrade.lock",ROOT/".tls-rotation.lock",STAGING/".activation.lock"):
        fd=os.open(p,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);locks.append(fd)
    cfg=private_json(STAGING/"client.json");receipt=private_json(STAGING/"staged.json")
    require(set(cfg)=={"ownerSubject","groupId","serviceSubject","clientSecret"} and set(receipt)=={"clientId","groupId","serviceSubject","enabled"} and receipt["enabled"] is False)
    require(cfg["groupId"]==receipt["groupId"] and cfg["serviceSubject"]==receipt["serviceSubject"])
    import uuid
    require(all(str(uuid.UUID(v))==v for v in (cfg["ownerSubject"],cfg["groupId"],cfg["serviceSubject"],receipt["clientId"])))
    require(re.fullmatch("[a-f0-9]{64}",cfg["clientSecret"]))
    package=load_production_package(HOME/".mobility-connection-staging")
    require(package["subject"]==cfg["ownerSubject"])
    stage="HOST"
    for u in ("mobility-private-web.service","mobility-connection-proxy.service","mobility-owner-session.socket","mobility-crm-dashboard.socket"):
        require(state(u)=="active")
    def closed():
        require(all(state(u)=="inactive" for u in (UNIT+".socket",UNIT+".service","mobility-client-review.service","mobility-client-review.socket","mobility-client-grid.service","mobility-client-grid.socket")))
        for p in ("/run/"+UNIT+".sock","/etc/mobility-writer/window.json","/run/mobility-client-review.sock","/run/mobility-client-grid.sock"):
            require(not os.path.lexists(p))
    closed()
    require(not os.path.lexists(LINK))
    for u in ("mobility-private-web.service","mobility-connection-proxy.service","mobility-owner-session.socket"):
        sudo("cmp","-s",str(REPO/"deploy/runtime/staff"/(u+".d")/"95-staff.conf"),"/etc/systemd/system/"+u+".d/95-staff.conf")
    for suffix in ("service","socket"):
        name=UNIT+"."+suffix
        sudo("cmp","-s",str(REPO/"deploy/runtime/staff"/name),"/etc/systemd/system/"+name)
    sudo("cmp","-s",str(REPO/"deploy/edge/mobility-private-staff.caddy"),"/srv/kairoseth/edge/sites/mobility-demo.caddy")
    sudo("cmp","-s",str(STAGING/"client.json"),"/etc/mobility-staff/client.json")
    sudo("cmp","-s",str(ROOT/"tls.crt"),"/etc/mobility-staff/tls.crt")
    require(not sudo("find","/var/lib/mobility-staff","-type","f","-print","-quit"))
    require(run(["id","-Gn","mobility-staff"])=="mobility-staff-read")
    require("user:mobility-staff:rw-" in sudo("getfacl","-cp","/run/mobility-owner-session.sock").splitlines())
    require("mobility-staff-read" in run(["systemctl","show","mobility-private-web.service","-p","SupplementaryGroups","--value"]).split())
    # Compare the installed worker's actual token contract and the web/proxy
    # source with the reviewed release. No source or credential is printed.
    for rel in ("src/auth/staff-token-provider.ts","src/runtime/staff-enrollment-runtime.ts"):
        sudo("cmp","-s",str(REPO/rel),"/opt/mobility-staff-enrollment/app/"+rel)
    for app,rel in (("mobility-web","src/runtime/private-web-runtime.ts"),("mobility-web-proxy","src/runtime/private-proxy-runtime.ts")):
        sudo("cmp","-s",str(REPO/rel),"/opt/"+app+"/app/"+rel)
    print("MOBILITY_STAFF_ACTIVATION_HOST_OK",flush=True)
    stage="IDENTITY"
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
            conn.request(method,path,data,h);r=conn.getresponse();raw=r.read(262145);require(len(raw)<=262144)
            return r.status,r.getheader("Location",""),json.loads(raw) if raw else None
        finally:conn.close()
    admin=private_json(ROOT/"config.json")
    a=expected(call(MASTER,"POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"])),200)["access_token"]
    del admin
    def adm(path,method="GET",body=None):return call(path,method,body,a)
    realm=expected(adm(BASE),200)
    require(realm["enabled"] is True and realm["adminPermissionsEnabled"] is True and realm["bruteForceProtected"] is True)
    require(all(realm.get(k) is False for k in ("registrationAllowed","resetPasswordAllowed","duplicateEmailsAllowed")))
    ownerpath=BASE+"/users/"+cfg["ownerSubject"]
    owner=expected(adm(ownerpath),200)
    require(owner["enabled"] is True and not owner["requiredActions"])
    require({c["type"] for c in expected(adm(ownerpath+"/credentials"),200)}=={"password","otp"})
    cid=receipt["clientId"];path=BASE+"/clients/"+cid
    before=expected(adm(path),200)
    require(before["id"]==cid and before["clientId"]==CLIENT and before["serviceAccountsEnabled"] is True)
    require(all(before.get(k) is False for k in ("enabled","publicClient","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","fullScopeAllowed")))
    require(expected(adm(path+"/client-secret"),200)["value"]==cfg["clientSecret"])
    require(expected(adm(path+"/service-account-user"),200)["id"]==cfg["serviceSubject"])
    require(expected(adm(BASE+"/users/"+cfg["serviceSubject"]+"/groups"),200)==[])
    require(not expected(adm(path+"/default-client-scopes"),200))
    require([x["id"] for x in expected(adm(path+"/optional-client-scopes"),200)]==[find_scope(adm)])
    gp=BASE+"/groups/"+cfg["groupId"]
    require(expected(adm(gp),200)["path"]=="/"+GROUP)
    require(expected(adm(gp+"/members"),200)==[])
    print("MOBILITY_STAFF_ACTIVATION_PLAN_OK",flush=True)
    if mode=="plan":
        print("NO_KEYCLOAK_CONFIG_CHANGES\nNO_STAFF_ACCOUNTS\nNO_CRM_WRITES");return
    stage="CONSENT"
    # A terminal is not seekable: use separate read/write handles, as in provisioning.
    with open("/dev/tty","w") as tty:
        tty.write("After verifying Dashboard and Usuarios as owner in your browser, close other owner tabs and avoid concurrent operations. Enable staff enrollment persistently? Type ENABLE STAFF ENROLLMENT: ");tty.flush()
    with open("/dev/tty","r") as tty:
        require(tty.readline().strip()=="ENABLE STAFF ENROLLMENT")
    closed()
    stage="ACTIVATE"
    for sig in (signal.SIGINT,signal.SIGTERM):signal.signal(sig,interrupted)
    try:
        # This try covers even an ambiguous response from the enable call.
        expected(adm(path,"PUT",{"enabled":True}),204)
        after=expected(adm(path),200)
        require(after=={**before,"enabled":True})
        stage="DELEGATED_TOKEN"
        # Run the actual installed supplier and negative read-only provider probes.
        probe="""import {readFileSync} from 'node:fs';
import {request} from 'node:https';
import {createStaffTokenSupplier} from 'file:///opt/mobility-staff-enrollment/app/src/auth/staff-token-provider.ts';
const c=JSON.parse(readFileSync(0,'utf8'));
const token=await createStaffTokenSupplier(c)();
const get=path=>new Promise((ok,fail)=>{
 const req=request({hostname:'127.0.0.1',port:18446,path,method:'GET',ca:c.ca,agent:false,signal:AbortSignal.timeout(3000),headers:{authorization:'Bearer '+token,accept:'application/json'}},r=>{
 let n=0,parts=[];r.on('data',v=>{n+=v.length;if(n>65536){r.destroy();fail(Error());}else parts.push(v);});r.on('error',fail);r.on('end',()=>ok([r.statusCode,Buffer.concat(parts).toString('utf8')]));
 });req.on('error',fail);req.end();
});
const base='/admin/realms/mobility-connection';
for(const path of [base+'/users',base+'/users/'+c.ownerSubject]){
 if((await get(path))[0]!==403)throw Error();
}
const [status,body]=await get(base+'/groups/'+c.groupId+'/members');
if(status!==200||!Array.isArray(JSON.parse(body))||JSON.parse(body).length!==0)throw Error();
console.log('MOBILITY_LIVE_STAFF_TOKEN_BOUNDARY_OK');
"""
        data=json.dumps({**cfg,"ca":(ROOT/"tls.crt").read_text()})
        require(run([NODE,"--experimental-strip-types","--input-type=module","-e",probe],data,timeout=25)=="MOBILITY_LIVE_STAFF_TOKEN_BOUNDARY_OK")
        del data
        print("MOBILITY_LIVE_STAFF_TOKEN_BOUNDARY_OK",flush=True)
        stage="START"
        sudo("systemctl","start",UNIT+".socket",timeout=60)
        # Unknown synthetic session must be denied by the actual socket worker.
        result=sudo("runuser","-u","mobility-web","--","curl","-q","--noproxy","*","--silent","--show-error","--max-time","25","--unix-socket","/run/"+UNIT+".sock","-o","/dev/null","-w","%{http_code}","-H","Host: mobility-staff-enrollment","-H","Content-Type: application/json","--data",json.dumps({"action":"begin","session":"a"*43}),"http://localhost/staff-enrollment",timeout=30)
        require(result=="403" and state(UNIT+".service")=="active" and state(UNIT+".socket")=="active")
        require(expected(adm(gp+"/members"),200)==[])
        require(not sudo("find","/var/lib/mobility-staff","-type","f","-print","-quit"))
        stage="PERSIST"
        sudo("systemctl","add-wants","multi-user.target",UNIT+".socket")
        require(LINK.is_symlink() and LINK.resolve()==pathlib.Path("/etc/systemd/system/"+UNIT+".socket"))
        require(state(UNIT+".socket")=="active")
        print("MOBILITY_STAFF_ENROLLMENT_ACTIVE",flush=True)
        print("MOBILITY_STAFF_UNKNOWN_SESSION_DENIED\nNO_STAFF_ACCOUNTS\nNO_CRM_WRITES",flush=True)
    except BaseException:
        for sig in (signal.SIGINT,signal.SIGTERM):signal.signal(sig,signal.SIG_IGN)
        ok=True
        try:
            if LINK.is_symlink() and LINK.resolve()==pathlib.Path("/etc/systemd/system/"+UNIT+".socket"):
                sudo("rm","--",str(LINK))
                sudo("systemctl","daemon-reload")
        except Exception:ok=False
        try:sudo("systemctl","stop",UNIT+".socket",UNIT+".service",timeout=180)
        except Exception:ok=False
        try:
            expected(adm(path,"PUT",{"enabled":False}),204)
            require(expected(adm(path),200)["enabled"] is False)
        except Exception:ok=False
        try:closed();require(not os.path.lexists(LINK))
        except Exception:ok=False
        print("MOBILITY_STAFF_ACTIVATION_ROLLBACK_OK" if ok else "MOBILITY_STAFF_ACTIVATION_ROLLBACK_REVIEW_REQUIRED",file=sys.stderr,flush=True)
        raise

if __name__=="__main__":
    os.umask(0o077)
    try:main()
    except BaseException:
        print("MOBILITY_STAFF_ACTIVATION_FAILED_STAGE="+stage,file=sys.stderr,flush=True)
        sys.exit(1)
