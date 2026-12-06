import test from "node:test";
import assert from "node:assert/strict";
import {dashboardCss,renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
import {publicDemoPaths} from "../src/ui/static-demo.ts";
test("all nine pages identify a business area and their unique main heading",()=>{
 for(const path of publicDemoPaths){
  const html=renderDemoDashboard(path,"public-demo");
  assert.match(html,/<body data-area="(?:executive|commercial|operations|automotive|control)">/);
  assert.equal((html.match(/<h1>/g)??[]).length,1);
  assert.match(html,/<p class="page-description">[^<]+<\/p>/);
  assert.match(html,/Demostración · Solo lectura/);
 }
});
test("metric labels do not create orphan headings and every page has a main landmark",()=>{
 for(const path of publicDemoPaths){
  const html=renderDemoDashboard(path);
  assert.match(html,/<a class="skip" href="#main">/);
  assert.match(html,/<main id="main" tabindex="-1">/);
  assert.doesNotMatch(html,/<(?:article|div) class="metric"><h3>/);
  assert.match(html,/<div class="metric"><p class="metric-label">/);
 }
});
test("navigation remains complete and marks only the current page",()=>{
 for(const path of publicDemoPaths){
  const html=renderDemoDashboard(path);
  assert.equal((html.match(/aria-current="page"/g)??[]).length,1);
  const nav=html.split('<nav aria-label="Navegación principal">')[1]!.split("</nav>")[0]!;
  for(const p of publicDemoPaths)assert.ok(nav.includes('href="'+p+'"'));
 }
});
test("responsive stylesheet retains bounded tables and keyboard focus rules",()=>{
 for(const rule of ["@media(max-width:420px)","@media(forced-colors:active)","overflow-wrap:anywhere","main summary:focus-visible","main input:focus-visible","max-width:100%","scrollbar-width:auto"])assert.ok(dashboardCss.includes(rule),rule);
});
test("shared design preserves synthetic labels and existing script boundary",()=>{
 for(const path of publicDemoPaths){
  const html=renderDemoDashboard(path,"public-demo");
  assert.match(html,/Datos sintéticos · Sin conexión al CRM real · Sin operaciones externas/);
  assert.doesNotMatch(html,/<form|<iframe|<link[^>]+https?:/);
  assert.equal((html.match(/<script/g)??[]).length,path==="/transportes"?1:0);
 }
});
