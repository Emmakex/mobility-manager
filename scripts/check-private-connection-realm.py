# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Local-only production-shaped verification; never contact public domains."""
import base64, json, os, pathlib, secrets, ssl, sys, urllib.error, urllib.parse, urllib.request, hashlib
from connection_realm_config import load_production_package, PUBLIC_ORIGIN, CLIENT, REALM, SCOPE
ROOT=pathlib.Path.home()/".mobility-identity-staging"
PACKAGE=pathlib.Path.home()/".mobility-connection-staging"
ISSUER=PUBLIC_ORIGIN+"/realms/"+REALM
BASE="/realms/"+REALM
OIDC=BASE+"/protocol/openid-connect"
stage="PACKAGE"
def require(v):
    if not v: raise ValueError("CHECK_FAILED")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
def check(mode,root=ROOT,package=PACKAGE,port=18446,enrollment=None):
    global stage
    c=load_production_package(package)
    if mode=="package":
        print("MOBILITY_DISABLED_OWNER_PACKAGE_VALIDATED")
        return
    context=ssl.create_default_context(cafile=str(root/"tls.crt"))
    op=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=context),NoRedirect())
    def send(path,fields=None,authorization=None):
        require(path.startswith(("/realms/","/admin/realms/")))
        headers={"Accept":"application/json"}
        if authorization:headers["Authorization"]=authorization
        req=urllib.request.Request("https://127.0.0.1:"+str(port)+path,data=urllib.parse.urlencode(fields).encode() if fields is not None else None,headers=headers)
        try:
            with op.open(req,timeout=10) as r: status,h,body=r.status,r.headers,r.read(262145)
        except urllib.error.HTTPError as r:
            with r:status,h,body=r.code,r.headers,r.read(262145)
        require(len(body)<=262144)
        return status,h,body
    def obj(path,fields=None,authorization=None):
        s,_,body=send(path,fields,authorization)
        require(s==200)
        return json.loads(body)
    def basic(client,secret):
        return "Basic "+base64.b64encode(":".join(urllib.parse.quote_plus(v,safe="") for v in (client,secret)).encode()).decode()
    stage="METADATA"
    m=obj(BASE+"/.well-known/openid-configuration")
    require(m["issuer"]==ISSUER and m["authorization_response_iss_parameter_supported"] is True and "S256" in m["code_challenge_methods_supported"])
    for k,suffix in (("authorization_endpoint","auth"),("token_endpoint","token"),("introspection_endpoint","token/introspect"),("revocation_endpoint","revoke"),("jwks_uri","certs")):
        require(m[k]==ISSUER+"/protocol/openid-connect/"+suffix)
    require("client_secret_basic" in m["token_endpoint_auth_methods_supported"])
    print("MOBILITY_PRODUCTION_ISSUER_METADATA_OK",flush=True)
    active_owner=mode in ("live-active","restore-active")
    stage="ADMIN_READ"
    admin=json.loads((root/"config.json").read_text())
    token=obj("/realms/master/protocol/openid-connect/token",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"]))["access_token"]
    auth="Bearer "+token
    realm=obj("/admin/realms/"+REALM,authorization=auth)
    require(realm["realm"]==REALM and realm["enabled"] is True and realm["registrationAllowed"] is False and realm["bruteForceProtected"] is True)
    user=obj("/admin/realms/"+REALM+"/users/"+c["subject"],authorization=auth)
    require(user["id"]==c["subject"] and user["username"]==c["username"] and user["enabled"] is active_owner)
    if enrollment is None:
        require(user["emailVerified"] is False and set(user["requiredActions"])=={"UPDATE_PASSWORD","CONFIGURE_TOTP"})
        print("MOBILITY_IMPORTED_OWNER_DISABLED",flush=True)
    else:
        require(not user["requiredActions"])
        user_path="/admin/realms/"+REALM+"/users/"+c["subject"]
        credentials=obj(user_path+"/credentials",authorization=auth)
        require(isinstance(credentials,list) and len(credentials)==2 and {x["type"] for x in credentials}=={"password","otp"})
        # Active sessions may legitimately exist. Restore runs only in an isolated network.
        if not active_owner:require(obj(user_path+"/sessions",authorization=auth)==[])
        # Archive only stable credential metadata, never password hashes or OTP seeds.
        manifest=dict(subject=c["subject"],credentials=sorted(
            [{"id":x["id"],"type":x["type"],"createdDate":x.get("createdDate")} for x in credentials],
            key=lambda x:x["type"]))
        require(all(isinstance(x["id"],str) and 1<=len(x["id"])<=128 for x in manifest["credentials"]))
        if enrollment.exists() or enrollment.is_symlink():
            require(not enrollment.is_symlink() and enrollment.is_file() and enrollment.stat().st_uid==os.getuid() and enrollment.stat().st_mode&0o777==0o600 and enrollment.stat().st_size<=65536)
            require(json.loads(enrollment.read_text())==manifest)
        else:
            require(mode in ("live-enrolled","live-active"))
            fd=os.open(enrollment,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
            with os.fdopen(fd,"w") as f:json.dump(manifest,f)
        print("MOBILITY_ENROLLED_OWNER_ACTIVE_CREDENTIAL_METADATA_OK" if active_owner else "MOBILITY_ENROLLED_OWNER_DISABLED_CREDENTIAL_METADATA_OK",flush=True)
    stage="CLIENT_READ"
    for client_id,secret in ((CLIENT,c["rpSecret"]),(c["resource"],c["clientSecret"])):
        arr=obj("/admin/realms/"+REALM+"/clients?"+urllib.parse.urlencode({"clientId":client_id}),authorization=auth)
        require(len(arr)==1 and arr[0]["clientId"]==client_id)
        client=arr[0]
        require(client["publicClient"] is False and client["directAccessGrantsEnabled"] is False and client["serviceAccountsEnabled"] is False and client["implicitFlowEnabled"] is False and client["fullScopeAllowed"] is False)
        require(obj("/admin/realms/"+REALM+"/clients/"+client["id"]+"/client-secret",authorization=auth)["value"]==secret)
        if client_id==CLIENT:
            require(client["standardFlowEnabled"] is True and client["redirectUris"]==[c["callback"]] and client["attributes"]["pkce.code.challenge.method"]=="S256")
            require(client["defaultClientScopes"]==[] and client["optionalClientScopes"]==[SCOPE])
        else:
            require(client["standardFlowEnabled"] is False and client["attributes"]["resource_url"]==c["resource"])
    del auth,token,admin
    print("MOBILITY_IMPORTED_CONFIDENTIAL_CLIENTS_OK",flush=True)
    stage="NEGATIVE_TOKEN"
    require(obj(OIDC+"/token/introspect",dict(token="invalid-fixture",token_type_hint="access_token"),basic(c["resource"],c["clientSecret"]))["active"] is False)
    # Never submit a deliberately wrong password for an active real owner.
    s,_,b=send(OIDC+"/token",dict(grant_type="password",client_id=CLIENT,username=("mobility-backup-denial-"+secrets.token_hex(16) if active_owner else c["username"]),password=c["password"] if enrollment is None else secrets.token_urlsafe(48)),basic(CLIENT,c["rpSecret"]))
    require(s in (400,401) and not json.loads(b).get("access_token"))
    print("MOBILITY_PRIVATE_INTROSPECTION_DENIES_INVALID_TOKEN",flush=True)
    stage="ISSUER_ERROR"
    verifier=secrets.token_urlsafe(48)
    state=secrets.token_hex(24)
    p=dict(client_id=CLIENT,response_type="code",redirect_uri=c["callback"],scope=SCOPE,state=state,prompt="none",response_mode="query",resource=c["resource"],code_challenge_method="S256",code_challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("="))
    s,h,_=send(OIDC+"/auth?"+urllib.parse.urlencode(p))
    require(s in (301,302,303,307,308))
    loc=h["Location"]
    require(loc.startswith(c["callback"]+"?"))
    q=urllib.parse.parse_qs(urllib.parse.urlsplit(loc).query)
    require(q.get("state")==[state] and q.get("iss")==[ISSUER] and q.get("error")==["login_required"] and "code" not in q)
    print("MOBILITY_PRODUCTION_RFC9207_ERROR_OK",flush=True)
    stage="SIGNING_IDENTITY"
    keys=obj(OIDC+"/certs")["keys"]
    require(keys and all(not any(x in k for x in ("d","p","q","dp","dq","qi","k")) for k in keys))
    sign=[{x:k[x] for x in ("kty","use","alg","kid","n","e")} for k in keys if k.get("use")=="sig" and k.get("kty")=="RSA" and k.get("alg")=="RS256"]
    require(1<=len(sign)<=8 and len({k["kid"] for k in sign})==len(sign))
    result=dict(issuer=ISSUER,subject=c["subject"],jwks=dict(keys=sorted(sign,key=lambda k:k["kid"])))
    p=package/"public-identity.json"
    if p.exists() or p.is_symlink():
        require(not p.is_symlink() and p.is_file() and p.stat().st_uid==os.getuid() and p.stat().st_mode&0o777==0o600 and p.stat().st_size<=65536)
        require(json.loads(p.read_text())==result)
        print("MOBILITY_PRODUCTION_CONNECTION_IDENTITY_STABLE",flush=True)
    else:
        require(mode=="live")
        fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,"w") as f:json.dump(result,f)
        print("MOBILITY_PRODUCTION_CONNECTION_IDENTITY_RECORDED",flush=True)
    print("MOBILITY_PRIVATE_CONNECTION_REALM_CHECK_OK",flush=True)
if __name__=="__main__":
    try:
        if len(sys.argv)==3 and sys.argv[1] in ("restore","restore-enrolled","restore-active"):
            root=pathlib.Path(sys.argv[2]).resolve(strict=True)
            require(root.name=="restore" and root.parent.parent==pathlib.Path.home() and root.parent.name.startswith((".mobility-backup-work.",".mobility-restore-work.")))
            require(root.is_dir() and root.stat().st_uid==os.getuid() and root.stat().st_mode&0o777==0o700)
            mode=sys.argv[1]
            check(mode,root,root/"connection",8443,root/"connection-owner-enrollment.json" if mode in ("restore-enrolled","restore-active") else None)
            print("MOBILITY_RESTORED_CONNECTION_REALM_OK",flush=True)
        elif len(sys.argv)==3 and sys.argv[1] in ("live-enrolled","live-active"):
            directory=pathlib.Path(sys.argv[2]).resolve(strict=True)
            require(directory.name=="data" and directory.parent.parent==pathlib.Path.home() and directory.parent.name.startswith(".mobility-backup-work."))
            require(directory.is_dir() and directory.stat().st_uid==os.getuid() and directory.stat().st_mode&0o777==0o700)
            check(sys.argv[1],enrollment=directory/"connection-owner-enrollment.json")
        else:
            require(len(sys.argv)==2 and sys.argv[1] in ("package","live"))
            check(sys.argv[1])
    except Exception:
        print("MOBILITY_PRIVATE_CONNECTION_CHECK_FAILED_STAGE="+stage,file=sys.stderr)
        sys.exit(1)
