import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {exportStaticDemo,publicDemoPaths} from "../src/ui/static-demo.ts";
test("exports exactly nine synthetic pages, one stylesheet and four calculator modules without overwrites",t=>{
 const p=mkdtempSync(join(tmpdir(),"mobility-static-"));t.after(()=>rmSync(p,{recursive:true,force:true}));
 const target=join(p,"release");const names=exportStaticDemo(target);
 assert.equal(names.length,14);assert.deepEqual(names,readdirSync(target).sort());
 for(const path of publicDemoPaths){
   const html=readFileSync(join(target,path==="/"?"index.html":path.slice(1)+".html"),"utf8");
   assert.match(html,/Demostración pública/);assert.match(html,/Sin conexión al CRM real/);
   if(path==="/transportes"){assert.match(html,/src="\/transport-calculator.js"/);assert.doesNotMatch(html,/<form/);}else assert.doesNotMatch(html,/<script|<form|<button/);
   assert.ok(html.includes('href="'+path+'" aria-current="page"'));
 }
 assert.throws(()=>exportStaticDemo(target));
});
test("public demo route candidate does not include proxy or OAuth routes",()=>{
 const caddy=readFileSync(new URL("../deploy/edge/mobility-demo.caddy",import.meta.url),"utf8");
 assert.match(caddy,/root \* \/etc\/caddy\/sites\/\.mobility-demo/);
 assert.match(caddy,/respond "Not found" 404/);assert.doesNotMatch(caddy,/reverse_proxy|\/mcp|\/realms/);
 assert.match(caddy,/not method GET HEAD/);
});
