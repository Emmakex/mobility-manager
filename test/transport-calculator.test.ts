import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {calculatorDefaults,calculateTransportInputs} from "../src/ui/transport-calculator.ts";
import {buildCalculatorAssets,calculatorAssetNames} from "../src/ui/calculator-assets.ts";
import {renderDemoDashboard} from "../src/ui/demo-dashboard.ts";
test("editable defaults reproduce certified quote result",()=>{
 const r=calculateTransportInputs(calculatorDefaults());
 assert.equal(r.quote.internal.fullEconomicCostCents,9998);assert.equal(r.quote.amounts.grossPriceCents,16335);
 assert.equal(r.quote.internal.pricingPolicy,"meets-target");assert.equal(r.executable,false);
});
test("empty kilometers, price and discount alter the actual shared calculation",()=>{
 const a=calculateTransportInputs(calculatorDefaults());
 const b=calculateTransportInputs({...calculatorDefaults(),empty:"0",discount:"35"});
 assert.equal(b.totalMetres,60000);assert.ok(b.quote.internal.fullEconomicCostCents<a.quote.internal.fullEconomicCostCents);
 assert.equal(b.quote.amounts.netPriceCents,9750);
});
test("decimal conversion is exact and malformed or incomplete values fail",()=>{
 const x=calculatorDefaults();
 assert.deepEqual(calculateTransportInputs({...x,fuel:"1.60"}),calculateTransportInputs(x));
 for(const fuel of ["","-1","1e2","1.234","1,2.3","101"])assert.throws(()=>calculateTransportInputs({...x,fuel}));
 assert.throws(()=>calculateTransportInputs({...x,productive:"0"}));
 assert.throws(()=>calculateTransportInputs({...x,minimum:"30"}));
});
test("browser modules execute the same engine without Node imports",async t=>{
 const p=mkdtempSync(join(tmpdir(),"mobility-calc-"));t.after(()=>rmSync(p,{recursive:true,force:true}));
 const assets=buildCalculatorAssets();assert.equal(calculatorAssetNames.length,4);
 writeFileSync(join(p,"package.json"),'{"type":"module"}');
 for(const [name,js] of Object.entries(assets)){assert.doesNotMatch(js,/from\s*["']node:|from\s*["'][^"']+\.ts["']/);writeFileSync(join(p,name),js);}
 const browser=await import(pathToFileURL(join(p,"transport-calculator.js")).href);
 assert.deepEqual(browser.calculateTransportInputs(browser.calculatorDefaults()),calculateTransportInputs(calculatorDefaults()));
});
test("calculator has explicit labels, disabled until loaded, live status and no submission",()=>{
 const html=renderDemoDashboard("/transportes","public-demo");
 assert.match(html,/for="calc-loaded"/);assert.match(html,/id="calculator-run" disabled/);assert.match(html,/aria-live="polite"/);
 assert.match(html,/id="calculator-result" hidden/);assert.match(html,/no se guardan/);
 assert.doesNotMatch(html,/<form|onclick=|oninput=/);
 assert.doesNotMatch(renderDemoDashboard("/"),/transport-calculator\.js/);
});
