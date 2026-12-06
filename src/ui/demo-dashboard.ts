// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local synthetic UI: no credentials, live adapter, mutations or remote deployment.
import {dashboard,listClients,listOpportunities,listInventory} from "../crm/synthetic.ts";
import {executiveScenarios} from "./demo-executive.ts";
const sections=[
 {path:"/",name:"Resumen",group:"Dirección",mark:"01"},
 {path:"/clientes",name:"Clientes",group:"Comercial",mark:"02"},
 {path:"/oportunidades",name:"Oportunidades",group:"Comercial",mark:"03"},
 {path:"/transportes",name:"Transportes",group:"Operaciones",mark:"04"},
 {path:"/flota",name:"Flota",group:"Operaciones",mark:"05"},
 {path:"/inventario",name:"Inventario",group:"Automoción",mark:"06"},
 {path:"/finanzas",name:"Finanzas",group:"Dirección",mark:"07"},
 {path:"/agenda",name:"Agenda",group:"Operaciones",mark:"08"},
 {path:"/revisiones",name:"Revisiones",group:"Control",mark:"09"},
] as const;
export type DemoPath=typeof sections[number]["path"];
export function isDemoPath(path:string):path is DemoPath{return sections.some(s=>s.path===path);}
export function escapeHtml(v:unknown){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));}
const e=escapeHtml;
const euro=(cents:number)=>new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(cents/100);
function metric(label:string,value:string,detail:string){
 return '<article class="metric"><h3>'+e(label)+'</h3><strong>'+e(value)+'</strong><p>'+e(detail)+'</p></article>';
}
function table(caption:string,headers:readonly string[],rows:readonly (readonly string[])[]){
 if(!rows.length)return '<p class="empty">No hay registros en esta demostración.</p>';
 return '<div class="table-wrap" role="region" aria-label="'+e(caption)+'" tabindex="0"><table><caption>'+e(caption)+'</caption><thead><tr>'+headers.map(h=>'<th scope="col">'+e(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>i===0?'<th scope="row">'+e(v)+'</th>':'<td>'+e(v)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}
const descriptions:Partial<Record<DemoPath,string>>={
 "/transportes":"Presupuestos, operaciones, rutas y rentabilidad por servicio.",
 "/flota":"Vehículos propios, disponibilidad, ITV, seguro y mantenimiento.",
 "/finanzas":"Rentabilidad consolidada, cobros, pagos y previsión de liquidez.",
 "/agenda":"Servicios, reuniones, entregas y vencimientos.",
 "/revisiones":"Propuestas, revisión humana y auditoría de resultados."
};
function executivePreview(){
 const {transport:t,treasury:c}=executiveScenarios();
 return '<section aria-labelledby="scenarios"><div class="section-heading"><h2 id="scenarios">Planificación empresarial</h2><span class="tag">Escenarios independientes</span></div><p class="muted">Simulaciones calculadas por el motor de negocio. No representan operaciones, cobros ni saldos reales.</p><div class="business">'+
 '<article class="line"><h3>Transporte · previsión mensual</h3><p class="hero-value">'+e(euro(t.totals.availableForOwnerBeforeTaxCents))+'</p><p class="muted">Disponible para el conductor antes de impuestos y después de reserva de sustitución.</p><dl><div><dt>Servicios previstos / capacidad</dt><dd>'+t.capacity.plannedJobs+' / '+t.capacity.maximumJobs+'</dd></div><div><dt>Ingresos previstos sin IVA</dt><dd>'+e(euro(t.totals.revenueCents))+'</dd></div><div><dt>Resultado económico estimado</dt><dd>'+e(euro(t.totals.economicProfitCents))+'</dd></div></dl><a href="/finanzas">Consultar simulación financiera</a></article>'+
 '<article class="line liquidity"><h3>Tesorería · riesgo ilustrativo</h3><p class="hero-value">'+e(euro(c.forecast.fundingGapToBufferCents))+'</p><p class="muted">Déficit respecto al colchón de liquidez del ejemplo.</p><dl><div><dt>Saldo mínimo previsto</dt><dd>'+e(euro(c.forecast.minimumBalanceCents))+'</dd></div><div><dt>Colchón objetivo</dt><dd>'+e(euro(c.minimumBufferCents))+'</dd></div><div><dt>Cobros vencidos</dt><dd>'+e(euro(c.outstanding.overdueReceivableCents))+'</dd></div></dl><a href="/finanzas">Consultar previsión de tesorería</a></article></div></section>';
}
function financeView(){
 const {transport:t,finance:f,treasury:c}=executiveScenarios();
 const fmt=(n:number|null)=>n===null?"No disponible":euro(n);
 const names={transport:"Transportes","owned-sales":"Compraventa",brokerage:"Intermediación"} as const;
 return '<p class="intro">Rentabilidad y liquidez: tres ejemplos independientes, no una contabilidad unificada.</p><section aria-labelledby="transport-plan"><h2 id="transport-plan">Ejemplo A · previsión mensual de transporte</h2><p class="muted">40 servicios de 125 € sin IVA; 100 km y 3 horas por servicio. Capacidad de 160 horas productivas. Hipótesis ficticias, no tarifas de mercado.</p><div class="metrics">'+metric("Ingresos previstos",euro(t.totals.revenueCents),"Sin IVA")+metric("Disponible para el conductor",euro(t.totals.availableForOwnerBeforeTaxCents),"Antes de impuestos")+metric("Resultado económico",euro(t.totals.economicProfitCents),"Después del valor del tiempo propio")+'</div>'+
 table("Desglose mensual del ejemplo A",["Concepto","Importe"],[["Costes directos y reserva mantenimiento",euro(t.totals.directAndMaintenanceCents)],["Costes fijos",euro(t.totals.fixedCents)],["Reserva de sustitución",euro(t.totals.depreciationReserveCents)],["Valor del tiempo de conducción y servicio",euro(t.totals.ownerTimeValueCents)]])+'</section>'+
 '<section aria-labelledby="result"><h2 id="result">Ejemplo B · resultado operativo consolidado</h2><p class="muted">Noviembre de 2026, registros inventados. No incluye remuneración propia, amortización ni impuesto sobre la renta. No sumar al ejemplo A.</p><div class="metrics">'+metric("Ingresos de la muestra",fmt(f.total.netRevenueCents),"Sin IVA")+metric("Margen directo",fmt(f.total.directMarginCents),"Antes de costes separados")+metric("Resultado operativo estimado",fmt(f.total.estimatedOperatingResultCents),"No es beneficio neto fiscal")+'</div>'+
 table("Resultado ilustrativo por actividad",["Actividad","Ingresos","Resultado operativo"],f.lines.map(l=>[names[l.line],fmt(l.netRevenueCents),fmt(l.estimatedOperatingResultCents)]))+'</section>'+
 '<section aria-labelledby="cash"><h2 id="cash">Ejemplo C · previsión de tesorería</h2><p class="muted">Del 7 al 13 de diciembre de 2026. Saldo inicial ficticio de '+e(euro(c.openingBalanceCents))+', cobro esperado del 80 % de los vencimientos futuros. Los cobros vencidos se excluyen de la previsión. No es un saldo bancario.</p><div class="metrics">'+metric("Saldo mínimo previsto",euro(c.forecast.minimumBalanceCents),c.forecast.minimumBalanceOn)+metric("Déficit frente al colchón",euro(c.forecast.fundingGapToBufferCents),"Requiere revisión")+metric("Saldo final estimado",euro(c.forecast.closingBalanceCents),"No garantizado")+'</div>'+
 table("Previsión diaria ficticia",["Fecha","Cobros esperados","Pagos","Saldo final"],c.forecast.days.map(d=>[d.on,euro(d.receiptsCents),euro(d.paymentsCents),euro(d.closingBalanceCents)]))+'</section>';
}
function overview(){
 const d=dashboard(),clients=d.lines.reduce((a,b)=>a+b.clients,0),opps=d.lines.reduce((a,b)=>a+b.opportunities,0);
 return '<p class="intro">Dos líneas de negocio. Una visión de conjunto.</p><section aria-labelledby="indicators"><h2 id="indicators">Indicadores de demostración</h2><div class="metrics">'+
 metric("Clientes",String(clients),"Registros ficticios")+metric("Oportunidades",String(opps),"Identificadas en la muestra")+
 metric("Valor abierto",euro(d.lines.reduce((a,b)=>a+b.openExpectedCents,0)),"Estimación, no ingresos")+
 metric("Vehículos en venta",String(d.inventoryCount),"Inventario de ejemplo")+'</div></section>'+
 '<section aria-labelledby="business"><h2 id="business">Líneas de negocio</h2><div class="business">'+d.lines.map((l,i)=>'<article class="line line-'+i+'"><h3>'+e(l.line)+'</h3><dl><div><dt>Clientes</dt><dd>'+l.clients+'</dd></div><div><dt>Oportunidades</dt><dd>'+l.opportunities+'</dd></div><div><dt>Valor previsto abierto</dt><dd>'+e(euro(l.openExpectedCents))+'</dd></div></dl><a href="'+(i===0?"/transportes":"/inventario")+'">Consultar '+e(l.line.toLowerCase())+'</a></article>').join("")+'</div></section>'+
 executivePreview()+'<section class="notice" aria-labelledby="financial"><h2 id="financial">Resultados reales no disponibles</h2><p>No se han conectado registros reales ni saldos bancarios. Los indicadores de ejemplo no constituyen ingresos realizados.</p><a href="/finanzas">Consultar estado financiero</a></section>';
}
function content(path:DemoPath){
 if(path==="/")return overview();
 if(path==="/finanzas")return financeView();
 if(path==="/clientes")return table("Clientes ficticios",["ID","Nombre","Línea","Estado"],listClients({offset:0,limit:50}).rows.map(r=>[r.id,r.name,r.line,r.state]));
 if(path==="/oportunidades")return table("Oportunidades ficticias",["ID","Cliente","Línea","Etapa","Importe previsto"],listOpportunities({offset:0,limit:50}).rows.map(r=>[r.id,r.clientId,r.line,r.stage,euro(r.expectedCents)]));
 if(path==="/inventario")return table("Inventario ficticio",["ID","Tipo","Estado","Precio objetivo"],listInventory({offset:0,limit:50}).rows.map(r=>[r.id,r.kind,r.state,euro(r.askingCents)]));
 return '<p class="intro">'+e(descriptions[path]??"")+'</p><section class="notice" aria-labelledby="unavailable"><h2 id="unavailable">Módulo aún no conectado</h2><p>El núcleo de negocio está desarrollado en laboratorio. Esta vista no dispone de datos reales ni acciones habilitadas.</p><a href="/">Volver al resumen</a></section>';
}
export function renderDemoDashboard(path:DemoPath,publication:"local"|"public-demo"="local"){
 const environment=publication==="public-demo"?"Demostración pública · solo lectura":"Entorno local · solo lectura";
 const active=sections.find(s=>s.path===path);if(!active)throw new RangeError("unknown demo page");
 const groups=[...new Set(sections.map(s=>s.group))];
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+e(active.name)+' · Mobility Manager (demo)</title><link rel="stylesheet" href="/dashboard.css"></head><body>'+
 '<a class="skip" href="#main">Saltar al contenido</a><div class="layout"><aside class="sidebar"><a class="brand" href="/"><span class="monogram" aria-hidden="true">M</span><span>Kairoseth<strong>Mobility Manager</strong></span></a><nav aria-label="Navegación principal">'+groups.map(g=>'<div class="nav-group"><p>'+e(g)+'</p>'+sections.filter(s=>s.group===g).map(s=>'<a href="'+s.path+'"'+(s.path===path?' aria-current="page"':'')+'><span aria-hidden="true">'+s.mark+'</span>'+e(s.name)+'</a>').join("")+'</div>').join("")+'</nav><p class="side-note">'+e(environment)+'</p></aside>'+
 '<main id="main" tabindex="-1"><header class="top"><div><p class="eyebrow">GESTIÓN EMPRESARIAL</p><h1>'+e(active.name)+'</h1></div><span class="mode">Demostración</span></header><p class="source" role="status">Datos sintéticos · Sin conexión al CRM real · Sin operaciones externas</p>'+content(path)+'<footer>Kairoseth Mobility Manager · Entorno de demostración</footer></main></div></body></html>';
}
export const dashboardCss=String.raw`
:root{color-scheme:light;--ink:#14243b;--muted:#526278;--line:#dce4ec;--paper:#f5f7fa;--teal:#075b66;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:16px}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--paper);line-height:1.55}a{color:#075b66;text-underline-offset:.2em}a:focus-visible,[tabindex]:focus-visible{outline:3px solid #b45309;outline-offset:3px}.skip{position:absolute;left:1rem;top:-8rem;padding:.75rem;background:white;z-index:5}.skip:focus{top:1rem}.layout{display:grid;grid-template-columns:16.5rem minmax(0,1fr);min-height:100vh}.sidebar{background:#14243b;color:white;padding:1.5rem 1rem}.brand{display:flex;align-items:center;gap:.8rem;color:white;text-decoration:none;font-size:.8rem;padding:.4rem .3rem 1.4rem}.brand strong{display:block;font-size:1.05rem}.monogram{background:#075b66;border:1px solid #70b1ba;border-radius:.7rem;display:grid;place-items:center;width:2.6rem;height:2.6rem;font-weight:800;font-size:1.25rem}.nav-group{margin:1rem 0}.nav-group p,.side-note{margin:.5rem .7rem;font-size:.77rem;letter-spacing:.04em;color:#c2d0e0}.nav-group a{display:flex;align-items:center;min-height:44px;gap:.7rem;padding:.55rem .7rem;color:#f2f6fc;text-decoration:none;border:1px solid transparent;border-radius:.5rem}.nav-group a span{font-size:.73rem;color:#b9ccdf}.nav-group a:hover{background:#263b55}.nav-group a[aria-current=page]{background:#345685;border-color:#94afce;font-weight:700}.sidebar a:focus-visible{outline-color:#facc15}main{min-width:0;padding:clamp(1rem,3vw,2.7rem);max-width:100rem;width:100%;margin:auto;align-self:start}.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}.eyebrow{font-size:.75rem;font-weight:700;letter-spacing:.12em;color:var(--muted);margin:0}h1{font-size:clamp(1.7rem,3vw,2.5rem);line-height:1.2;margin:.3rem 0}.mode{font-size:.85rem;font-weight:700;padding:.4rem .8rem;border:1px solid #98a7b9;background:white;border-radius:999px}.source{font-size:.85rem;color:#35465c;border-left:3px solid #345685;background:#e8eef5;padding:.65rem .9rem;margin:1.2rem 0}.intro{font-size:1.05rem;color:var(--muted)}h2{font-size:1.2rem;margin:1.8rem 0 .8rem}h3{font-size:1rem;margin:0}.metrics,.business{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))}.metric,.line,.notice,.table-wrap{background:white;border:1px solid var(--line);border-radius:.85rem;padding:1.2rem;box-shadow:0 2px 6px #14243b08}.metric h3{color:var(--muted);font-size:.88rem}.metric strong{display:block;font-size:clamp(1.4rem,2.2vw,2rem);font-variant-numeric:tabular-nums;margin:.45rem 0;overflow-wrap:anywhere}.metric p{font-size:.82rem;margin:0;color:var(--muted)}.business{grid-template-columns:repeat(2,minmax(0,1fr))}.line{border-top:4px solid var(--teal)}.line-1{border-top-color:#754526}.line dl{margin:1rem 0}.line dl div{display:flex;justify-content:space-between;gap:.5rem;padding:.4rem 0;border-bottom:1px solid var(--line)}.line dt{color:var(--muted)}.line dd{font-weight:650;margin:0;text-align:right}.line a,.notice a{display:inline-block;padding:.45rem 0;min-height:44px;font-weight:650}.notice{margin-top:1.5rem}.notice h2{margin:0}.notice p{color:var(--muted)}.table-wrap{overflow:auto;margin-top:1.5rem}table{width:100%;border-collapse:collapse;min-width:35rem;text-align:left}caption{text-align:left;font-weight:700;font-size:1.1rem;padding:0 0 .75rem}th,td{padding:.75rem;border-bottom:1px solid var(--line);vertical-align:top}thead{background:#edf2f7}tbody th{font-weight:600}footer{margin-top:2rem;color:var(--muted);font-size:.82rem}@media(max-width:820px){.layout{grid-template-columns:minmax(0,1fr)}.sidebar{padding:1rem}.brand{padding-bottom:.5rem}nav{display:flex;flex-wrap:wrap;gap:.4rem 1rem}.nav-group{margin:0;flex:1 1 9rem}.side-note{margin-top:1rem}.business{grid-template-columns:1fr}}.section-heading{display:flex;align-items:baseline;justify-content:space-between;gap:.75rem;flex-wrap:wrap}.tag{font-size:.78rem;color:#35465c;border:1px solid #b5c3d1;border-radius:999px;padding:.25rem .65rem;background:white}.muted{color:var(--muted);font-size:.9rem}.hero-value{font-size:clamp(1.7rem,3vw,2.4rem);font-weight:750;margin:.65rem 0 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.liquidity{border-top-color:#4c466f}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}`;
