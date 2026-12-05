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
CALLBACK="https://chatgpt.com/connector/oauth/mobility-ci-fixture"
RP="mobility-chatgpt"
SCOPE="mobility:read"
def prepare():
    data=dict(password=secrets.token_hex(32),rpSecret=secrets.token_hex(32),clientSecret=secrets.token_hex(32),subject=str(uuid.uuid4()))
    (ROOT/"private.json").write_text(json.dumps(data))
    (ROOT/"private.json").chmod(0o600)
    disabled=dict(standardFlowEnabled=False,directAccessGrantsEnabled=False,implicitFlowEnabled=False,serviceAccountsEnabled=False)
    base=dict(enabled=True,protocol="openid-connect",publicClient=False,clientAuthenticatorType="client-secret",defaultClientScopes=[],optionalClientScopes=[],fullScopeAllowed=False,**disabled)
    rp=dict(base,clientId=RP,secret=data["rpSecret"],standardFlowEnabled=True,redirectUris=[CALLBACK],webOrigins=[],attributes={"pkce.code.challenge.method":"S256"},optionalClientScopes=[SCOPE],
        protocolMappers=[{"name":"subject-identity","protocol":"openid-connect","protocolMapper":"oidc-sub-mapper","config":{"access.token.claim":"true","introspection.token.claim":"true","lightweight.claim":"false"}}])
    rs=dict(base,clientId=RESOURCE,secret=data["clientSecret"],attributes={"resource_url":RESOURCE})
    realm=dict(realm="mobility-connection",enabled=True,sslRequired="all",registrationAllowed=False,accessTokenLifespan=120,
        users=[dict(id=data["subject"],username="synthetic-owner",enabled=True,firstName="Synthetic",lastName="Owner",email="owner@example.test",emailVerified=True,requiredActions=[],credentials=[dict(type="password",value=data["password"],temporary=False)])],
        clientScopes=[dict(name=SCOPE,protocol="openid-connect",attributes={"include.in.token.scope":"true"},protocolMappers=[{"name":"resource-audience","protocol":"openid-connect","protocolMapper":"oidc-audience-mapper","config":{"included.client.audience":RESOURCE,"access.token.claim":"true","id.token.claim":"false","introspection.token.claim":"true"}}])],
        clients=[rp,rs])
    (ROOT/"realm.json").write_text(json.dumps(realm))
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
    auth=discovery["authorization_endpoint"];token=discovery["token_endpoint"];intro=discovery["introspection_endpoint"]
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
        return q["code"][0],v
    def basic(secret): return {"Authorization":"Basic "+base64.b64encode((RP+":"+secret).encode()).decode()}
    def exchange(c,v,resource=RESOURCE,secret=None):
        s,_,b=send(session(),token,dict(grant_type="authorization_code",client_id=RP,code=c,code_verifier=v,redirect_uri=CALLBACK,resource=resource),basic(data["rpSecret"] if secret is None else secret))
        return s,json.loads(b)
    def mcp(result):
        payload=dict(token=result["access_token"],endpoint=intro,clientId=RESOURCE,clientSecret=data["clientSecret"],issuer=ISSUER,resource=RESOURCE,expectedSubject=data["subject"])
        subprocess.run(["node","--experimental-strip-types","scripts/connection-check.ts"],input=json.dumps(payload),text=True,check=True)
    s,result=exchange(*code())
    assert s==200 and result.get("access_token"),"PKCE exchange failed"
    mcp(result)
    print("MOBILITY_CONFIDENTIAL_PKCE_OK",flush=True)
    assert result.get("refresh_token"),"missing refresh token"
    s,_,b=send(session(),token,dict(grant_type="refresh_token",client_id=RP,refresh_token=result["refresh_token"],resource=RESOURCE),basic(data["rpSecret"]))
    refreshed=json.loads(b);assert s==200 and refreshed.get("access_token"),"refresh failed"
    mcp(refreshed);print("MOBILITY_CONFIDENTIAL_REFRESH_OK",flush=True)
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
