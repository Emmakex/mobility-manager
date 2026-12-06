// Explicit browser build. Only four audited pure modules are exported.
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
const sources=[
 {name:"transport-calculator.js",url:new URL("./transport-calculator.ts",import.meta.url),imports:{"../domain/transport-commercial-quote.ts":"./transport-quote.js"}},
 {name:"transport-quote.js",url:new URL("../domain/transport-commercial-quote.ts",import.meta.url),imports:{"./transport-operation.ts":"./transport-operation.js","./finance.ts":"./transport-finance.js"}},
 {name:"transport-operation.js",url:new URL("../domain/transport-operation.ts",import.meta.url),imports:{"./finance.ts":"./transport-finance.js"}},
 {name:"transport-finance.js",url:new URL("../domain/finance.ts",import.meta.url),imports:{}},
] as const;
export const calculatorAssetNames=sources.map(s=>s.name);
export function buildCalculatorAssets():Readonly<Record<string,string>>{
 const entries=sources.map(s=>{
   let js=stripTypeScriptTypes(readFileSync(s.url,"utf8"),{mode:"strip"});
   for(const [from,to] of Object.entries(s.imports)){
     if(!js.includes('"'+from+'"'))throw new Error("expected browser import missing");
     js=js.replaceAll('"'+from+'"','"'+to+'"');
   }
   if(/(?:from\s*["'][^"']+\.ts["']|from\s*["']node:|import\s*\()/.test(js))throw new Error("unexpected browser import");
   return [s.name,js] as const;
 });
 return Object.fromEntries(entries);
}
