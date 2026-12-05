import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createPrivateConnectionIntrospector} from "../src/auth/private-connection-introspection.ts";
const clientId="https://mobility.kairoseth.com/mcp",clientSecret="a".repeat(64);
function certificates(){
  const dir=mkdtempSync(join(tmpdir(),"mobility-connection-ca-"));
  const make=(name:string,san:string)=>{
    const cert=join(dir,name+".crt");
    execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=fixture","-addext","subjectAltName="+san,"-keyout",join(dir,name+".key"),"-out",cert],{stdio:"ignore"});
    return readFileSync(cert,"utf8");
  };
  try{return [make("first","IP:127.0.0.1"),make("second","IP:127.0.0.1"),make("wrong","DNS:localhost")];}
  finally{rmSync(dir,{recursive:true,force:true});}
}
test("private introspection reloads explicit trust and form-encodes resource credentials",async()=>{
  const [first,second]=certificates();let ca=first,loads=0;
  const seen:string[]=[];
  const i=createPrivateConnectionIntrospector({clientId,clientSecret,loadCa:async()=>{loads++;return ca;}},async input=>{
    seen.push(input.ca);
    assert.equal(input.authorization,"Basic "+Buffer.from("https%3A%2F%2Fmobility.kairoseth.com%2Fmcp:"+clientSecret).toString("base64"));
    assert.deepEqual(Object.fromEntries(new URLSearchParams(input.body)),{token:"fixture-token",token_type_hint:"access_token"});
    return {active:true};
  });
  assert.deepEqual(await i("fixture-token"),{active:true});
  ca=second;assert.deepEqual(await i("fixture-token"),{active:true});
  assert.equal(loads,2);assert.deepEqual(seen,[first,second]);
});
test("private introspection fails closed on malformed token, wrong or expired trust, provider errors",async()=>{
  const [first,,wrong]=certificates();let ca=wrong,calls=0,time=Date.now();
  const i=createPrivateConnectionIntrospector({clientId,clientSecret,loadCa:async()=>ca},async()=>{calls++;throw Error("provider detail");},()=>time);
  for(const candidate of [wrong,"not a certificate",first+first]){
    ca=candidate;await assert.rejects(i("fixture-token"),/INTROSPECTION_UNAVAILABLE/);
  }
  ca=first;time+=3*86400000;await assert.rejects(i("fixture-token"),/INTROSPECTION_UNAVAILABLE/);
  time=Date.now();await assert.rejects(i("Bearer fixture-token"),/INTROSPECTION_UNAVAILABLE/);
  assert.equal(calls,0);
  await assert.rejects(i("fixture-token"),{message:"INTROSPECTION_UNAVAILABLE"});assert.equal(calls,1);
});
test("private introspection cannot select another client or arbitrary secret",()=>{
  const loadCa=async()=>"";
  assert.throws(()=>createPrivateConnectionIntrospector({clientId:"https://other.example.test/mcp",clientSecret,loadCa}),/INVALID_INTROSPECTION_CONFIG/);
  assert.throws(()=>createPrivateConnectionIntrospector({clientId,clientSecret:"short",loadCa}),/INVALID_INTROSPECTION_CONFIG/);
  assert.throws(()=>createPrivateConnectionIntrospector({clientId:"https://mobility.example.test/mcp",clientSecret,loadCa}),/INVALID_INTROSPECTION_CONFIG/);
});
