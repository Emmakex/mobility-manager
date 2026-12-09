# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# CI-only disposable owner enrollment using the actual Keycloak browser forms.
# Simulate HTTPS browser cookie handling over an isolated local HTTP proxy.
import base64, hashlib, hmac, http.client, http.cookies, json, os, pathlib, secrets, ssl, struct, sys, time
from html.parser import HTMLParser
from urllib.parse import urlencode, urlsplit, parse_qs, urljoin
from connection_realm_config import load_production_package, PUBLIC_ORIGIN, CLIENT, REALM, SCOPE, STABLE_CALLBACK
from web_client_config import web_client, WEB_CLIENT, WEB_CALLBACK

if os.environ.get("GITHUB_ACTIONS")!="true" or os.environ.get("RUNNER_ENVIRONMENT")!="github-hosted":
    raise SystemExit("CI_ONLY")
ROOT=pathlib.Path.home()/".mobility-identity-staging"
PACKAGE=pathlib.Path.home()/".mobility-connection-staging"
HOST="mobility.kairoseth.com"
BASE="/realms/"+REALM
OIDC=BASE+"/protocol/openid-connect"
stage="CONFIG"
def require(v):
    if not v: raise ValueError("CHECK_FAILED")
def expected(s,want):
    if s!=want:
        print("MOBILITY_ENROLLMENT_HTTP_STATUS="+str(s)+" EXPECTED="+str(want),file=sys.stderr)
        raise ValueError("HTTP_STATUS")
class Forms(HTMLParser):
    def __init__(self,body):
        super().__init__();self.forms={};self.current=None;self.assets=[]
        self.feed(body)
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="form":
            self.current=a.get("id")
            if self.current:self.forms[self.current]=(a.get("action"),{})
        if tag=="input" and self.current and a.get("type")=="hidden" and a.get("name"):
            self.forms[self.current][1][a["name"]]=a.get("value","")
        if tag in ("link","script"):
            path=a.get("href") or a.get("src")
            if path and "/resources/" in path:self.assets.append(path)
    def handle_endtag(self,tag):
        if tag=="form":self.current=None
class Browser:
    def __init__(self,port):self.port=port;self.cookies={}
    def request(self,url,fields=None,headers=None):
        u=urlsplit(urljoin(PUBLIC_ORIGIN,url))
        require(u.scheme=="https" and u.netloc==HOST and not u.fragment)
        path=u.path+("?" + u.query if u.query else "")
        h={"Host":HOST,"Accept":"text/html, application/json"}
        h.update(headers or {})
        if self.cookies:h["Cookie"]="; ".join(k+"="+v for k,v in self.cookies.items())
        data=None
        if fields is not None:
            data=urlencode(fields).encode()
            h["Content-Type"]="application/x-www-form-urlencoded"
        c=http.client.HTTPConnection("127.0.0.1",self.port,timeout=20)
        try:
            c.request("GET" if data is None else "POST",path,data,h)
            r=c.getresponse();b=r.read(4194305);require(len(b)<=4194304)
            for k,v in r.getheaders():
                if k.lower()=="set-cookie":
                    cookie=http.cookies.SimpleCookie();cookie.load(v)
                    for name,m in cookie.items():
                        require(m["domain"] in ("",HOST,"."+HOST))
                        if m["max-age"]=="0" or not m.value:self.cookies.pop(name,None)
                        else:self.cookies[name]=m.value
            return r.status,r.getheader("Location",""),b.decode("utf8",errors="replace")
        finally:c.close()
    def follow(self,result):
        for _ in range(8):
            s,loc,_=result
            if s not in (301,302,303,307,308) or loc.startswith(STABLE_CALLBACK+"?"):return result
            require(urlsplit(urljoin(PUBLIC_ORIGIN,loc)).netloc==HOST)
            if urlsplit(loc).path=="/app/callback":
                q=parse_qs(urlsplit(loc).query,keep_blank_values=True)
                allowed={"code","state","iss","session_state"}
                print("MOBILITY_WEB_CALLBACK_CHECKS "+json.dumps(dict(code=len(q.get("code",[]))==1,state=len(q.get("state",[]))==1,issuer=q.get("iss")==[PUBLIC_ORIGIN+BASE],sessionState="session_state" in q,unknownFields=bool(set(q)-allowed),error="error" in q,loginCookie="__Host-mobility-login" in self.cookies)),flush=True)
            result=self.request(loc)
        raise ValueError("REDIRECT_LIMIT")
    def submit(self,result,form,values):
        s,_,body=self.follow(result);expected(s,200)
        forms=Forms(body);require(form in forms.forms)
        url,hidden=forms.forms[form];require(url)
        return self.follow(self.request(url,{**hidden,**values}))
