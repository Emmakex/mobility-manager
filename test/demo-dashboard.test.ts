import test from "node:test";
import assert from "node:assert/strict";
import {request} from "node:http";
import {renderDemoDashboard,escapeHtml,dashboardCss,isDemoPath} from "../src/ui/demo-dashboard.ts";
import {startDemoUi} from "../src/ui/demo-http.ts";
test("dashboard labels synthetic counts and distinguishes pipeline from revenue",()=>{
 const html=renderDemoDashboard("/");
 assert.match(html,/Datos sintéticos/);assert.match(html,/Estimación, no ingresos/);assert.match(html,/Resultados reales no disponibles/);
 assert.match(html,/lang="es"/);assert.match(html,/href="#main"/);assert.match(html,/aria-current="page"/);
});
test("data pages render semantic tables and navigation",()=>{
 for(const path of ["/clientes","/oportunidades","/inventario"] as const){
   const html=renderDemoDashboard(path);assert.match(html,/<caption>/);assert.match(html,/scope="col"/);assert.match(html,/scope="row"/);
   assert.ok(html.includes('href="'+path+'" aria-current="page"'));
 }
});
test("unconnected pages are explicit and offer no executable actions",()=>{
 for(const path of ["/transportes","/flota","/finanzas","/agenda","/revisiones"] as const){
   const html=renderDemoDashboard(path);assert.match(html,/Módulo aún no conectado/);assert.doesNotMatch(html,/<form|<button|<script/);
 }
});
test("escapes dynamic HTML and provides responsive focus styles",()=>{
 assert.equal(escapeHtml('<a x="&">'),"&lt;a x=&quot;&amp;&quot;&gt;");
 assert.match(dashboardCss,/focus-visible/);assert.match(dashboardCss,/@media\(max-width:820px\)/);assert.equal(isDemoPath("/unknown"),false);
});
test("loopback server serves real HTML and CSS with restrictive headers",async t=>{
 const server=await startDemoUi();t.after(()=>server.close());
 const a=server.address();assert.ok(a&&typeof a!=="string");assert.equal(a.address,"127.0.0.1");
 const origin="http://127.0.0.1:"+a.port;
 const r=await fetch(origin);assert.equal(r.status,200);assert.match(r.headers.get("content-security-policy")??"",/default-src 'none'/);assert.match(await r.text(),/Demostración/);
 const css=await fetch(origin+"/dashboard.css");assert.match(css.headers.get("content-type")??"",/text\/css/);await css.text();
});
test("rejects unknown paths, methods and noncanonical Host",async t=>{
 const server=await startDemoUi();t.after(()=>server.close());
 const a=server.address();assert.ok(a&&typeof a!=="string");const origin="http://127.0.0.1:"+a.port;
 for(const [path,method,status] of [["/api","GET",404],["/clientes?x=1","GET",404],["/","POST",405]] as const){
   const r=await fetch(origin+path,{method});assert.equal(r.status,status);await r.text();
 }
 const code=await new Promise<number|undefined>((resolve,reject)=>{const req=request(origin,{headers:{Host:"example.test"}},res=>{res.resume();res.on("end",()=>resolve(res.statusCode));});req.on("error",reject);req.end();});assert.equal(code,403);
});
