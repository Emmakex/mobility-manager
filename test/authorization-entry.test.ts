import test from "node:test";
import assert from "node:assert/strict";
import {checkAuthorizationEntry} from "../src/auth/authorization-entry.ts";
const resource="https://mobility.example.test/mcp",callback="https://chatgpt.com/connector/oauth/mobility-ci-fixture";
const base={client_id:"mobility-chatgpt",response_type:"code",redirect_uri:callback,scope:"mobility:read",state:"fixture-state",code_challenge:"a".repeat(43),code_challenge_method:"S256",resource};
const check=(p:URLSearchParams)=>checkAuthorizationEntry(p,resource,callback);
test("exact confidential OAuth authorization profile accepted",()=>assert.equal(check(new URLSearchParams(base)),null));
test("missing, duplicate or wrong resource and ambiguous parameters rejected",()=>{
  for(const key of ["resource","state","redirect_uri","client_id"]){
    const p=new URLSearchParams(base);p.append(key,p.get(key)!);assert.notEqual(check(p),null);
  }
  const p=new URLSearchParams(base);p.delete("resource");assert.equal(check(p),"invalid_target");
  assert.equal(check(new URLSearchParams({...base,resource:"https://other.example.test/mcp"})),"invalid_target");
  assert.equal(check(new URLSearchParams({...base,request_uri:"urn:fixture"})),"invalid_request");
});
test("no scope escalation, wildcard callback or PKCE downgrade",()=>{
  for(const patch of [{scope:"mobility:read mobility:write"},{redirect_uri:callback+"-other"},{code_challenge_method:"plain"},{code_challenge:"short"},{state:""},{client_id:"social-chatgpt"},{response_type:"token"}])
    assert.equal(check(new URLSearchParams({...base,...patch})),"invalid_request");
});

test("noninteractive OAuth error flow remains exact and rejects ambiguous prompt",()=>{
  assert.equal(check(new URLSearchParams({...base,prompt:"none"})),null);
  for(const prompt of ["login","consent","none login",""])assert.equal(check(new URLSearchParams({...base,prompt})),"invalid_request");
  const dup=new URLSearchParams({...base,prompt:"none"});dup.append("prompt","none");assert.equal(check(dup),"invalid_request");
});