def admin_request(path,method="GET",fields=None,token=None):
    ctx=ssl.create_default_context(cafile=str(ROOT/"tls.crt"))
    c=http.client.HTTPSConnection("127.0.0.1",18446,context=ctx,timeout=10)
    headers={"Accept":"application/json"}
    if token:headers["Authorization"]="Bearer "+token
    data=None
    if fields is not None:
        if path.startswith("/realms/master/"):
            data=urlencode(fields).encode();headers["Content-Type"]="application/x-www-form-urlencoded"
        else:data=json.dumps(fields).encode();headers["Content-Type"]="application/json"
    try:
        c.request(method,path,data,headers);r=c.getresponse();b=r.read(262145);require(len(b)<=262144)
        return r.status,json.loads(b) if b else None
    finally:c.close()
def totp(secret,counter):
    digest=hmac.new(secret.encode("utf8"),struct.pack(">Q",counter),hashlib.sha1).digest()
    offset=digest[-1]&15
    return str((struct.unpack(">I",digest[offset:offset+4])[0]&0x7fffffff)%1000000).zfill(6)
def current_otp(secret):
    # Avoid boundary races in this disposable lab.
    if time.time()%30>25:time.sleep(30-time.time()%30+1)
    counter=int(time.time())//30
    return counter,totp(secret,counter)
