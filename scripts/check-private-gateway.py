# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Fixed local listener checks. No real token, no credential output, no redirect."""
import http.client,json,sys
HOST="mobility.kairoseth.com"
BASE="https://"+HOST
PATH="/.well-known/oauth-protected-resource/mcp"
def call(path,host=HOST,origin=None,token=None,post=False):
    c=http.client.HTTPConnection("127.0.0.1",18083,timeout=8)
    try:
        headers={"Host":host,"Accept":"application/json, text/event-stream"}
        if origin is not None: headers["Origin"]=origin
        if token is not None: headers["Authorization"]="Bearer "+token
        body=None
        if post:
            headers["Content-Type"]="application/json"
            body=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/list"})
        c.request("POST" if post else "GET",path,body,headers)
        r=c.getresponse()
        data=r.read(65537)
        if len(data)>65536:raise ValueError("RESPONSE_LIMIT")
        return r.status,r.getheader("WWW-Authenticate",""),data
    finally:c.close()
def require(value):
    if not value:raise ValueError("CHECK_FAILED")
def main():
    s,_,b=call(PATH)
    require(s==200 and json.loads(b)==dict(resource=BASE+"/mcp",authorization_servers=[BASE+"/realms/mobility-connection"],scopes_supported=["mobility:read"],bearer_methods_supported=["header"]))
    print("MOBILITY_GATEWAY_METADATA_OK")
    s,h,_=call("/mcp",post=True)
    require(s==401 and 'resource_metadata="'+BASE+PATH+'"' in h)
    s,h,_=call("/mcp",token="invalid-fixture",post=True)
    require(s==401 and 'error="invalid_token"' in h)
    print("MOBILITY_GATEWAY_LIVE_INVALID_TOKEN_REJECTED")
    require(call(PATH,host="127.0.0.1:18083")[0]==403)
    require(call("/mcp",origin="https://other.example.test",post=True)[0]==403)
    require(call("/admin")[0]==404)
    print("MOBILITY_GATEWAY_LOCAL_NEGATIVE_CHECKS_OK")
if __name__=="__main__":
    try:main()
    except Exception:
        print("MOBILITY_GATEWAY_LOCAL_CHECK_FAILED",file=sys.stderr)
        sys.exit(1)
