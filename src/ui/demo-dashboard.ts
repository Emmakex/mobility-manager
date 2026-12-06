// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local synthetic UI: no credentials, live adapter, mutations or remote deployment.
import {dashboard} from "../crm/synthetic.ts";
import {executiveScenarios} from "./demo-executive.ts";
import {demoCommercial} from "./demo-commercial.ts";
import {demoTransport} from "./demo-transport.ts";
import {calculatorFields} from "./transport-calculator.ts";
import {demoFleet} from "./demo-fleet.ts";
import {demoInventory} from "./demo-inventory.ts";
import {demoAgenda} from "./demo-agenda.ts";
import {demoReviews} from "./demo-reviews.ts";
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
 return '<div class="metric"><p class="metric-label">'+e(label)+'</p><strong>'+e(value)+'</strong><p>'+e(detail)+'</p></div>';
}
function table(caption:string,headers:readonly string[],rows:readonly (readonly string[])[]){
 if(!rows.length)return '<p class="empty">No hay registros en esta demostración.</p>';
 return '<div class="table-wrap" role="region" aria-label="'+e(caption)+'" tabindex="0"><table><caption>'+e(caption)+'</caption><thead><tr>'+headers.map(h=>'<th scope="col">'+e(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>i===0?'<th scope="row">'+e(v)+'</th>':'<td>'+e(v)+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}
const descriptions:Record<DemoPath,string>={
 "/":"Indicadores empresariales y escenarios de planificación.",
 "/clientes":"Directorio y relaciones comerciales por actividad.",
 "/oportunidades":"Cartera comercial, etapas y valor previsto.",
 "/inventario":"Capital, valoración, búsqueda y propuestas de compraventa.",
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
function clientsView(){
 const d=demoCommercial();
 return '<p class="intro">Organiza las relaciones comerciales por actividad y consulta las oportunidades asociadas.</p><div class="metrics">'+
 metric("Clientes de ejemplo",String(d.clientCount),"Registros ficticios")+metric("Cualificados",String(d.qualifiedCount),"Estado comercial de la muestra")+metric("Valor abierto asociado",euro(d.openExpectedCents),"No es facturación")+'</div>'+
 '<section aria-labelledby="client-directory"><h2 id="client-directory">Directorio de clientes ficticios</h2>'+table("Clientes ficticios",["ID","Nombre","Línea","Estado"],d.clients.map(c=>[c.id,c.name,c.line,c.state]))+'</section>'+
 '<section aria-labelledby="client-records"><h2 id="client-records">Fichas comerciales</h2><div class="business">'+d.clients.map(c=>'<article class="line"><details id="'+e(c.id)+'"><summary><strong>'+e(c.name)+'</strong><span class="muted">'+e(c.id)+'</span></summary><dl><div><dt>Línea</dt><dd>'+e(c.line)+'</dd></div><div><dt>Estado</dt><dd>'+e(c.state)+'</dd></div><div><dt>Valor abierto</dt><dd>'+e(euro(c.openExpectedCents))+'</dd></div></dl><h3>Oportunidades vinculadas</h3>'+(c.opportunities.length?'<ul class="linked-list">'+c.opportunities.map(o=>'<li><a href="/oportunidades#'+e(o.id)+'">'+e(o.id)+'</a> · '+e(o.stage)+' · '+e(euro(o.expectedCents))+'</li>').join("")+'</ul>':'<p class="muted">Sin oportunidades en la muestra.</p>')+'<p class="muted">No hay contactos, direcciones ni historial real conectado.</p></details></article>').join("")+'</div></section>';
}
function opportunitiesView(){
 const d=demoCommercial();
 return '<p class="intro">Consulta el valor comercial previsto y su relación con cada cliente. Ninguna oportunidad equivale a un ingreso confirmado.</p><div class="metrics">'+metric("Oportunidades abiertas",String(d.openCount),"Muestra ficticia")+metric("Valor abierto",euro(d.openExpectedCents),"Importe previsto, no cobrado")+metric("Ganadas",String(d.wonCount),"Estado de la muestra")+'</div>'+
 '<section aria-labelledby="pipeline"><h2 id="pipeline">Cartera por actividad</h2><div class="business">'+d.lines.map((l,i)=>'<article class="line line-'+i+'"><h3>'+e(l.line)+'</h3><p class="hero-value">'+e(euro(l.openExpectedCents))+'</p><p class="muted">'+l.openCount+' oportunidades abiertas</p></article>').join("")+'</div></section>'+
 '<section aria-labelledby="opportunity-list"><h2 id="opportunity-list">Oportunidades vinculadas</h2>'+table("Oportunidades ficticias",["ID","Cliente","Línea","Etapa","Importe previsto"],d.opportunities.map(o=>[o.id,o.clientName,o.line,o.stage,euro(o.expectedCents)]))+
 '<div class="record-list">'+d.opportunities.map(o=>'<article class="notice" id="'+e(o.id)+'"><h3>'+e(o.id)+' · '+e(o.clientName)+'</h3><p class="muted">'+e(o.line)+' · '+e(o.stage)+' · '+e(euro(o.expectedCents))+'</p><a href="/clientes#'+e(o.clientId)+'">Consultar ficha del cliente</a></article>').join("")+'</div></section><p class="muted">El seguimiento, la edición y el envío de comunicaciones permanecen deshabilitados hasta conectar el área privada.</p>';
}
function calculatorView(){
 const outputs=[["distance","Distancia total"],["duration","Duración"],["cost","Coste económico"],["floor","Precio mínimo"],["target","Precio objetivo"],["net","Precio sin IVA"],["vat","IVA supuesto"],["gross","Total con IVA"],["profit","Resultado económico"],["policy","Evaluación"]];
 return '<section class="notice" id="transport-calculator" aria-labelledby="calc-title"><h2 id="calc-title">Calculadora de presupuestos</h2><p class="muted">Edita las hipótesis. Los cálculos se realizan en tu navegador y no se guardan. No introduzcas datos personales. Usa coma o punto decimal, sin separadores de miles.</p><fieldset><legend>Datos del servicio y condiciones comerciales</legend><div class="calc-fields">'+calculatorFields.map(f=>'<label for="calc-'+e(f.key)+'">'+e(f.label)+'<input type="text" inputmode="'+(f.scale===1?"numeric":"decimal")+'" id="calc-'+e(f.key)+'" value="'+e(f.value)+'" maxlength="16" autocomplete="off"></label>').join("")+'</div></fieldset><button type="button" id="calculator-run" disabled>Calcular presupuesto</button><p id="calculator-status" role="status" aria-live="polite">La calculadora necesita JavaScript. Los ejemplos de abajo siguen disponibles.</p><section id="calculator-result" hidden aria-labelledby="calc-result-title"><h3 id="calc-result-title">Resultado de la estimación</h3><dl class="calc-results">'+outputs.map(([key,label])=>'<div><dt>'+e(label)+'</dt><dd data-result="'+e(key)+'">—</dd></div>').join("")+'</dl><p class="muted">No es una oferta, reserva ni aprobación. El tipo de IVA y los costes requieren revisión.</p></section></section>';
}
function transportView(){
 const d=demoTransport(),t=d.estimate;
 const policies={"meets-target":"Cumple objetivo","below-target":"Revisar margen","below-minimum":"Por debajo del mínimo"} as const;
 return '<p class="intro">Calcula el coste completo del servicio antes de decidir una tarifa. Ejemplos calculados, sin reservas ni ofertas reales.</p>'+
 calculatorView()+'<section aria-labelledby="job-example"><h2 id="job-example">Servicio de ejemplo · una furgoneta</h2><p class="muted">60 km con carga y 40 km en vacío; 2 horas de conducción y 1 hora de servicio. Todas las hipótesis son ficticias, no precios actuales de mercado.</p><div class="metrics">'+
 metric("Distancia total",String(t.totalMetres/1000)+" km","Incluye retorno en vacío")+metric("Tiempo total",String(t.durationMinutes/60)+" h","Conducción y servicio")+metric("Coste económico completo",euro(t.fullEconomicCostCents),"Incluye tiempo propio y reservas")+metric("Tarifa objetivo sin IVA",euro(t.suggestedPriceCents),"Margen objetivo del 20 %")+'</div>'+
 '<details class="notice"><summary><strong>Consultar hipótesis de cálculo</strong></summary>'+table("Hipótesis ficticias",["Concepto","Valor"],[["Consumo","8,5 L/100 km"],["Combustible","1,60 €/L"],["Mantenimiento","0,08 €/km"],["Sustitución del vehículo","0,10 €/km"],["Costes fijos mensuales","500 €"],["Horas productivas mensuales","160 h"],["Valor del tiempo propio","18 €/h"],["Peajes y aparcamiento","5 €"]])+'</details>'+
 table("Desglose del coste por servicio",["Concepto","Importe"],[["Combustible",euro(t.costs.fuelCents)],["Peajes y aparcamiento",euro(t.costs.tollParkingCents)],["Otros costes directos",euro(t.costs.otherDirectCents)],["Reserva de mantenimiento",euro(t.costs.maintenanceReserveCents)],["Reserva de sustitución",euro(t.costs.depreciationReserveCents)],["Costes fijos imputados",euro(t.costs.allocatedFixedCents)],["Valor del tiempo propio",euro(t.costs.ownerTimeCents)],["Coste completo",euro(t.fullEconomicCostCents)]])+'</section>'+
 '<section aria-labelledby="quote-examples"><h2 id="quote-examples">Presupuestos ilustrativos</h2><p class="muted">Tarifa de lista: 150 € sin IVA. Margen mínimo del ejemplo: 10 %. IVA del 21 % supuesto, pendiente de verificar para una operación real. No son ofertas ni autorizaciones.</p><div class="metrics">'+
 metric("Precio de equilibrio",euro(t.breakEvenPriceCents),"Sin margen económico")+metric("Precio mínimo comercial",euro(d.quotes[0].internal.minimumPriceCents),"Margen mínimo del 10 %")+metric("Precio objetivo",euro(t.suggestedPriceCents),"Margen del 20 %")+'</div>'+
 table("Comparación de descuentos",["Descuento","Precio sin IVA","IVA supuesto","Total","Resultado económico","Política"],d.quotes.map(q=>[String(q.amounts.discountBps/100)+" %",euro(q.amounts.netPriceCents),euro(q.amounts.vatCents),euro(q.amounts.grossPriceCents),euro(q.internal.economicProfitCents),policies[q.internal.pricingPolicy]]))+
 '<p class="muted">Los ejemplos por debajo del mínimo requieren corregir el precio; no se pueden aprobar ni enviar desde esta interfaz. Los resultados excluyen impuestos sobre la renta y costes no modelados.</p><a href="/finanzas">Consultar previsión mensual de transporte</a></section>';
}
function fleetView(){
 const d=demoFleet(),v=d.vehicle,r=d.request,a=d.scenarios[0].result,m=d.maintenance;
 const kg=(n:number|null)=>n===null?"No disponible":n.toLocaleString("es-ES")+" kg";
 const km=(n:number|null)=>n===null?"No disponible":n.toLocaleString("es-ES")+" km";
 const amount=(n:number|null)=>n===null?"No disponible":euro(n);
 const reasons:Record<string,string>={"payload-exceeded":"Carga superior a la capacidad","reservation-conflict":"Reserva incompatible","insurance-unknown":"Seguro sin verificar","maintenance-distance-due":"Límite de mantenimiento alcanzado","inspection-renewal-soon":"ITV próxima a vencer"};
 const reason=(key:string)=>reasons[key]??"Requiere revisión ("+key+")";
 const cats:Record<string,string>={preventive:"Preventivo",repair:"Reparación",tyres:"Neumáticos",inspection:"Inspección",other:"Otros"};
 return '<p class="intro">Control de vehículos operativos, carga, documentación y mantenimiento. Escenarios ficticios; no constituyen autorización de circulación.</p>'+
 '<section aria-labelledby="fleet-reference"><h2 id="fleet-reference">Ficha de vehículo de ejemplo</h2><p class="muted">'+e(v.id)+' · Servicio previsto el '+e(r.from)+' · 110 km y 600 kg de carga.</p><div class="metrics">'+
 metric("Masa máxima del ejemplo",kg(v.grossMassKg),"Límite declarado del escenario")+metric("Carga útil declarada",kg(v.verifiedPayloadKg),"Dato ficticio, no ficha técnica verificada")+metric("Margen de carga",kg(a.payloadHeadroomKg),"Antes de otras restricciones")+metric("Odómetro previsto",km(a.projectedOdometerKm),"No modifica el kilometraje")+'</div>'+
 table("Documentación y mantenimiento de referencia",["Concepto","Vencimiento o límite"],[["ITV",v.inspectionValidThrough??"No disponible"],["Seguro",v.insuranceValidThrough??"No disponible"],["Mantenimiento por fecha",v.maintenanceDueOn??"No disponible"],["Mantenimiento por kilometraje",km(v.maintenanceDueKm)]])+'</section>'+
 '<section aria-labelledby="fleet-scenarios"><h2 id="fleet-scenarios">Disponibilidad y comprobaciones previas</h2><p class="muted">Cinco situaciones independientes para el mismo servicio de ejemplo. Una comprobación favorable no sustituye la revisión del permiso, la documentación real ni el estado del vehículo.</p>'+
 table("Evaluación de escenarios",["Situación","Resultado","Motivos o avisos"],d.scenarios.map(s=>[s.label,s.result.readyForPlanning?"Apto para planificación":"Bloqueado", [...s.result.blockers,...s.result.warnings].map(reason).join(" · ")||"Sin avisos en la muestra"]))+'</section>'+
 '<section aria-labelledby="fleet-history"><h2 id="fleet-history">Historial y reserva de mantenimiento</h2><p class="muted">Ejemplo independiente de noviembre de 2026: 4.000 km y reserva de 0,08 €/km. No corresponde a gastos reales ni acredita pagos.</p><div class="metrics">'+
 metric("Coste registrado en la muestra",amount(m.actualCompletedCostCents),"Intervenciones completadas")+metric("Reserva acumulada",euro(m.budget.accruedReserveCents),"Estimación por kilometraje")+metric("Desviación de reserva",amount(m.budget.varianceCents),"Reserva menos coste registrado")+metric("Pendiente planificado",euro(m.plannedKnownCostCents),"No incluido en coste completado")+'</div>'+
 table("Intervenciones ficticias",["Referencia","Fecha","Categoría","Estado","Importe"],d.records.map(x=>[x.id,x.on,cats[x.category],x.status==="completed"?"Completado":"Planificado",amount(x.costCents)]))+
 '<p class="muted">Los importes desconocidos no se sustituyen por cero. No hay reservas, modificaciones del odómetro ni recordatorios reales habilitados.</p><a href="/transportes">Consultar costes y presupuestos de transporte</a></section>';
}
function inventoryView(){
 const d=demoInventory(),i=d.inventory,a=d.appraisal,m=d.matching;
 const amount=(n:number|null)=>n===null?"No disponible":euro(n);
 const mode=(x:string)=>x==="owned"?"Propio":"Intermediación";
 return '<p class="intro">Compraventa e intermediación: cuatro ejemplos ficticios. No son ofertas, tasaciones de mercado ni autorizaciones de compra o venta.</p>'+
 '<section aria-labelledby="stock"><h2 id="stock">A · Inventario y capital comprometido</h2><p class="muted">Muestra del 6 de diciembre de 2026. Límite de capital de ejemplo de 10.000 €; independiente de la flota operativa y la tesorería.</p><div class="metrics">'+
 metric("Capital en vehículos propios",euro(i.ownedCapitalCents),"Compra y costes directos")+metric("Costes de intermediación",euro(i.brokerageIncurredCostCents),"Sin compra de vehículo ajeno")+metric("Capital utilizado",euro(i.capitalUsedCents),"No es saldo bancario")+metric("Margen de capital disponible",euro(i.capitalHeadroomCents),"Respecto al límite de ejemplo")+'</div>'+
 table("Vehículos ficticios en inventario",["Referencia","Modalidad","Estado","Precio objetivo sin IVA","Antigüedad"],d.stock.map(s=>[s.id,mode(s.mode),"En oferta (muestra)",euro(s.targetNetPriceCents),i.agingStockIds.includes(s.id)?"Revisar: 30 días o más":"Menos de 30 días"]))+
 '<div class="metrics">'+metric("Precio objetivo de stock propio",euro(i.ownedTargetSaleCents),"No es facturación")+metric("Comisión estimada",euro(i.estimatedBrokerageFeeCents),"No incluye el precio del vehículo ajeno")+'</div></section>'+
 '<section aria-labelledby="appraisal"><h2 id="appraisal">B · Valoración de compra</h2><p class="muted">Tres precios comparables inventados, ajustados; descuento de venta del 5 %, margen objetivo del 15 % y 30 días de almacenamiento. Sin consulta de mercado.</p><div class="metrics">'+
 metric("Coste total previsto",euro(a.cost.totalCents),"Incluye reserva y almacenamiento")+metric("Compra máxima central",amount(a.maximumPurchaseCents),"Según margen y capital")+metric("Compra máxima conservadora",amount(a.conservativeMaximumPurchaseCents),"Escenario bajo")+metric("Política conservadora",a.meetsConservativeAndCapital?"Cumple":"Requiere revisión","No autoriza una compra")+'</div>'+
 table("Comparables ficticios",["Referencia","Fecha","Precio solicitado","Ajuste"],d.appraisalInput.comparables.map(c=>[c.id,c.observedOn,euro(c.askingPriceCents),euro(c.adjustmentCents)]))+
 table("Escenarios de venta estimada",["Escenario","Venta neta","Contribución económica","Margen objetivo"],([["Bajo",a.scenarios.low],["Central",a.scenarios.central],["Alto",a.scenarios.high]] as const).map(([label,s])=>[label,euro(s.expectedNetSaleCents),euro(s.economicContributionCents),s.meetsTarget?"Cumple":"No cumple"]))+'</section>'+
 '<section aria-labelledby="buyer"><h2 id="buyer">C · Búsqueda para comprador</h2><p class="muted">Demanda ficticia: furgoneta diésel, desde 2016, hasta 180.000 km, mínimo 800 kg de carga útil y presupuesto total de '+e(euro(d.demand.maximumBuyerPriceCents))+'. No se contacta a nadie.</p><div class="metrics">'+metric("Coincidencias",String(m.totalMatches),"Requieren revisión")+metric("Precio total desconocido",String(m.excluded.priceUnknown),"Excluido de las sugerencias")+'</div>'+
 table("Candidatos de ejemplo",["Referencia","Modalidad","Precio total supuesto","Carga útil supuesta"],d.candidates.map(c=>[c.stock.id,mode(c.stock.mode),amount(c.verifiedTotalBuyerPriceCents),String(c.verifiedPayloadKg??"No disponible")+(c.verifiedPayloadKg===null?"":" kg")]))+
 table("Coincidencias según requisitos",["Referencia","Precio total supuesto","Margen de presupuesto"],m.matches.map(x=>[x.stockId,euro(x.buyerPriceCents),euro(x.budgetHeadroomCents)]))+'</section>'+
 '<section aria-labelledby="sale"><h2 id="sale">D · Propuestas de cierre</h2><p class="muted">Dos cierres hipotéticos independientes del inventario mostrado. Importes tributarios supuestos como entradas del ejemplo, no determinación fiscal. Sin ventas ni cobros reales.</p>'+
 table("Resultado ilustrativo de cierre",["Modalidad","Ingreso empresarial sin IVA","Contribución estimada","Pendiente de cobro"],d.sales.map((s,n)=>[n===0?"Propio":"Intermediación",euro(s.companyRevenueCents),euro(s.estimatedContributionCents),euro(s.receivable.outstandingCents)]))+
 '<p class="muted">La comisión no es el precio del vehículo de terceros. La contribución no es beneficio neto fiscal. Ninguna propuesta modifica el stock ni genera facturas o pagos.</p><a href="/finanzas">Consultar ejemplos financieros independientes</a></section>';
}
function agendaView(){
 const d=demoAgenda();
 const reasons:Record<string,string>={"resource-conflict":"Conflicto de recurso o margen insuficiente","availability-unknown":"Disponibilidad desconocida","snapshot-stale":"Datos de disponibilidad antiguos","coverage-incomplete":"Cobertura insuficiente"};
 const label=(key:string)=>reasons[key]??"Requiere revisión ("+key+")";
 return '<p class="intro">Planificación de transporte, compraventa y tareas empresariales. Demostración sin conexión a Google Calendar ni disponibilidad real.</p>'+
 '<section aria-labelledby="agenda-summary"><h2 id="agenda-summary">Resumen de planificación</h2><p class="muted">Simulación fija del 6 de diciembre de 2026 para el 10 de diciembre de 2026, zona Europe/Madrid. Las alternativas se evalúan por separado frente a una muestra de ocupación; no son una agenda confirmada ni se reservan entre sí.</p><div class="metrics">'+
 metric("Escenarios evaluados",String(d.scenarios.length),"Alternativas independientes")+metric("Elegibles para revisión",String(d.eligibleCount),"No equivale a disponibilidad real")+metric("Bloqueados",String(d.blockedCount),"No se permite continuar en el ejemplo")+metric("Margen mínimo",String(d.minimumGapMinutes)+" min","Antes y después de cada actividad")+'</div></section>'+
 '<section aria-labelledby="agenda-busy"><h2 id="agenda-busy">Ocupación ficticia de referencia</h2><p class="muted">Intervalos UTC de la muestra. Las propuestas de abajo muestran hora local de Madrid con su desplazamiento UTC.</p>'+
 table("Recursos ocupados en el ejemplo",["Referencia","Recurso","Inicio UTC","Fin UTC"],d.snapshot.busy.map(b=>[b.id,b.resource==="operator"?"Conductor / gestor":"Vehículo "+b.vehicleId,b.startUtc,b.endUtc]))+'</section>'+
 '<section aria-labelledby="agenda-proposals"><h2 id="agenda-proposals">Propuestas de planificación</h2>'+
 table("Evaluación independiente de propuestas",["Actividad","Inicio local","Fin local","Duración","Resultado","Motivos"],d.scenarios.map(s=>[s.label,s.result.startLocal,s.result.endLocal,String(s.result.durationMinutes)+" min",s.result.eligibleForLocalReview?"Elegible para revisión":"Bloqueado",s.result.blockers.map(label).join(" · ")||"Sin bloqueos en la muestra"]))+
 '<p class="muted">El cálculo utiliza tiempos UTC y visualiza Europe/Madrid, incluyendo el desplazamiento horario. No se ha consultado ningún calendario real; no hay eventos, reservas ni notificaciones creados. La disponibilidad real y los vencimientos requieren revisión independiente.</p><a href="/flota">Consultar flota y mantenimiento</a> · <a href="/transportes">Consultar planificación de transporte</a></section>';
}
function reviewsView(){
 const d=demoReviews(),p=d.pending;
 const states:Record<string,string>={"acknowledged":"Acuse recibido, sin verificación","uncertain":"Resultado incierto","verified-in-lab":"Verificado solo en laboratorio","unchanged-in-lab":"Sin cambio en laboratorio","conflict-in-lab":"Conflicto en laboratorio"};
 return '<p class="intro">Centro de control de propuestas, revisión humana y comprobación posterior. Ejemplos ficticios; no es una superficie de aprobación autenticada.</p>'+
 '<section aria-labelledby="review-summary"><h2 id="review-summary">A · Propuesta de cambio en CRM</h2><p class="muted">Solicitud de ejemplo '+e(p.requestId)+'; ventana fija de 15 minutos. Fechas UTC históricas de la muestra, no solicitudes vigentes.</p><div class="metrics">'+
 metric("Estado inicial","Pendiente de revisión","No ejecutable")+metric("Aprobaciones reales","0","No hay autenticación activa en esta vista")+metric("Operaciones reales","0","No se modifica el CRM")+'</div>'+
 table("Cambios propuestos",["Campo","Antes","Después"],p.diff.map(x=>[x.field,x.before,x.after]))+
 table("Metadatos de la muestra",["Concepto","Valor"],[["Creada (UTC)",p.createdAt],["Caducidad (UTC)",p.expiresAt],["Huella de revisión",p.reviewFingerprint]])+
 table("Decisiones alternativas de laboratorio",["Observación","Resultado","Autorización real"],[["Aceptar para revisión",d.reviewed.status==="reviewed-in-lab"?"Revisado en laboratorio":"Requiere revisión","No concedida"],["Rechazar",d.rejected.status==="rejected-in-lab"?"Rechazado en laboratorio":"Requiere revisión","No concedida"]])+
 '<p class="muted">La huella identifica el contenido de la propuesta; no acredita identidad ni consentimiento. Las observaciones son independientes y ficticias.</p></section>'+
 '<section aria-labelledby="external-review"><h2 id="external-review">B · Propuestas para integraciones</h2>'+
 table("Controles previos de ejemplo",["Tipo","Resultado local","Acción externa"],[["Correo comercial",d.mail.eligibleForLocalReview?"Elegible para revisión":"Bloqueado","No enviado"],["Correo con exclusión desconocida",d.blockedMail.eligibleForLocalReview?"Elegible para revisión":"Bloqueado","No enviado"],["Agenda de transporte",d.calendar.eligibleForLocalReview?"Elegible para revisión":"Bloqueado","Evento no creado"]])+
 '<p class="muted">Mail Manager y Google Calendar no están conectados a esta demostración. Ninguna propuesta puede aprobarse ni enviarse aquí.</p></section>'+
 '<section aria-labelledby="audit"><h2 id="audit">C · Auditoría y reconciliación</h2><p class="muted">Cinco diarios sintéticos independientes, generados en memoria. Un acuse no demuestra que se haya realizado una operación. La verificación compara una lectura simulada con el estado previsto o anterior.</p>'+
 table("Resultados de reconciliación ficticia",["Escenario","Estado","Observaciones","Revisión manual","Reintento"],d.audits.map(x=>[x.label,states[x.result.state]??x.result.state,String(x.result.eventCount),x.result.requiresManualReview?"Requerida":"No requerida en laboratorio",x.result.retryAllowed?"Permitido":"Bloqueado"]))+
 '<p class="muted">No hay diario persistente de operaciones reales en esta vista. No se permite ejecutar, reintentar ni aprobar cambios desde el área pública.</p><a href="/clientes">Consultar clientes ficticios</a> · <a href="/agenda">Consultar propuestas de agenda</a></section>';
}
function content(path:DemoPath){
 if(path==="/")return overview();
 if(path==="/transportes")return transportView();
 if(path==="/flota")return fleetView();
 if(path==="/finanzas")return financeView();
 if(path==="/clientes")return clientsView();
 if(path==="/oportunidades")return opportunitiesView();
 if(path==="/inventario")return inventoryView();
 if(path==="/agenda")return agendaView();
 if(path==="/revisiones")return reviewsView();
 return '<p class="intro">'+e(descriptions[path]??"")+'</p><section class="notice" aria-labelledby="unavailable"><h2 id="unavailable">Módulo aún no conectado</h2><p>El núcleo de negocio está desarrollado en laboratorio. Esta vista no dispone de datos reales ni acciones habilitadas.</p><a href="/">Volver al resumen</a></section>';
}
export function renderDemoDashboard(path:DemoPath,publication:"local"|"public-demo"="local"){
 const environment=publication==="public-demo"?"Demostración pública · solo lectura":"Entorno local · solo lectura";
 const active=sections.find(s=>s.path===path);if(!active)throw new RangeError("unknown demo page");
 const groups=[...new Set(sections.map(s=>s.group))];
 const area={"Dirección":"executive","Comercial":"commercial","Operaciones":"operations","Automoción":"automotive","Control":"control"}[active.group];
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+e(active.name)+' · Mobility Manager (demo)</title><link rel="stylesheet" href="/dashboard.css">'+(path==="/transportes"?'<script type="module" src="/transport-calculator.js"></script>':"")+'</head><body data-area="'+area+'">'+
 '<a class="skip" href="#main">Saltar al contenido</a><div class="layout"><aside class="sidebar"><a class="brand" href="/"><span class="monogram" aria-hidden="true">M</span><span>Kairoseth<strong>Mobility Manager</strong></span></a><nav aria-label="Navegación principal">'+groups.map(g=>'<div class="nav-group"><p>'+e(g)+'</p>'+sections.filter(s=>s.group===g).map(s=>'<a href="'+s.path+'"'+(s.path===path?' aria-current="page"':'')+'><span aria-hidden="true">'+s.mark+'</span>'+e(s.name)+'</a>').join("")+'</div>').join("")+'</nav><p class="side-note">'+e(environment)+'</p></aside>'+
 '<main id="main" tabindex="-1"><header class="top"><div><p class="eyebrow">GESTIÓN EMPRESARIAL · '+e(active.group)+'</p><h1>'+e(active.name)+'</h1><p class="page-description">'+e(descriptions[path])+'</p></div><span class="mode">Demostración · Solo lectura</span></header><p class="source" role="status">Datos sintéticos · Sin conexión al CRM real · Sin operaciones externas</p>'+content(path)+'<footer>Kairoseth Mobility Manager · Entorno de demostración</footer></main></div></body></html>';
}
export const dashboardCss=String.raw`
:root{color-scheme:light;--ink:#14243b;--muted:#526278;--line:#dce4ec;--paper:#f5f7fa;--teal:#075b66;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:16px}
*{box-sizing:border-box}body{margin:0;color:var(--ink);background:var(--paper);line-height:1.55}a{color:#075b66;text-underline-offset:.2em}a:focus-visible,[tabindex]:focus-visible{outline:3px solid #b45309;outline-offset:3px}.skip{position:absolute;left:1rem;top:-8rem;padding:.75rem;background:white;z-index:5}.skip:focus{top:1rem}.layout{display:grid;grid-template-columns:16.5rem minmax(0,1fr);min-height:100vh}.sidebar{background:#14243b;color:white;padding:1.5rem 1rem}.brand{display:flex;align-items:center;gap:.8rem;color:white;text-decoration:none;font-size:.8rem;padding:.4rem .3rem 1.4rem}.brand strong{display:block;font-size:1.05rem}.monogram{background:#075b66;border:1px solid #70b1ba;border-radius:.7rem;display:grid;place-items:center;width:2.6rem;height:2.6rem;font-weight:800;font-size:1.25rem}.nav-group{margin:1rem 0}.nav-group p,.side-note{margin:.5rem .7rem;font-size:.77rem;letter-spacing:.04em;color:#c2d0e0}.nav-group a{display:flex;align-items:center;min-height:44px;gap:.7rem;padding:.55rem .7rem;color:#f2f6fc;text-decoration:none;border:1px solid transparent;border-radius:.5rem}.nav-group a span{font-size:.73rem;color:#b9ccdf}.nav-group a:hover{background:#263b55}.nav-group a[aria-current=page]{background:#345685;border-color:#94afce;font-weight:700}.sidebar a:focus-visible{outline-color:#facc15}main{min-width:0;padding:clamp(1rem,3vw,2.7rem);max-width:100rem;width:100%;margin:auto;align-self:start}.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap}.eyebrow{font-size:.75rem;font-weight:700;letter-spacing:.12em;color:var(--muted);margin:0}h1{font-size:clamp(1.7rem,3vw,2.5rem);line-height:1.2;margin:.3rem 0}.mode{font-size:.85rem;font-weight:700;padding:.4rem .8rem;border:1px solid #98a7b9;background:white;border-radius:999px}.source{font-size:.85rem;color:#35465c;border-left:3px solid #345685;background:#e8eef5;padding:.65rem .9rem;margin:1.2rem 0}.intro{font-size:1.05rem;color:var(--muted)}h2{font-size:1.2rem;margin:1.8rem 0 .8rem}h3{font-size:1rem;margin:0}.metrics,.business{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))}.metric,.line,.notice,.table-wrap{background:white;border:1px solid var(--line);border-radius:.85rem;padding:1.2rem;box-shadow:0 2px 6px #14243b08}.metric .metric-label{color:var(--muted);font-size:.88rem;font-weight:650}.metric strong{display:block;font-size:clamp(1.4rem,2.2vw,2rem);font-variant-numeric:tabular-nums;margin:.45rem 0;overflow-wrap:anywhere}.metric p{font-size:.82rem;margin:0;color:var(--muted)}.business{grid-template-columns:repeat(2,minmax(0,1fr))}.line{border-top:4px solid var(--teal)}.line-1{border-top-color:#754526}.line dl{margin:1rem 0}.line dl div{display:flex;justify-content:space-between;gap:.5rem;padding:.4rem 0;border-bottom:1px solid var(--line)}.line dt{color:var(--muted)}.line dd{font-weight:650;margin:0;text-align:right}.line a,.notice a{display:inline-block;padding:.45rem 0;min-height:44px;font-weight:650}.notice{margin-top:1.5rem}.notice h2{margin:0}.notice p{color:var(--muted)}.table-wrap{overflow:auto;margin-top:1.5rem}table{width:100%;border-collapse:collapse;min-width:35rem;text-align:left}caption{text-align:left;font-weight:700;font-size:1.1rem;padding:0 0 .75rem}th,td{padding:.75rem;border-bottom:1px solid var(--line);vertical-align:top}thead{background:#edf2f7}tbody th{font-weight:600}footer{margin-top:2rem;color:var(--muted);font-size:.82rem}@media(max-width:820px){.layout{grid-template-columns:minmax(0,1fr)}.sidebar{padding:1rem}.brand{padding-bottom:.5rem}nav{display:flex;flex-wrap:wrap;gap:.4rem 1rem}.nav-group{margin:0;flex:1 1 9rem}.side-note{margin-top:1rem}.business{grid-template-columns:1fr}}.section-heading{display:flex;align-items:baseline;justify-content:space-between;gap:.75rem;flex-wrap:wrap}.tag{font-size:.78rem;color:#35465c;border:1px solid #b5c3d1;border-radius:999px;padding:.25rem .65rem;background:white}.muted{color:var(--muted);font-size:.9rem}.hero-value{font-size:clamp(1.7rem,3vw,2.4rem);font-weight:750;margin:.65rem 0 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.liquidity{border-top-color:#4c466f}.line summary{cursor:pointer;min-height:44px;padding:.3rem 0;overflow-wrap:anywhere}.line summary .muted{display:block;margin-left:1rem}.line summary:focus-visible{outline:3px solid #b45309;outline-offset:3px}.linked-list{padding-left:1.3rem}.linked-list li{margin:.5rem 0;overflow-wrap:anywhere}.record-list article{margin-top:.75rem}.record-list article:target,details:target{outline:3px solid #075b66;outline-offset:3px}.notice summary{cursor:pointer;min-height:44px;padding:.3rem 0}.notice summary:focus-visible{outline:3px solid #b45309;outline-offset:3px}.calc-fields,.calc-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:1rem}.calc-fields label{display:flex;flex-direction:column;gap:.35rem;font-weight:600;font-size:.88rem}.calc-fields input{min-width:0;width:100%;min-height:44px;font:inherit;color:var(--ink);border:1px solid #8797aa;border-radius:.5rem;padding:.5rem .65rem;background:white}.calc-fields input:focus-visible,button:focus-visible{outline:3px solid #b45309;outline-offset:3px}fieldset{min-width:0;border:1px solid var(--line);border-radius:.5rem;padding:1rem;margin:1rem 0}legend{font-weight:650}#calculator-run{background:#075b66;color:white;border:1px solid #075b66;border-radius:.5rem;min-height:44px;padding:.65rem 1rem;font:inherit;font-weight:700;cursor:pointer}#calculator-run:disabled{background:#526278;cursor:default}.calc-results div{padding:.75rem;border:1px solid var(--line);border-radius:.5rem}.calc-results dt{font-size:.85rem;color:var(--muted)}.calc-results dd{margin:.25rem 0 0;font-weight:700;overflow-wrap:anywhere}[hidden]{display:none!important}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
/* 09J.1: shared presentation only. No new assets, network or executable controls. */
:root{--surface:#fff;--accent:#14243b;--space:clamp(.85rem,1.5vw,1.25rem);--line:#d5dfe9;--paper:#f2f5f9}
body[data-area="commercial"]{--accent:#345685}
body[data-area="operations"]{--accent:#075b66}
body[data-area="automotive"]{--accent:#754526}
body[data-area="control"]{--accent:#4c466f}
body{overflow-wrap:break-word}
.top{align-items:flex-start;border-bottom:1px solid var(--line);padding-bottom:1.15rem}
.top>div{min-width:0;flex:1 1 19rem}
.eyebrow{color:var(--accent)}
.page-description{color:var(--muted);font-size:.94rem;margin:.5rem 0 0;max-width:65ch}
.mode{flex:0 1 auto;color:var(--ink);border-color:#8797aa}
.source{border-left-color:var(--accent);border-radius:.3rem}
.intro{max-width:85ch}
main>section+section{margin-top:2rem}
main>section>h2{border-bottom:1px solid var(--line);padding-bottom:.55rem}
.metrics,.business{gap:var(--space);margin-block:1rem}
.metric,.line,.notice,.table-wrap{min-width:0;padding:var(--space);box-shadow:0 2px 8px #14243b0c}
.metric{border-top:3px solid var(--accent)}
.metric .metric-label{font-size:.9rem;line-height:1.4}
.metric p{font-size:.86rem}
.line dl div{flex-wrap:wrap}
.line dd{min-width:0;overflow-wrap:anywhere}
.table-wrap{max-width:100%;margin-block:1rem;scrollbar-color:#8797aa #edf2f7;scrollbar-width:auto}
table{font-variant-numeric:tabular-nums}
th,td{overflow-wrap:anywhere}
tbody tr:nth-child(even){background:#f7f9fc}
tbody tr:last-child>*{border-bottom:0}
caption{font-size:1rem}
main a:focus-visible,main [tabindex]:focus-visible,main summary:focus-visible,main button:focus-visible,main input:focus-visible{outline:3px solid #92520b;outline-offset:3px}
.sidebar a:focus-visible{outline:3px solid #facc15;outline-offset:3px}
.skip{z-index:10}
footer{padding-top:1rem;border-top:1px solid var(--line)}
@media(min-width:821px){
 .sidebar{position:sticky;top:0;align-self:start;min-height:100vh;max-height:100vh;overflow-y:auto}
 main{padding-block:clamp(1.5rem,3vw,2.7rem)}
}
@media(max-width:820px){
 .sidebar nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:.5rem}
 .nav-group{min-width:0}
 .nav-group a{gap:.4rem;padding:.45rem}
 .nav-group a span{flex:none}
 .brand strong{overflow-wrap:anywhere}
 .table-wrap{padding:.75rem}
 table{min-width:32rem}
 th,td{padding:.65rem}
}
@media(max-width:420px){
 main{padding:.85rem}
 .sidebar{padding:.75rem}
 .sidebar nav{grid-template-columns:repeat(2,minmax(0,1fr))}
 .nav-group a{font-size:.85rem}
 .nav-group a span{display:none}
 .nav-group p,.side-note{margin-inline:.25rem}
 .mode{font-size:.8rem}
 .metrics{grid-template-columns:minmax(0,1fr)}
 .line dl div{display:block}
 .line dd{text-align:left}
}
@media(forced-colors:active){
 .metric,.line,.notice,.table-wrap,.mode,.source{border:1px solid CanvasText}
 .nav-group a[aria-current=page]{border:2px solid Highlight}
 :focus-visible{outline:3px solid Highlight!important}
}
`;
