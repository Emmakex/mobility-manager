// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local web access laboratory. Never mount on public demo routes before deployment approval.
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {WebAccessPolicy,WEB_ORIGIN,WEB_MODULES,type WebModule,type WebPrincipal} from "../auth/web-access.ts";
import {WebSessions} from "../auth/web-sessions.ts";
import type {CrmReader} from "../crm/reader.ts";
import {parseDashboard} from "../crm/dashboard-ipc.ts";
import {parseRecordPage} from "../crm/record-ipc.ts";
const HOST=new URL(WEB_ORIGIN).host,LOGIN="__Host-mobility-login",SESSION="__Host-mobility-session";
const labels:Record<WebModule,string>={dashboard:"Dashboard",clients:"Clientes",opportunities:"Oportunidades",inventory:"Inventario",finance:"Finanzas",users:"Usuarios"};
const escape=(s:unknown)=>String(s??"—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const euros=(v:number|null)=>v===null?"—":new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(v/100);
const cookie=(key:string,value:string,age:number,lax=false)=>key+"="+value+"; Path=/; Secure; HttpOnly; SameSite="+(lax?"Lax":"Strict")+"; Max-Age="+age;
function readCookie(req:IncomingMessage,key:string){
 const parts=(req.headers.cookie??"").split(";").map(s=>s.trim()).filter(s=>s.startsWith(key+"="));
 return parts.length===1?parts[0].slice(key.length+1):undefined;
}
function send(res:ServerResponse,status:number,body:string,headers:Record<string,string|string[]>={}){
 if(res.destroyed||res.writableEnded)return;
 res.writeHead(status,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff","x-frame-options":"DENY","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",...headers});
 res.end(body);
}
function page(title:string,body:string,nav=""){
 return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(title)+' | Mobility Manager</title><style>body{font:1rem/1.5 system-ui,sans-serif;margin:0;color:#142235;background:#f5f7fa}header{background:#142235;color:white;padding:1rem}main{max-width:72rem;margin:auto;padding:1.5rem}nav{display:flex;flex-wrap:wrap;gap:1rem;margin:1rem 0}article{background:white;border:1px solid #d5dde5;border-radius:12px;padding:1.25rem;margin:1rem 0;overflow:auto}table{border-collapse:collapse;width:100%}td,th{padding:.75rem;text-align:left;border-bottom:1px solid #d5dde5}a{color:#145c69}a:focus-visible,button:focus-visible{outline:3px solid #1460a2;outline-offset:3px}button{font:inherit;padding:.5rem 1rem}header a{color:white}</style><header><strong>Mobility Manager</strong> · Área privada</header><main>'+nav+'<h1>'+escape(title)+'</h1>'+body+'</main></html>';
}
function table(headers:string[],rows:unknown[][]){
 return '<article><table><thead><tr>'+headers.map(h=>'<th scope="col">'+escape(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>"<tr>"+r.map(v=>"<td>"+escape(v)+"</td>").join("")+"</tr>").join("")+'</tbody></table>'+(rows.length?"":"<p>No hay registros.</p>")+'</article>';
}
function nav(policy:WebAccessPolicy,p:WebPrincipal,now:number){
 return '<nav aria-label="Módulos">'+policy.modules(p,now).map(m=>'<a href="/app/'+m+'">'+labels[m]+'</a>').join("")+'</nav><form method="post" action="/app/logout"><button>Cerrar sesión</button></form>';
}
type Options={policy:WebAccessPolicy;sessions:WebSessions;reader:CrmReader;now?:()=>number;port?:0|18087;onDiagnostic?:(category:string)=>void};
export async function startPrivateWebLab(o:Options){
 const now=o.now??Date.now;
 let active=0;
 const server=createServer({requestTimeout:10000,maxHeaderSize:8192},(req,res)=>{
   if(req.socket.remoteAddress!=="127.0.0.1"||req.headers.host!==HOST||req.headers.authorization!==undefined||req.headers["transfer-encoding"]!==undefined||Number(req.headers["content-length"]??0)!==0){send(res,403,page("Acceso denegado",""));return;}
   if(active>=8){send(res,503,page("Servicio ocupado",""));return;}
   active++;
   void(async()=>{
     try{
       const token=readCookie(req,SESSION),path=req.url??"";
       if(req.method==="GET"&&path==="/app/login"){
         const login=o.sessions.begin();
         send(res,303,"",{location:login.location,"set-cookie":cookie(LOGIN,login.cookie,300,true)});return;
       }
       if(req.method==="GET"&&path.startsWith("/app/callback?")){
         const q=new URLSearchParams(path.slice("/app/callback?".length));
         const keys=[...q.keys()];
         // Keycloak authorization-code responses can also contain session_state.
         // OIDC session_state is opaque, not necessarily a UUID. Bound it and never use it for authentication.
         const sessionState=q.get("session_state");
         if(keys.length<3||keys.length>4||new Set(keys).size!==keys.length||keys.some(k=>!["code","state","iss","session_state"].includes(k))||!["code","state","iss"].every(k=>q.has(k)))throw Error("LOGIN_INVALID_CALLBACK_FIELDS");
         if(sessionState!==null&&(sessionState.length<1||sessionState.length>1024||!/^[\x21-\x7e]+$/.test(sessionState)))throw Error("LOGIN_INVALID_SESSION_STATE");
         const id=await o.sessions.complete(readCookie(req,LOGIN),q.get("state"),q.get("code"),q.get("iss"));
         o.sessions.logout(token);
         send(res,303,"",{location:"/app","set-cookie":[cookie(LOGIN,"",0,true),cookie(SESSION,id,900)]});return;
       }
       if(req.method==="POST"&&path==="/app/logout"){
         if(req.headers.origin!==WEB_ORIGIN){send(res,403,page("Acceso denegado",""));return;}
         o.sessions.logout(token);send(res,303,"",{location:"/app","set-cookie":cookie(SESSION,"",0)});return;
       }
       if(req.method!=="GET"||!/^\/app(?:\/(dashboard|clients|opportunities|inventory|finance|users))?$/.test(path)){send(res,404,page("No encontrado",""));return;}
       const p=await o.sessions.principal(token);
       if(!p){
         if(path==="/app"){send(res,200,page("Acceso privado",'<article><p>Acceso exclusivo a usuarios autorizados.</p><a href="/app/login">Iniciar sesión</a></article>'));return;}
         send(res,401,page("Inicia sesión",'<a href="/app">Acceder</a>'));return;
       }
       const navigation=nav(o.policy,p,now());
       // Authenticated forms must retain the real same-origin POST Origin. No referrer is sent to other origins.
       const pageHeaders={"referrer-policy":"same-origin"};
       if(path==="/app"){
         send(res,200,page("Área de trabajo","<p>Rol: "+escape(p.role)+"</p><article>Selecciona un módulo autorizado.</article>",navigation),pageHeaders);return;
       }
       const m=path.slice(5) as WebModule;
       if(!WEB_MODULES.includes(m)||!o.policy.permits(p,m,now())){send(res,403,page("Sin permiso","",navigation),pageHeaders);return;}
       if(m==="users"){
         send(res,200,page("Usuarios","<article>Administración de cuentas pendiente de integración. Solo propietario.</article>",navigation),pageHeaders);return;
       }
       let body:string,asOf:string;
       if(m==="dashboard"||m==="finance"){
         const d=parseDashboard(await o.reader.dashboard());asOf=d.asOf;
         if(m==="finance")body=table(["Línea","Ingresos","Costes directos","Margen","Gastos indirectos","Resultado estimado"],d.financial.map(f=>[f.line,euros(f.revenueCents),euros(f.directCostCents),euros(f.directMarginCents),euros(f.overheadCents),euros(f.operatingEstimateCents)]));
         else body=table(["Indicador","Total"],d.metrics.filter((_,i)=>[0,1,7].includes(i)).map(v=>[v.label,v.total]));
       }else{
         const args={offset:0,limit:50};
         const data=await(m==="clients"?o.reader.listClients(args):m==="opportunities"?o.reader.listOpportunities(args):o.reader.listInventory(args));
         const result=parseRecordPage(m,data,args);asOf=result.asOf;
         body=m==="clients"?table(["ID","Nombre o empresa","Línea","Estado"],result.rows.map(v=>"name" in v?[v.id,v.name,v.line,v.state]:[])):
           m==="opportunities"?table(["ID","Cliente","Línea","Etapa","Importe previsto"],result.rows.map(v=>"clientId" in v?[v.id,v.clientId,v.line,v.stage,euros(v.expectedCents)]:[])):
           table(["ID","Tipo","Estado","Precio objetivo"],result.rows.map(v=>"kind" in v?[v.id,v.kind,v.state,euros(v.askingCents)]:[]));
         body+="<p>Mostrados "+result.rows.length+" de "+result.total+" registros. Paginación web pendiente.</p>";
       }
       // Recheck identity after reading to avoid disclosing a result following logout/revocation.
       const current=await o.sessions.principal(token);
       if(!current||current.subject!==p.subject||!o.policy.permits(current,m,now())){send(res,403,page("Acceso caducado",""));return;}
       send(res,200,page(labels[m],"<p>Google Sheets · "+escape(asOf)+" · Solo lectura (laboratorio)</p>"+body,navigation),pageHeaders);
     }catch(e){
       if(o.onDiagnostic){
         const allowed=["LOGIN_INVALID_CALLBACK_FIELDS","LOGIN_INVALID_SESSION_STATE","LOGIN_INVALID_COOKIE","LOGIN_INVALID_STATE","LOGIN_INVALID_CODE","LOGIN_INVALID_ISSUER","LOGIN_PENDING_MISSING","LOGIN_STATE_MISMATCH","LOGIN_DENIED","LOGIN_INVALID","WEB_PROVIDER_UNAVAILABLE","INVALID_WEB_EXCHANGE"];
         o.onDiagnostic(e instanceof Error&&allowed.includes(e.message)?e.message:"OTHER");
       }
       send(res,503,page("Acceso o datos no disponibles","<p>Vuelve a iniciar sesión o inténtalo más tarde.</p>"));}
     finally{active--;}
   })();
 });
 server.headersTimeout=5000;
 await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(o.port??0,"127.0.0.1",()=>{server.off("error",fail);ok();});});
 const a=server.address();if(!a||typeof a==="string")throw Error("LAB_BIND_FAILED");
 return {url:"http://127.0.0.1:"+a.port,close:()=>new Promise<void>((ok,fail)=>{server.close(e=>e?fail(e):ok());server.closeAllConnections();})};
}
