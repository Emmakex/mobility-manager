import test from "node:test";
import assert from "node:assert/strict";
import {parseProxyConfig} from "../src/runtime/private-proxy-runtime.ts";
const callback="https://chatgpt.com/connector_platform_oauth_redirect";
test("runtime accepts only exact public callback and status profile",()=>{
  assert.deepEqual(parseProxyConfig(JSON.stringify({profile:"status",callback})),{profile:"status",callback});
  for(const v of [{profile:"read",callback},{profile:"status",callback:"https://other.example.test/callback"},{profile:"status",callback:callback+"?x=1"},{profile:"status",callback,clientSecret:"fixture"},{profile:"status",callback,port:18084},{profile:"status",callback,port:18085},{profile:"status",callback,port:18086},{profile:"status"},{callback},null,[]]){
    assert.throws(()=>parseProxyConfig(JSON.stringify(v)));
  }
});
