import {z} from "zod";
import type {Line,Page} from "./synthetic.ts";
import type {CrmReader} from "./reader.ts";
import {CrmReadError} from "./reader.ts";
import {clientGridReadUrl,validateClientGrid} from "./client-grid-validation.ts";
import {HEADERS,TAB_NAMES,RECORD_CAPACITY,MAX_GRID_ROWS,SOURCE_TABS,DASHBOARD_LABELS,FORMULA_COLUMNS,a1,lastColumn} from "./schema.ts";

const cell=z.union([z.string(),z.number().finite(),z.boolean(),z.null()]);
type Cell=z.infer<typeof cell>;
type Rows=Cell[][];
const metadataSchema=z.object({spreadsheetId:z.string(),properties:z.object({locale:z.string(),timeZone:z.string()}),sheets:z.array(z.object({properties:z.object({title:z.string(),sheetType:z.literal("GRID"),gridProperties:z.object({rowCount:z.number().int(),columnCount:z.number().int()})})}))});
const valuesSchema=z.object({spreadsheetId:z.string(),valueRanges:z.array(z.object({range:z.string(),majorDimension:z.literal("ROWS"),values:z.array(z.array(cell)).optional()}))});
const valueErrors=new Set(["#REF!","#DIV/0!","#VALUE!","#N/A","#NAME?","#NUM!","#NULL!","#ERROR!","#SPILL!"]);
const filled=(v:Cell|undefined)=>v!==undefined&&v!==null&&v!=="";
function fail(code:string):never {throw new CrmReadError(code);}
function exact(actual:readonly Cell[]|undefined,expected:readonly string[]) {
  if(!actual||actual.length!==expected.length||!expected.every((v,i)=>actual[i]===v))fail("SCHEMA_MISMATCH");
}
function text(v:Cell|undefined,required=false):string|null {
  if(!filled(v)){if(required)fail("MISSING_FIELD");return null;}
  if(typeof v!=="string"||v.length>300||valueErrors.has(v)||v.startsWith("=")||v.trim()==="")fail("INVALID_FIELD");
  return v;
}
function identifier(v:Cell|undefined):string {
  const s=text(v,true)!;if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(s))fail("INVALID_ID");return s;
}
function choice<T extends string>(v:Cell|undefined,allowed:readonly T[]):T {
  if(typeof v!=="string"||!allowed.includes(v as T))fail("INVALID_ENUM");return v as T;
}
function cents(v:Cell|undefined,nullable=false,negative=false,roundDerived=false):number|null {
  if(!filled(v)&&nullable)return null;
  if(typeof v!=="number"||!Number.isFinite(v)||(!negative&&v<0)||Math.abs(v)>1e12)fail("INVALID_AMOUNT");
  // Dashboard and business records use actual numeric cells, not locale-formatted text.
  const scaled=v*100,rounded=Math.sign(scaled)*Math.round(Math.abs(scaled)+1e-9);
  if(!Number.isSafeInteger(rounded)||(!roundDerived&&Math.abs(scaled-rounded)>0.0001))fail("INVALID_PRECISION");
  return rounded;
}
function count(v:Cell|undefined):number {
  if(typeof v!=="number"||!Number.isSafeInteger(v)||v<0)fail("INVALID_COUNT");return v;
}
function normalizedRange(v:string){
  const clean=v.replace(/'/g,"");
  return clean.replace(/!([A-Z]+[0-9]+):\1$/,"!$1");
}
function page<T>(items:readonly T[],p:Page,asOf:string) {
  if(!Number.isSafeInteger(p.offset)||p.offset<0||p.offset>10000||!Number.isSafeInteger(p.limit)||p.limit<1||p.limit>50)fail("INVALID_PAGE");
  const rows=items.slice(p.offset,p.offset+p.limit);
  return {source:"google-sheets",asOf,rows,total:items.length,nextOffset:p.offset+rows.length<items.length?p.offset+rows.length:null};
}
type Config={workbookId:string;token:()=>Promise<string>;fetcher?:typeof fetch};
export class GoogleSheetsReader implements CrmReader {
  private readonly config:Config;
  constructor(config:Config) {
    if(!/^[A-Za-z0-9_-]{20,150}$/.test(config.workbookId))fail("INVALID_CONFIGURATION");
    this.config={...config};
  }
  private async get(path:""|"/values:batchGet",params:URLSearchParams):Promise<unknown> {
    const url=new URL("https://sheets.googleapis.com/v4/spreadsheets/"+this.config.workbookId+path);
    url.search=params.toString();
    try {
      const token=await this.config.token();
      if(typeof token!=="string"||!/^[A-Za-z0-9._~+\/-]{20,8192}={0,2}$/.test(token))fail("INVALID_CREDENTIAL");
      const res=await (this.config.fetcher??fetch)(url,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
      if(!res.ok){
        // Safe operational diagnostics: numeric HTTP status and fixed operation only.
        const status=res.status;
        await res.body?.cancel().catch(()=>{});
        throw new CrmReadError(status===401||status===403?"ACCESS_DENIED":status===429?"RATE_LIMITED":status===400?"INVALID_PROVIDER_REQUEST":status===404?"WORKBOOK_NOT_FOUND":"PROVIDER_UNAVAILABLE",
          {operation:path===""?"metadata":params.get("valueRenderOption")==="FORMULA"?"formulas":"values",httpStatus:status});
      }
      // A hard upper bound; cancel rather than retaining unbounded response data.
      if(!res.body)fail("INVALID_RESPONSE");
      const reader=res.body.getReader(), chunks:Uint8Array[]=[];let total=0;
      try {while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4_000_000){await reader.cancel();fail("RESPONSE_TOO_LARGE");}chunks.push(value);}} finally {reader.releaseLock();}
      const all=new Uint8Array(total);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
      return JSON.parse(new TextDecoder().decode(all));
    } catch(e) {
      if(e instanceof CrmReadError)throw e;
      const operation=path===""?"metadata":params.get("valueRenderOption")==="FORMULA"?"formulas":"values";
      if(e instanceof SyntaxError)throw new CrmReadError("INVALID_RESPONSE",{operation});
      const cause=(e as {cause?:{code?:unknown}}|null)?.cause?.code;
      const allowed=["ENOTFOUND","EAI_AGAIN","ECONNREFUSED","ECONNRESET","ETIMEDOUT","UND_ERR_CONNECT_TIMEOUT","UND_ERR_HEADERS_TIMEOUT","UND_ERR_SOCKET","CERT_HAS_EXPIRED","UNABLE_TO_VERIFY_LEAF_SIGNATURE","SELF_SIGNED_CERT_IN_CHAIN"];
      const networkCode=typeof cause==="string"&&allowed.includes(cause)?cause:undefined;
      const timedOut=e instanceof Error&&(e.name==="TimeoutError"||e.name==="AbortError");
      throw new CrmReadError(timedOut?"PROVIDER_TIMEOUT":"PROVIDER_UNAVAILABLE",{operation,...(networkCode?{networkCode}:{})});
    }
  }
  private async metadata(){
    const raw=await this.get("",new URLSearchParams({fields:"spreadsheetId,properties(locale,timeZone),sheets(properties(title,sheetType,gridProperties(rowCount,columnCount)))"}));
    const checked=metadataSchema.safeParse(raw);
    if(!checked.success)fail("INVALID_RESPONSE");
    const m=checked.data;
    if(m.spreadsheetId!==this.config.workbookId||m.properties.locale!=="es_ES"||m.properties.timeZone!=="Europe/Madrid")fail("SCHEMA_MISMATCH");
    const map=new Map(m.sheets.map(s=>[s.properties.title,s.properties.gridProperties]));
    if(map.size!==TAB_NAMES.length||m.sheets.length!==TAB_NAMES.length||TAB_NAMES.some(t=>!map.has(t)))fail("SCHEMA_MISMATCH");
    for(const t of TAB_NAMES){const g=map.get(t)!;if(g.rowCount< (t==="Inicio"||t==="Rentabilidad"?16:301)||g.columnCount<(HEADERS[t]?.length??4))fail("SCHEMA_MISMATCH");}
    for(const t of SOURCE_TABS)if(map.get(t)!.rowCount>MAX_GRID_ROWS)fail("CAPACITY_REVIEW_REQUIRED");
    return map;
  }
  private async values(ranges:string[],render:"UNFORMATTED_VALUE"|"FORMULA"="UNFORMATTED_VALUE"):Promise<Rows[]> {
    const params=new URLSearchParams({majorDimension:"ROWS",valueRenderOption:render,dateTimeRenderOption:"SERIAL_NUMBER"});
    for(const r of ranges)params.append("ranges",r);
    const checked=valuesSchema.safeParse(await this.get("/values:batchGet",params));
    if(!checked.success||checked.data.spreadsheetId!==this.config.workbookId||checked.data.valueRanges.length!==ranges.length)fail("INVALID_RESPONSE");
    return checked.data.valueRanges.map((r,i)=>{
      if(normalizedRange(r.range)!==normalizedRange(ranges[i]))fail("RANGE_MISMATCH");
      return r.values??[];
    });
  }
  private records(tab:string,rows:Rows):Record<string,Cell|undefined>[] {
    const headers=HEADERS[tab]; exact(rows[0],headers);
    const ids=new Set<string>(),out:Record<string,Cell|undefined>[]=[];
    for(let i=1;i<rows.length;i++){
      const row=rows[i];if(!row.some(filled))continue;
      if(i>RECORD_CAPACITY)fail("CAPACITY_REVIEW_REQUIRED");
      if(row.length>headers.length)fail("SCHEMA_MISMATCH");
      if(row.some(v=>typeof v==="string"&&valueErrors.has(v)))fail("FORMULA_ERROR");
      const id=identifier(row[0]);if(ids.has(id))fail("DUPLICATE_ID");ids.add(id);
      out.push(Object.fromEntries(headers.map((h,j)=>[h,row[j]])));
    }
    return out;
  }
  private async snapshot(){
    const grids=await this.metadata();
    const ranges=Object.entries(HEADERS).map(([t,h])=>a1(t,"A1:"+lastColumn(h.length)+(SOURCE_TABS.includes(t as typeof SOURCE_TABS[number])?grids.get(t)!.rowCount:t==="Rentabilidad"?5:1)));
    ranges.push(a1("Dashboard","A3:D12"),a1("Inicio","A1:B1"));
    const data=await this.values(ranges);
    const table=new Map(Object.keys(HEADERS).map((t,i)=>[t,data[i]]));
    for(const [t,h] of Object.entries(HEADERS))exact(table.get(t)?.[0],h);
    const dash=data[data.length-2];exact(dash[0],["Indicador","Transportes","Automoción","Total"]);
    if(dash.length!==10||DASHBOARD_LABELS.some((label,i)=>dash[i+1]?.[0]!==label))fail("SCHEMA_MISMATCH");
    if(data[data.length-1]?.[0]?.[0]!=="REGLA OPERATIVA")fail("SCHEMA_MISMATCH");
    const customers=this.records("Clientes",table.get("Clientes")!).map(r=>({id:identifier(r["ID cliente"]),name:text(r["Nombre o empresa"],true)!,line:choice(r["Línea"],["Transportes","Automoción","Ambas"] as const),state:choice(r["Estado"],["Identificado","Cualificado","Activo","Inactivo"] as const)}));
    const customerIds=new Set(customers.map(c=>c.id));
    const opportunities=this.records("Oportunidades",table.get("Oportunidades")!).map(r=>{
      const clientId=identifier(r["ID cliente"]);if(!customerIds.has(clientId))fail("ORPHAN_REFERENCE");
      return {id:identifier(r["ID oportunidad"]),clientId,line:choice(r["Línea"],["Transportes","Automoción"] as const),stage:choice(r["Etapa"],["Identificada","Cualificada","Contactada","Negociación","Propuesta","Ganada","Perdida"] as const),expectedCents:cents(r["Importe previsto €"],true)};
    });
    const inventory=this.records("Vehículos en venta",table.get("Vehículos en venta")!).map(r=>({id:identifier(r["ID stock"]),kind:choice(r["Tipo"],["Furgoneta","Turismo","Otro"] as const),state:choice(r["Estado"],["En evaluación","Disponible","Reservado","Vendido","Retirado"] as const),askingCents:cents(r["Precio objetivo €"],true)}));
    for(const t of ["Operaciones","Compraventas","Facturación y gastos"])this.records(t,table.get(t)!);
    const fin=table.get("Rentabilidad")!;
    if(fin.length!==5||["Transportes","Automoción","Común","TOTAL"].some((v,i)=>fin[i+1]?.[0]!==v))fail("SCHEMA_MISMATCH");
    const financial=fin.slice(1).map(r=>({line:r[0],revenueCents:cents(r[1],false,true),directCostCents:cents(r[2],false,true),directMarginCents:cents(r[3],false,true),overheadCents:cents(r[4],false,true),operatingEstimateCents:cents(r[5],false,true)}));
    const metrics=dash.slice(1).map((r,i)=>({label:r[0],transport:i===0||i===1||i===7?count(r[1]):cents(r[1],false,true,i===2),automotive:i===0||i===1||i===7?count(r[2]):cents(r[2],i===8,true,i===2),total:i===0||i===1||i===7?count(r[3]):cents(r[3],false,true,i===2)}));
    const formulas=Object.entries(FORMULA_COLUMNS).flatMap(([t,cols])=>cols.flatMap(c=>[a1(t,c+"2:"+c+"2"),a1(t,c+"301:"+c+"301")]));
    const cells=await this.values(formulas,"FORMULA");
    if(cells.some(r=>typeof r[0]?.[0]!=="string"||!r[0][0].startsWith("=")))fail("FORMULA_MISSING");
    // Sentinels detect missing formulas, not every possible manipulation. No atomic multi-request snapshot.
    return {asOf:new Date().toISOString(),customers,opportunities,inventory,metrics,financial};
  }
  async dashboard(){const s=await this.snapshot();return {source:"google-sheets",asOf:s.asOf,actualResultsAvailable:true,currency:"EUR",taxBasis:"net-of-VAT",metrics:s.metrics,financial:s.financial,inventoryCount:s.inventory.length,capacityPerTab:RECORD_CAPACITY,warnings:["Only formula sentinel presence checked","Snapshot spans multiple requests; concurrent edits may affect consistency","Operating result excludes tax, depreciation and owner remuneration"]};}
  // Internal read-only preflight, intentionally absent from CrmReader and MCP.
  async validatedClientGrid(){
    const url=clientGridReadUrl(this.config.workbookId);
    const raw=await this.get("",url.searchParams);
    try{return validateClientGrid(raw,this.config.workbookId,new Date().toISOString());}
    catch(e){
      // Only fixed validator codes; never propagate Zod issues, values or provider bodies.
      const codes=new Set(["CLIENT_GRID_RESPONSE","CLIENT_WORKBOOK_MISMATCH","CLIENT_GRID_VALIDATION","CLIENT_GRID_EFFECTIVE_MISMATCH","CLIENT_GRID_FORMULA","CLIENT_GRID_HEADER","CLIENT_GRID_SCHEMA","CLIENT_GRID_CAPACITY","CLIENT_GRID_DUPLICATE_ID"]);
      throw new CrmReadError(e instanceof Error&&codes.has(e.message)?e.message:"CLIENT_GRID_VALIDATION_FAILED");
    }
  }
  // Internal planning snapshot only; no new public tool or fields.
  async clientOperationSnapshot(){const s=await this.snapshot();return {source:"google-sheets" as const,asOf:s.asOf,rows:s.customers};}
  async listClients(p:Page,line?:Line){const s=await this.snapshot();return page(s.customers.filter(c=>!line||c.line===line||c.line==="Ambas"),p,s.asOf);}
  async listOpportunities(p:Page,line?:Line){const s=await this.snapshot();return page(s.opportunities.filter(c=>!line||c.line===line),p,s.asOf);}
  async listInventory(p:Page,kind?:"Furgoneta"|"Turismo"){const s=await this.snapshot();return page(s.inventory.filter(c=>!kind||c.kind===kind),p,s.asOf);}
}
