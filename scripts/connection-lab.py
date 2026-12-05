# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# CI-only confidential OAuth code + PKCE, no real identity or external callback.
import base64, hashlib, http.cookiejar, json, os, pathlib, secrets, ssl, subprocess, sys
import urllib.error, urllib.parse, urllib.request, uuid
from html.parser import HTMLParser
if os.environ.get("GITHUB_ACTIONS")!="true" or os.environ.get("RUNNER_ENVIRONMENT")!="github-hosted":
    raise SystemExit("CI_ONLY")
ROOT=pathlib.Path(os.environ["MOBILITY_CONNECTION_LAB_DIR"])
ISSUER="https://localhost:18443/realms/mobility-connection"
RESOURCE="https://mobility.example.test/mcp"
CALLBACK="https://chatgpt.com/connector_platform_oauth_redirect" if os.environ.get("MOBILITY_CONNECTION_PERSISTENT_LAB")=="1" else "https://chatgpt.com/connector/oauth/mobility-ci-fixture"
RP="mobility-chatgpt"
SCOPE="mobility:read"
from connection_realm_config import write_package
def prepare():
    write_package(ROOT,CALLBACK,fixture=True)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
class LoginForm(HTMLParser):
    def __init__(self): super().__init__();self.action=None
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="form" and a.get("id")=="kc-form-login": self.action=a.get("action")
def verify():
    data=json.loads((ROOT/"private.json").read_text())
    context=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    def session(): return urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=context),urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),NoRedirect())
    def send(op,url,fields=None,headers=None):
        assert url.startswith(ISSUER+"/"),"unexpected issuer URL"
        req=urllib.request.Request(url,data=urllib.parse.urlencode(fields).encode() if fields is not None else None,headers=headers or {})
        try:
            with op.open(req,timeout=15) as r: return r.status,r.headers,r.read(262144).decode()
        except urllib.error.HTTPError as r:
            with r: return r.code,r.headers,r.read(262144).decode()
    status,_,body=send(session(),ISSUER+"/.well-known/openid-configuration")
    assert status==200,"discovery unavailable"
    discovery=json.loads(body)
    assert discovery["issuer"]==ISSUER and "S256" in discovery["code_challenge_methods_supported"],"discovery mismatch"
    assert discovery.get("authorization_response_iss_parameter_supported") is True,"RFC9207 metadata missing"
    auth=discovery["authorization_endpoint"];token=discovery["token_endpoint"];intro=discovery["introspection_endpoint"]
    assert discovery["jwks_uri"]==ISSUER+"/protocol/openid-connect/certs","JWKS endpoint mismatch"
    s,_,body=send(session(),discovery["jwks_uri"]);assert s==200,"JWKS unavailable"
    keys=json.loads(body)["keys"]
    assert keys and all(not any(x in k for x in ("d","p","q","dp","dq","qi","k")) for k in keys),"invalid public keys"
    signing_keys=sorted([k for k in keys if k.get("use")=="sig"],key=lambda k:k["kid"])
    assert signing_keys,"missing signing key"
    identity=json.dumps({"issuer":ISSUER,"subject":data["subject"],"keys":signing_keys},sort_keys=True)
    identity_file=ROOT/"public-identity.json"
    if identity_file.exists():
        assert identity_file.read_text()==identity,"connection signing identity changed"
        print("MOBILITY_CONNECTION_SIGNING_IDENTITY_STABLE",flush=True)
    else:
        identity_file.write_text(identity)
        print("MOBILITY_CONNECTION_SIGNING_IDENTITY_RECORDED",flush=True)
    if os.environ.get("MOBILITY_CONNECTION_PERSISTENT_LAB")=="1":
        s,_,_=send(session(),intro,{"token":"fixture"})
        assert s==404,"private introspection exposed"
        print("MOBILITY_PUBLIC_INTROSPECTION_BLOCKED",flush=True)
    def params():
        verifier=secrets.token_urlsafe(48)
        challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        return dict(client_id=RP,response_type="code",redirect_uri=CALLBACK,scope=SCOPE,state=secrets.token_hex(24),response_mode="query",code_challenge=challenge,code_challenge_method="S256",resource=RESOURCE),verifier
    def code():
        p,v=params();op=session()
        s,h,b=send(op,auth+"?"+urllib.parse.urlencode(p))
        for _ in range(5):
            if s not in (301,302,303,307,308): break
            s,h,b=send(op,urllib.parse.urljoin(auth,h["Location"]))
        assert s==200,"login unavailable"
        form=LoginForm();form.feed(b);assert form.action,"login form missing"
        s,h,b=send(op,urllib.parse.urljoin(auth,form.action),dict(username="synthetic-owner",password=data["password"],credentialId=""))
        for _ in range(5):
            assert s in (301,302,303,307,308),"callback missing"
            location=urllib.parse.urljoin(auth,h["Location"])
            if location.startswith(CALLBACK+"?"): break
            s,h,b=send(op,location)
        assert location.startswith(CALLBACK+"?"),"wrong callback"
        q=urllib.parse.parse_qs(urllib.parse.urlsplit(location).query)
        assert q.get("state")==[p["state"]] and len(q.get("code",[]))==1,"code or state invalid"
        assert q.get("iss")==[ISSUER],"RFC9207 success issuer mismatch"
        return q["code"][0],v
    def basic(secret): return {"Authorization":"Basic "+base64.b64encode((RP+":"+secret).encode()).decode()}
    def exchange(c,v,resource=RESOURCE,secret=None):
        s,_,b=send(session(),token,dict(grant_type="authorization_code",client_id=RP,code=c,code_verifier=v,redirect_uri=CALLBACK,resource=resource),basic(data["rpSecret"] if secret is None else secret))
        return s,json.loads(b)
    def mcp(result):
        payload=dict(token=result["access_token"],endpoint=intro,clientId=RESOURCE,clientSecret=data["clientSecret"],issuer=ISSUER,resource=RESOURCE,expectedSubject=data["subject"])
        subprocess.run(["node","--experimental-strip-types","scripts/connection-check.ts"],input=json.dumps(payload),text=True,check=True)
    p,_=params()
    p["prompt"]="none"
    s,h,_=send(session(),auth+"?"+urllib.parse.urlencode(p))
    assert s in (301,302,303,307,308),"RFC9207 error redirect missing"
    loc=h["Location"]
    assert loc.startswith(CALLBACK+"?"),"RFC9207 error callback mismatch"
    q=urllib.parse.parse_qs(urllib.parse.urlsplit(loc).query)
    assert q.get("iss")==[ISSUER] and q.get("state")==[p["state"]] and q.get("error")==["login_required"] and "code" not in q,"RFC9207 error issuer or state mismatch"
    print("MOBILITY_RFC9207_ERROR_ISSUER_OK",flush=True)
    s,result=exchange(*code())
    print("MOBILITY_RFC9207_SUCCESS_ISSUER_OK",flush=True)
    if os.environ.get("MOBILITY_CONNECTION_PERSISTENT_LAB")=="1":
        print("MOBILITY_STABLE_CALLBACK_LAB_OK",flush=True)
    assert s==200 and result.get("access_token"),"PKCE exchange failed"
    mcp(result)
    print("MOBILITY_CONFIDENTIAL_PKCE_OK",flush=True)
    assert result.get("refresh_token"),"missing refresh token"
    s,_,b=send(session(),token,dict(grant_type="refresh_token",client_id=RP,refresh_token=result["refresh_token"],resource=RESOURCE),basic(data["rpSecret"]))
    refreshed=json.loads(b);assert s==200 and refreshed.get("access_token"),"refresh failed"
    mcp(refreshed);print("MOBILITY_CONFIDENTIAL_REFRESH_OK",flush=True)
    assert refreshed.get("refresh_token"),"refreshed token missing"
    s,_,_=send(session(),discovery["revocation_endpoint"],dict(token=refreshed["refresh_token"],token_type_hint="refresh_token"),basic(data["rpSecret"]))
    assert s==200,"revocation failed"
    s,_,b=send(session(),token,dict(grant_type="refresh_token",client_id=RP,refresh_token=refreshed["refresh_token"],resource=RESOURCE),basic(data["rpSecret"]))
    assert s==400 and json.loads(b).get("error")=="invalid_grant","revoked refresh accepted"
    print("MOBILITY_REVOKED_REFRESH_REJECTED",flush=True)
    c,v=code();s,b=exchange(c,secrets.token_urlsafe(48));assert s==400 and b.get("error")=="invalid_grant","wrong PKCE accepted"
    print("MOBILITY_WRONG_PKCE_REJECTED",flush=True)
    c,v=code();s,b=exchange(c,v,secret=secrets.token_hex(32));assert s in (400,401) and b.get("error") in ("invalid_client","unauthorized_client"),"wrong secret accepted"
    print("MOBILITY_WRONG_CLIENT_SECRET_REJECTED",flush=True)
    c,v=code();s,b=exchange(c,v,resource="https://other.example.test/mcp");assert s==400 and b.get("error")=="invalid_target","wrong exchange resource accepted"
    print("MOBILITY_WRONG_EXCHANGE_RESOURCE_REJECTED",flush=True)
    p,_=params()
    for pairs in [list({k:v for k,v in p.items() if k!="resource"}.items()),list(dict(p,resource="https://other.example.test/mcp").items()),list(p.items())+[("resource",RESOURCE)],list(dict(p,redirect_uri=CALLBACK+"-other").items()),list(dict(p,scope="mobility:read mobility:write").items()),list(dict(p,code_challenge_method="plain").items())]:
        s,_,b=send(session(),auth+"?"+urllib.parse.urlencode(pairs));assert s==400 and json.loads(b).get("error") in ("invalid_target","invalid_request"),"ambiguous authorization accepted"
    print("MOBILITY_AUTHORIZATION_NEGATIVE_CASES_OK",flush=True)
if __name__=="__main__":
    try: {"prepare":prepare,"verify":verify}[sys.argv[1]]()
    except Exception as e:
        print("MOBILITY_CONNECTION_LAB_FAILED",type(e).__name__,str(e) if isinstance(e,AssertionError) else "",file=sys.stderr);sys.exit(1)