def run(port):
    global stage
    require(1024<=port<=65535)
    c=load_production_package(PACKAGE);require(c["callback"]==STABLE_CALLBACK)
    admin=json.loads((ROOT/"config.json").read_text())
    s,a=admin_request("/realms/master/protocol/openid-connect/token","POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"]))
    expected(s,200);token=a["access_token"];del admin,a
    user_path="/admin/realms/"+REALM+"/users/"+c["subject"]
    stage="DISPOSABLE_OWNER_ENABLE"
    s,u=admin_request(user_path,token=token);expected(s,200)
    require(u["username"]=="mobility-owner" and u["id"]==c["subject"] and u["enabled"] is False and set(u["requiredActions"])=={"UPDATE_PASSWORD","CONFIGURE_TOTP"})
    s,policy=admin_request("/admin/realms/"+REALM,token=token);expected(s,200)
    require(policy["otpPolicyType"]=="totp" and policy["otpPolicyAlgorithm"]=="HmacSHA1" and policy["otpPolicyDigits"]==6 and policy["otpPolicyPeriod"]==30)
    # A disposable profile email avoids profile-completion requirements unrelated to the MFA test.
    s,_=admin_request(user_path,"PUT",dict(enabled=True,email="owner@example.test",emailVerified=False),token);expected(s,204)
    try:
        password=secrets.token_urlsafe(48)
        def start(browser, requested_scope=SCOPE):
            verifier=secrets.token_urlsafe(48);state=secrets.token_hex(24)
            params=dict(client_id=CLIENT,response_type="code",redirect_uri=STABLE_CALLBACK,scope=requested_scope,state=state,resource=c["resource"],code_challenge_method="S256",code_challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("="))
            return browser.follow(browser.request(OIDC+"/auth?"+urlencode(params))),verifier,state
        def exchange(result,verifier,state):
            s,loc,_=result;require(s in (301,302,303,307,308) and loc.startswith(STABLE_CALLBACK+"?"))
            q=parse_qs(urlsplit(loc).query);require(q.get("state")==[state] and q.get("iss")==[c["issuer"]] and len(q.get("code",[]))==1)
            basic="Basic "+base64.b64encode((CLIENT+":"+c["rpSecret"]).encode()).decode()
            s,_,b=Browser(port).request(OIDC+"/token",dict(grant_type="authorization_code",code=q["code"][0],code_verifier=verifier,redirect_uri=STABLE_CALLBACK,resource=c["resource"]),{"Authorization":basic})
            expected(s,200);result=json.loads(b);require(result.get("access_token") and result.get("refresh_token"))
            return result
        stage="LOGIN"
        browser=Browser(port);result,v,state=start(browser, "openid offline_access mobility:read");expected(result[0],200)
        # Exercise an actual Keycloak static asset through the allowlist.
        assets=Forms(result[2]).assets
        require(assets)
        stage="BROWSER_ASSET"
        expected(browser.request(assets[0])[0],200)
        stage="TEMPORARY_PASSWORD"
        result=browser.submit(result,"kc-form-login",dict(username=c["username"],password=c["password"],credentialId=""))
        # Keycloak chooses required actions by provider priority, not the user array.
        # Default 26.8.2 priorities: CONFIGURE_TOTP 54, UPDATE_PASSWORD 57.
        # Accept either order, exactly once each; never skip or relax either action.
        stage="REQUIRED_ACTIONS"
        completed=set()
        secret=None
        counter=None
        for _ in range(2):
            expected(result[0],200)
            forms=Forms(result[2])
            supported=set(forms.forms)&{"kc-passwd-update-form","kc-totp-settings-form"}
            if len(supported)!=1:
                print("MOBILITY_ENROLLMENT_REQUIRED_FORM_UNEXPECTED",file=sys.stderr)
                raise ValueError("REQUIRED_FORM")
            form=supported.pop()
            require(form not in completed)
            if form=="kc-passwd-update-form":
                stage="PASSWORD_UPDATE"
                result=browser.submit(result,form,{"password-new":password,"password-confirm":password})
                print("MOBILITY_DISPOSABLE_PASSWORD_FORM_SUBMITTED",flush=True)
            else:
                stage="TOTP_ENROLLMENT"
                secret=forms.forms[form][1].get("totpSecret")
                require(isinstance(secret,str) and 16<=len(secret)<=128)
                counter,otp=current_otp(secret)
                result=browser.submit(result,form,dict(totp=otp,totpSecret=secret,userLabel="disposable-ci"))
                print("MOBILITY_DISPOSABLE_TOTP_FORM_SUBMITTED",flush=True)
            completed.add(form)
        require(completed=={"kc-passwd-update-form","kc-totp-settings-form"} and secret is not None and counter is not None)
        stage="FIRST_CODE_EXCHANGE"
        tokens=exchange(result,v,state)
        require(tokens.get("scope")==SCOPE and not tokens.get("id_token"))
        refresh_claims=json.loads(base64.urlsafe_b64decode(tokens["refresh_token"].split(".")[1]+"==="))
        require(refresh_claims.get("typ")=="Refresh")
        print("MOBILITY_CHATGPT_SCOPE_NARROWED_OK",flush=True)
        stage="CREDENTIAL_METADATA"
        s,u=admin_request(user_path,token=token);expected(s,200);require(not u["requiredActions"])
        s,credentials=admin_request(user_path+"/credentials",token=token);expected(s,200)
        require(any(x.get("type")=="otp" for x in credentials))
        print("MOBILITY_DISPOSABLE_PASSWORD_CHANGE_OK",flush=True)
        print("MOBILITY_DISPOSABLE_TOTP_ENROLLMENT_OK",flush=True)
        stage="FRESH_LOGIN_REQUIRES_TOTP"
        browser=Browser(port);result,v,state=start(browser)
        result=browser.submit(result,"kc-form-login",dict(username=c["username"],password=password,credentialId=""))
        expected(result[0],200);require("kc-otp-login-form" in Forms(result[2]).forms)
        # Wait only for next OTP period; a fresh code avoids replay.
        if int(time.time())//30<=counter:time.sleep(30-time.time()%30+1)
        _,otp=current_otp(secret)
        result=browser.submit(result,"kc-otp-login-form",dict(otp=otp))
        tokens=exchange(result,v,state)
        print("MOBILITY_DISPOSABLE_FRESH_LOGIN_TOTP_OK",flush=True)
        stage="AUTHENTICATED_MCP"
        def rpc(method,params,id_):
            payload=dict(jsonrpc="2.0",method=method,params=params,id=id_)
            con=http.client.HTTPConnection("127.0.0.1",port,timeout=15)
            try:
                con.request("POST","/mcp",json.dumps(payload).encode(),{"Host":HOST,"Accept":"application/json, text/event-stream","Content-Type":"application/json","Authorization":"Bearer "+tokens["access_token"]})
                r=con.getresponse();b=r.read(65537);require(len(b)<=65536)
                return r.status,json.loads(b)
            finally:con.close()
        s,result=rpc("initialize",dict(protocolVersion="2025-03-26",capabilities={},clientInfo=dict(name="mobility-enrollment-ci",version="0.1.0")),1);expected(s,200);require("result" in result)
        s,result=rpc("tools/list",{},2);expected(s,200)
        require([t["name"] for t in result["result"]["tools"]]==["mobility_get_status"])
        s,result=rpc("tools/call",dict(name="mobility_get_status",arguments={}),3);expected(s,200)
        require(result["result"]["structuredContent"]==dict(service="kairoseth-mobility-manager",mode="connection-check",crmEnabled=False,writesEnabled=False))
        print("MOBILITY_ENROLLED_OWNER_STATUS_ONLY_OK",flush=True)
        stage="WEB_CLIENT_PROVISION"
        web_secret=sys.stdin.read(65)
        representation=web_client(web_secret)
        clients="/admin/realms/"+REALM+"/clients"
        # Obtain a fresh admin token after the previous MFA flow.
        admin=json.loads((ROOT/"config.json").read_text())
        s,a=admin_request("/realms/master/protocol/openid-connect/token","POST",dict(grant_type="password",client_id="admin-cli",username=admin["adminUser"],password=admin["adminPassword"]))
        expected(s,200);token=a["access_token"];del admin,a
        lookup=clients+"?"+urlencode({"clientId":WEB_CLIENT})
        s,existing=admin_request(lookup,token=token);expected(s,200);require(existing==[])
        s,_=admin_request(clients,"POST",representation,token);expected(s,201)
        s,arr=admin_request(lookup,token=token);expected(s,200);require(len(arr)==1 and arr[0]["clientId"]==WEB_CLIENT)
        web_path=clients+"/"+arr[0]["id"]
        try:
            s,actual=admin_request(web_path,token=token);expected(s,200)
            for k in ("clientId","enabled","publicClient","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","serviceAccountsEnabled","fullScopeAllowed","redirectUris","defaultClientScopes","optionalClientScopes"):
                require(actual[k]==representation[k])
            stage="WEB_ANONYMOUS"
            web_browser=Browser(port)
            expected(web_browser.request("/app/clients")[0],401)
            expected(web_browser.request("/app")[0],200)
            stage="WEB_FRESH_LOGIN"
            result=web_browser.follow(web_browser.request("/app/login"))
            expected(result[0],200);require("kc-form-login" in Forms(result[2]).forms)
            result=web_browser.submit(result,"kc-form-login",dict(username=c["username"],password=password,credentialId=""))
            expected(result[0],200);require("kc-otp-login-form" in Forms(result[2]).forms)
            # Prior MCP login consumed an OTP; wait for a fresh code in disposable CI only.
            time.sleep(30-time.time()%30+1)
            _,otp=current_otp(secret)
            stage="WEB_CODE_EXCHANGE"
            result=web_browser.submit(result,"kc-otp-login-form",dict(otp=otp))
            expected(result[0],200);require("Indicadores de actividad" in result[2] and "Propietario" in result[2] and "Google Sheets" in result[2])
            stage="WEB_PRIVATE_RECORDS"
            s,_,body=web_browser.request("/app/clients")
            expected(s,200);require("Google Sheets" in body and "No hay registros." in body)
            s,_,body=web_browser.request("/app/users");expected(s,200)
            require("Directorio de usuarios" in body and "Tu cuenta" in body and "Política de acceso" in body)
            stage="WEB_LOGOUT"
            cookie_header="; ".join(k+"="+v for k,v in web_browser.cookies.items())
            con=http.client.HTTPConnection("127.0.0.1",port,timeout=20)
            try:
                con.request("POST","/app/logout",b"",{"Host":HOST,"Origin":PUBLIC_ORIGIN,"Cookie":cookie_header})
                response=con.getresponse();expected(response.status,303);response.read()
            finally:con.close()
            expected(web_browser.request("/app/clients")[0],401)
            print("MOBILITY_REAL_WEB_MFA_LOGIN_AND_PRIVATE_VIEW_OK",flush=True)
        finally:
            # Remove only the client created for this disposable test.
            s,_=admin_request(web_path,"DELETE",token=token);expected(s,204)
            print("MOBILITY_DISPOSABLE_WEB_CLIENT_REMOVED",flush=True)
    finally:
        # Never leave the disposable fixture enabled, including when a check fails.
        s,_=admin_request(user_path,"PUT",dict(enabled=False),token);expected(s,204)
        s,_=admin_request(user_path+"/logout","POST",token=token);expected(s,204)
        print("MOBILITY_DISPOSABLE_OWNER_DISABLED",flush=True)
    print("MOBILITY_DISPOSABLE_ENROLLMENT_LAB_OK",flush=True)
if __name__=="__main__":
    try:run(int(sys.argv[1]))
    except Exception:
        print("MOBILITY_ENROLLMENT_LAB_FAILED_STAGE="+stage,file=sys.stderr)
        sys.exit(1)
