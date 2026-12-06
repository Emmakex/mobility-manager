// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Browser-only planning inputs. Shared domain engine; no storage or network.
import {draftTransportQuote} from "../domain/transport-commercial-quote.ts";
export const calculatorFields=[
 {key:"loaded",label:"Kilómetros con carga",value:"60",scale:1000,max:10000},
 {key:"empty",label:"Kilómetros en vacío",value:"40",scale:1000,max:10000},
 {key:"driving",label:"Conducción (min)",value:"120",scale:1,max:100000},
 {key:"service",label:"Carga, espera y descarga (min)",value:"60",scale:1,max:100000},
 {key:"consumption",label:"Consumo (L/100 km)",value:"8,5",scale:10,max:100},
 {key:"fuel",label:"Combustible (€/L)",value:"1,60",scale:100,max:100},
 {key:"maintenance",label:"Mantenimiento (€/km)",value:"0,08",scale:100,max:100},
 {key:"replacement",label:"Sustitución (€/km)",value:"0,10",scale:100,max:100},
 {key:"tolls",label:"Peajes y aparcamiento (€)",value:"5",scale:100,max:1000000},
 {key:"other",label:"Otros costes directos (€)",value:"0",scale:100,max:1000000},
 {key:"fixed",label:"Costes fijos mensuales (€)",value:"500",scale:100,max:1000000},
 {key:"productive",label:"Minutos productivos al mes",value:"9600",scale:1,max:44640},
 {key:"owner",label:"Valor del tiempo propio (€/h)",value:"18",scale:100,max:1000000},
 {key:"list",label:"Precio de lista sin IVA (€)",value:"150",scale:100,max:1000000},
 {key:"discount",label:"Descuento (%)",value:"10",scale:100,max:100},
 {key:"minimum",label:"Margen mínimo (%)",value:"10",scale:100,max:90},
 {key:"target",label:"Margen objetivo (%)",value:"20",scale:100,max:90},
 {key:"vat",label:"IVA supuesto (%)",value:"21",scale:100,max:100},
] as const;
type Field=typeof calculatorFields[number];
export type CalculatorValues=Record<Field["key"],string>;
export function calculatorDefaults():CalculatorValues{
 return Object.fromEntries(calculatorFields.map(f=>[f.key,f.value])) as CalculatorValues;
}
function scaled(value:string,f:Field){
 // Exact decimal conversion. No grouping, scientific notation, signed or excess precision.
 const digits=String(f.scale).length-1;
 if(typeof value!=="string"||value.length>16||!/^\d+(?:[,.]\d+)?$/.test(value))throw new RangeError(f.label+": introduce un número válido.");
 const [whole,fraction=""]=value.split(/[,.]/);
 if(fraction.length>digits)throw new RangeError(f.label+": demasiados decimales.");
 const n=BigInt(whole)*BigInt(f.scale)+BigInt(fraction.padEnd(digits,"0")||"0");
 if(n>BigInt(f.max)*BigInt(f.scale))throw new RangeError(f.label+": fuera del intervalo permitido.");
 return Number(n);
}
export function calculateTransportInputs(values:CalculatorValues){
 const v=Object.fromEntries(calculatorFields.map(f=>[f.key,scaled(values[f.key],f)])) as Record<Field["key"],number>;
 if(v.productive===0)throw new RangeError("Los minutos productivos deben ser mayores que cero.");
 if(v.list===0)throw new RangeError("El precio de lista debe ser mayor que cero.");
 if(v.minimum>v.target)throw new RangeError("El margen mínimo no puede superar el objetivo.");
 if(v.driving+v.service===0)throw new RangeError("Introduce una duración positiva.");
 if(v.loaded+v.empty>10000000)throw new RangeError("La distancia total supera el límite.");
 if(v.driving+v.service>100000)throw new RangeError("La duración total supera el límite.");
 if(v.loaded+v.empty>0&&(v.driving===0||v.fuel===0||v.consumption===0))throw new RangeError("La distancia requiere conducción, consumo y precio de combustible positivos.");
 const quote=draftTransportQuote({operation:{loadedMetres:v.loaded,emptyMetres:v.empty,drivingMinutes:v.driving,serviceMinutes:v.service,
   fuelMlPerKm:v.consumption,fuelPriceCentsPerLitre:v.fuel,maintenanceCentsPerKm:v.maintenance,depreciationCentsPerKm:v.replacement,
   tollParkingCents:v.tolls,otherDirectCents:v.other,monthlyFixedCents:v.fixed,monthlyProductiveMinutes:v.productive,
   ownerHourlyCents:v.owner,targetMarginBps:v.target,proposedRevenueCents:v.list},
   listPriceCents:v.list,discountBps:v.discount,minimumMarginBps:v.minimum,vatRateBps:v.vat,issuedOn:"2026-12-06",validDays:1});
 return {quote,totalMetres:v.loaded+v.empty,durationMinutes:v.driving+v.service,
   exceedsMonthlyCapacity:v.driving+v.service>v.productive,executable:false as const};
}
function activateCalculator(){
 const root=document.getElementById("transport-calculator");
 if(!root)return;
 const button=root.querySelector<HTMLButtonElement>("#calculator-run");
 const output=root.querySelector<HTMLElement>("#calculator-result");
 const status=root.querySelector<HTMLElement>("#calculator-status");
 const inputs=calculatorFields.map(f=>({key:f.key,input:root.querySelector<HTMLInputElement>("#calc-"+f.key)}));
 if(!button||!output||!status||inputs.some(x=>!x.input))return;
 const format=new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"});
 const money=(c:number)=>format.format(c/100);
 const show=(key:string,value:string)=>{
   const node=output.querySelector<HTMLElement>('[data-result="'+key+'"]');
   if(node)node.textContent=value;
 };
 const clear=()=>{output.hidden=true;status.textContent="Datos modificados. Pulsa Calcular para actualizar.";};
 for(const x of inputs)x.input!.addEventListener("input",clear);
 button.addEventListener("click",()=>{
   output.hidden=true;
   try{
     const values=Object.fromEntries(inputs.map(x=>[x.key,x.input!.value])) as CalculatorValues;
     const r=calculateTransportInputs(values),q=r.quote;
     show("cost",money(q.internal.fullEconomicCostCents));show("floor",money(q.internal.minimumPriceCents));
     show("target",money(q.internal.targetPriceCents));show("net",money(q.amounts.netPriceCents));show("vat",money(q.amounts.vatCents));
     show("gross",money(q.amounts.grossPriceCents));show("profit",money(q.internal.economicProfitCents));
     show("distance",String(r.totalMetres/1000)+" km");show("duration",String(r.durationMinutes)+" min");
     const policies={"meets-target":"Cumple objetivo","below-target":"Revisar margen","below-minimum":"Por debajo del mínimo"};
     show("policy",policies[q.internal.pricingPolicy]+(r.exceedsMonthlyCapacity?" · Duración superior a la capacidad mensual.":""));
     output.hidden=false;status.textContent="Estimación actualizada. No es un presupuesto aprobado.";
   }catch(error){status.textContent=error instanceof RangeError?error.message:"No se puede calcular con estos valores. Revisa las hipótesis.";}
 });
 button.disabled=false;status.textContent="Calculadora preparada. Los valores no se guardan ni se envían.";
}
if(typeof document!=="undefined")activateCalculator();
