// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Static synthetic site export, not a deployment. No credentials or real data.
import {mkdirSync,writeFileSync,readdirSync,lstatSync} from "node:fs";
import {resolve,join} from "node:path";
import {renderDemoDashboard,dashboardCss,type DemoPath} from "./demo-dashboard.ts";
import {buildCalculatorAssets,calculatorAssetNames} from "./calculator-assets.ts";
export const publicDemoPaths:readonly DemoPath[]=["/","/clientes","/oportunidades","/transportes","/flota","/inventario","/finanzas","/agenda","/revisiones"];
export function exportStaticDemo(destination:string){
 const dir=resolve(destination);
 // Require a new directory, never overwrite a release.
 mkdirSync(dir,{mode:0o755});
 for(const path of publicDemoPaths){
   const filename=path==="/"?"index.html":path.slice(1)+".html";
   writeFileSync(join(dir,filename),renderDemoDashboard(path,"public-demo"),{flag:"wx",mode:0o644});
 }
 writeFileSync(join(dir,"dashboard.css"),dashboardCss,{flag:"wx",mode:0o644});
 for(const [name,js] of Object.entries(buildCalculatorAssets()))writeFileSync(join(dir,name),js,{flag:"wx",mode:0o644});
 const names=readdirSync(dir).sort();
 if(names.length!==10+calculatorAssetNames.length||names.some(n=>!lstatSync(join(dir,n)).isFile()))throw new Error("unexpected export contents");
 return names;
}
