# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Read-only local HTTP checks of the permanent proxy with the owner disabled."""
import http.client,json,sys,socket
HOST="mobility.kairoseth.com"
ORIGIN="https://"+HOST
REALM="/realms/mobility-connection"
ISSUER=ORIGIN+REALM
MCP_META="/.well-known/oauth-protected-resource/mcp"
AS_META="/.well-known/oauth-authorization-server"+REALM
def require(v):
    if not v:raise ValueError("CHECK_FAILED")
class UnixHTTPConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect("/run/mobility-connection-proxy.sock")

def call(path,post=False,token=False,host=HOST):
    conn=UnixHTTPConnection(HOST,timeout=10) if sys.argv[1:]==["--unix"] else http.client.HTTPConnection("127.0.0.1",18086,timeout=10)
    headers={"Host":host,"Accept":"application/json, text/event-stream"}
    body=None
    if post:
        headers["Content-Type"]="application/json"
        body=json.dumps(dict(jsonrpc="2.0",id=1,method="tools/list"))
    if token:headers["Authorization"]="Bearer invalid-fixture"
    try:
        conn.request("POST" if post else "GET",path,body,headers)
        r=conn.getresponse();b=r.read(4194305);require(len(b)<=4194304)
        return r.status,r.getheader("WWW-Authenticate",""),b
    finally:conn.close()
def main():
    s,_,b=call(AS_META);require(s==200)
    m=json.loads(b);require(m["issuer"]==ISSUER and m["scopes_supported"]==["mobility:read"] and m["grant_types_supported"]==["authorization_code","refresh_token"] and m["token_endpoint_auth_methods_supported"]==["client_secret_basic"])
    require("registration_endpoint" not in m and "introspection_endpoint" not in m)
    s,_,b=call(MCP_META);require(s==200 and json.loads(b)["resource"]==ORIGIN+"/mcp")
    s,_,b=call(REALM+"/.well-known/openid-configuration");require(s==200 and json.loads(b)["issuer"]==ISSUER)
    s,_,b=call(REALM+"/protocol/openid-connect/certs");require(s==200 and bool(json.loads(b)["keys"]))
    print("MOBILITY_PRIVATE_PROXY_DISCOVERY_OK")
    s,h,_=call("/mcp",post=True);require(s==401 and "resource_metadata=" in h)
    s,h,_=call("/mcp",post=True,token=True);require(s==401 and 'error="invalid_token"' in h)
    for p in ("/admin","/realms/master/.well-known/openid-configuration","/realms/mobility-workload/protocol/openid-connect/token",REALM+"/protocol/openid-connect/token/introspect",REALM+"/account",REALM+"/login-actions/registration"):
        require(call(p)[0]==404 and call(p,post=True)[0]==404)
    require(call(AS_META,host="127.0.0.1:18086")[0]==403)
    print("MOBILITY_PRIVATE_PROXY_NEGATIVE_CHECKS_OK")
if __name__=="__main__":
    try:
        require(sys.argv[1:] in ([],["--unix"]))
        main()
    except Exception:
        print("MOBILITY_PRIVATE_PROXY_CHECK_FAILED",file=sys.stderr)
        sys.exit(1)
