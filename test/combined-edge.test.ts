import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {metadataPath,asMetadataPath,authorizationPath,tokenPath,revocationPath,selectRoute} from "../src/runtime/connection-routing.ts";
const candidate=readFileSync(new URL("../deploy/edge/mobility.kairoseth.com.caddy",import.meta.url),"utf8");
const demo=readFileSync(new URL("../deploy/edge/mobility-demo.caddy",import.meta.url),"utf8");
const realm="/realms/mobility-connection";
const callback="https://chatgpt.com/connector_platform_oauth_redirect";
test("combined edge preserves the entire static site and isolates its CSP from OAuth",()=>{
 const inner=demo.split("mobility.kairoseth.com {\n")[1]!.trimEnd().slice(0,-1).trimEnd();
 const fallback=inner.split("\n").map(x=>"        "+x).join("\n");
 assert.ok(candidate.includes("        handle {\n"+fallback+"\n        }"));
 assert.equal((candidate.match(/Content-Security-Policy/g)??[]).length,1);
 assert.ok(candidate.indexOf("handle @connection")<candidate.indexOf("Content-Security-Policy"));
 assert.ok(candidate.indexOf("handle @loginAssets")<candidate.indexOf("Content-Security-Policy"));
});
test("edge forwards only the explicit connection paths and bounded login asset family",()=>{
 const line=candidate.split("\n").find(x=>x.trimStart().startsWith("@connection path "))!;
 const actual=line.trim().split(/\s+/).slice(2);
 assert.deepEqual(actual,["/mcp",metadataPath,asMetadataPath,realm+"/.well-known/openid-configuration",authorizationPath,tokenPath,revocationPath,realm+"/protocol/openid-connect/certs",realm+"/login-actions/authenticate",realm+"/login-actions/required-action"]);
 assert.equal((candidate.match(/reverse_proxy unix\/\/etc\/caddy\/sites\/\.mobility-gateway\.sock/g)??[]).length,2);
 assert.equal((candidate.match(/header_up Host mobility\.kairoseth\.com/g)??[]).length,2);
 assert.ok(candidate.includes("@loginAssets path_regexp mobility_login_assets ^/resources/[A-Za-z0-9_-]+/(login|common)/[A-Za-z0-9_./-]+$"));
 for(const p of ["/admin","/api","/realms/master/.well-known/openid-configuration",realm+"/protocol/openid-connect/token/introspect",realm+"/account",realm+"/login-actions/registration"]){
  assert.ok(!actual.includes(p));
  assert.equal(selectRoute("GET",p,callback),null);
 }
});
test("existing proxy policy still denies unsupported methods and private resources",()=>{
 assert.equal(selectRoute("PUT","/mcp",callback),null);
 assert.equal(selectRoute("POST",metadataPath,callback),null);
 assert.equal(selectRoute("GET","/resources/v1/admin/keycloak/app.js",callback),null);
 assert.equal(selectRoute("GET","/resources/v1/login/keycloak/../x",callback),null);
 assert.equal(selectRoute("GET","/mcp",callback)?.target,"mcp");
 assert.equal(selectRoute("GET","/resources/v1/login/keycloak/app.js",callback)?.target,"issuer");
});
