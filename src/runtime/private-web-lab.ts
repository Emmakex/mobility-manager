// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local web access laboratory. Never mount on public demo routes before deployment approval.
import {fstatSync} from "node:fs";
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {WebAccessPolicy,WEB_ORIGIN,WEB_MODULES,type WebModule} from "../auth/web-access.ts";
import {WebSessions} from "../auth/web-sessions.ts";
import type {CrmReader} from "../crm/reader.ts";
import {parseDashboard} from "../crm/dashboard-ipc.ts";
import {parseRecordPage} from "../crm/record-ipc.ts";
import type {StaffEnrollmentController} from "../auth/staff-enrollment.ts";
import type {ClientReviewPort} from "../crm/client-review-view.ts";
import {page,table,metric,source,labels,escape,membershipDirectory,clientReviewForms,clientReviewPage,staffEnrollmentForm,staffEnrollmentPage} from "../ui/private-workspace.ts";
const HOST=new URL(WEB_ORIGIN).host,LOGIN="__Host-mobility-login",SESSION="__Host-mobility-session";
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
type Options={staffEnrollment?:StaffEnrollmentController;clientReview?:ClientReviewPort;policy:WebAccessPolicy;sessions:WebSessions;reader:CrmReader;now?:()=>number;port?:0|18087;socket?:Readonly<{fd:3|4}|{path:string}>;onDiagnostic?:(category:string)=>void};
export async function startPrivateWebLab(o:Options){
 if(o.socket&&o.port!==undefined)throw Error("INVALID_LISTENER");
 const inherited=!!o.socket&&"fd" in o.socket;
 if(o.socket&&"fd" in o.socket&&!fstatSync(o.socket.fd).isSocket())throw Error("INVALID_SOCKET_FD");
 const now=o.now??Date.now;
 let active=0;
 const server=createServer({requestTimeout:10000,maxHeaderSize:8192},(req,res)=>{
   const userPost=!!o.staffEnrollment&&req.method==="POST"&&req.url==="/app/users";
   const reviewPost=!!o.clientReview&&req.method==="POST"&&req.url==="/app/clients";
   if((o.socket?req.socket.remoteAddress!==undefined:req.socket.remoteAddress!=="127.0.0.1")||req.headers.host!==HOST||req.headers.authorization!==undefined||req.headers["transfer-encoding"]!==undefined||(!reviewPost&&!userPost&&Number(req.headers["content-length"]??0)!==0)){send(res,403,page("Acceso denegado",""));return;}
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
       if(reviewPost||userPost){
         const module=userPost?"users":"clients";
         if(req.headers.origin!==WEB_ORIGIN||req.headers["content-type"]!=="application/x-www-form-urlencoded"||!token||!/^\d{1,4}$/.test(req.headers["content-length"]??"")||Number(req.headers["content-length"])>4096){send(res,403,page("Acceso denegado",""));return;}
         const owner=async()=>{const p=await o.sessions.principal(token);return p&&p.role==="owner"&&o.policy.permits(p,module,now())?p:null;};
         const p=await owner();if(!p){send(res,403,page("Acceso denegado",""));return;}
         const chunks:Buffer[]=[];let size=0;for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>4096)throw Error("FORM_LIMIT");chunks.push(b);}
         if(size!==Number(req.headers["content-length"]))throw Error("FORM_LENGTH");
         const raw=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
         if(userPost){
           const result=await o.staffEnrollment!.submit(raw,token,owner).catch(()=>null);
           if(!result){send(res,503,page("Operación no verificada","<p>No repitas la solicitud. El resultado podría estar pendiente de revisión.</p>"));return;}
           const again=await owner();if(!again||again.subject!==p.subject){send(res,403,page("Acceso caducado",""));return;}
           send(res,200,page("Usuarios",staffEnrollmentPage(result),{modules:o.policy.modules(again,now()),role:again.role,current:"users",reviewEnabled:true}),{"referrer-policy":"same-origin"});return;
         }
         const result=await o.clientReview!.submit(raw,token,owner).catch(()=>null);
         if(!result){send(res,503,page("Operación no verificada","<p>No repitas la solicitud. El resultado podría estar pendiente de revisión.</p>"));return;}
         const again=await owner();if(!again||again.subject!==p.subject){send(res,403,page("Acceso caducado",""));return;}
         send(res,200,page("Clientes",clientReviewPage(result),{modules:o.policy.modules(again,now()),role:again.role,current:"clients",reviewEnabled:true}),{"referrer-policy":"same-origin"});return;
       }
       if(req.method!=="GET"||!/^\/app(?:\/(dashboard|clients|opportunities|inventory|finance|users))?$/.test(path)){send(res,404,page("No encontrado",""));return;}
       const p=await o.sessions.principal(token);
       if(!p){
         if(path==="/app"){send(res,200,page("Acceso privado",'<p class="intro">Gestiona las líneas de transporte y automoción desde un único espacio de trabajo.</p><a class="primary" href="/app/login">Iniciar sesión</a><p class="muted">Acceso exclusivo a usuarios autorizados con autenticación segura.</p>'));return;}
         send(res,401,page("Inicia sesión",'<a href="/app">Acceder</a>'));return;
       }
       const modules=o.policy.modules(p,now());
       const navigation={modules,role:p.role};
       // Authenticated forms must retain the real same-origin POST Origin. No referrer is sent to other origins.
       const pageHeaders={"referrer-policy":"same-origin"};
       if(path==="/app"){
         if(modules.length){send(res,303,"",{location:"/app/"+modules[0]});return;}
         send(res,200,page("Área de trabajo",'<p class="notice">No tienes módulos asignados. Contacta con el propietario.</p>',navigation),pageHeaders);return;
       }
       const m=path.slice(5) as WebModule;
       if(!WEB_MODULES.includes(m)||!o.policy.permits(p,m,now())){send(res,403,page("Sin permiso","",navigation),pageHeaders);return;}
       if(m==="users"){
         const members=o.policy.membershipDirectory(p,now());
         const current=await o.sessions.principal(token);
         if(!current||current.subject!==p.subject||!o.policy.permits(current,"users",now())){send(res,403,page("Acceso caducado",""));return;}
         let enrollmentEnabled=!!o.staffEnrollment&&!!token;
         let form="";
         if(enrollmentEnabled){
           try{form=staffEnrollmentForm(o.staffEnrollment!.begin(current,token!));}catch{enrollmentEnabled=false;}
           const latest=await o.sessions.principal(token);
           if(!latest||latest.subject!==current.subject||latest.role!=="owner"||!o.policy.permits(latest,"users",now())){send(res,403,page("Acceso caducado",""));return;}
         }
         send(res,200,page("Usuarios",membershipDirectory(members,enrollmentEnabled)+form,{...navigation,current:m,reviewEnabled:enrollmentEnabled}),pageHeaders);return;
       }
       let body:string,asOf:string;
       if(m==="dashboard"||m==="finance"){
         const d=parseDashboard(await o.reader.dashboard());asOf=d.asOf;
         if(m==="finance")body=table(["Línea","Ingresos","Costes directos","Margen","Gastos indirectos","Resultado estimado"],d.financial.map(f=>[f.line,euros(f.revenueCents),euros(f.directCostCents),euros(f.directMarginCents),euros(f.overheadCents),euros(f.operatingEstimateCents)]));
         else body='<section aria-labelledby="indicators"><h2 id="indicators">Indicadores de actividad</h2><div class="metrics">'+d.metrics.filter((_,i)=>[0,1,7].includes(i)).map(v=>metric(v.label,v.total,"Total registrado")).join("")+'</div></section><section aria-labelledby="areas"><h2 id="areas">Áreas de negocio</h2><div class="business">'+["Transportes","Automoción"].map((line,i)=>'<article class="line line-'+i+'"><h3>'+line+'</h3><dl>'+d.metrics.filter((_,j)=>[0,1,7].includes(j)).map(v=>'<div><dt>'+escape(v.label)+'</dt><dd>'+escape(i===0?v.transport:v.automotive)+'</dd></div>').join("")+'</dl></article>').join("")+'</div></section>';
       }else{
         const args={offset:0,limit:50};
         const data=await(m==="clients"?o.reader.listClients(args):m==="opportunities"?o.reader.listOpportunities(args):o.reader.listInventory(args));
         const result=parseRecordPage(m,data,args);asOf=result.asOf;
         body=m==="clients"?table(["ID","Nombre o empresa","Línea","Estado"],result.rows.map(v=>"name" in v?[v.id,v.name,v.line,v.state]:[])):
           m==="opportunities"?table(["ID","Cliente","Línea","Etapa","Importe previsto"],result.rows.map(v=>"clientId" in v?[v.id,v.clientId,v.line,v.stage,euros(v.expectedCents)]:[])):
           table(["ID","Tipo","Estado","Precio objetivo"],result.rows.map(v=>"kind" in v?[v.id,v.kind,v.state,euros(v.askingCents)]:[]));
         body="<div class=\"metrics\">"+metric("Registros",result.total,"Total disponible")+metric("Mostrados",result.rows.length,"Primeros 50 como máximo")+"</div>"+body+"<p class=\"muted\">Paginación web pendiente.</p>";
       }
       // Recheck identity after reading to avoid disclosing a result following logout/revocation.
       const current=await o.sessions.principal(token);
       if(!current||current.subject!==p.subject||!o.policy.permits(current,m,now())){send(res,403,page("Acceso caducado",""));return;}
       let reviewEnabled=!!o.clientReview&&m==="clients"&&current.role==="owner"&&!!token;
       if(reviewEnabled){
         try{body+=clientReviewForms(await o.clientReview!.begin(current,token!));}catch{reviewEnabled=false;body+='<p class="notice">Las operaciones de clientes no están disponibles. Consulta en modo lectura.</p>';}
         const latest=await o.sessions.principal(token);
         if(!latest||latest.subject!==current.subject||latest.role!=="owner"||!o.policy.permits(latest,m,now())){send(res,403,page("Acceso caducado",""));return;}
       }
       send(res,200,page(labels[m],source(asOf)+body,{...navigation,current:m,reviewEnabled}),pageHeaders);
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
 await new Promise<void>((ok,fail)=>{server.once("error",fail);const ready=()=>{server.off("error",fail);ok();};if(o.socket)server.listen(o.socket,ready);else server.listen(o.port??0,"127.0.0.1",ready);});
 const a=server.address();if(inherited?(a!==null&&typeof a!=="string"):(!a||(o.socket?typeof a!=="string":typeof a==="string"))){server.close();throw Error("LAB_BIND_FAILED");}
 return {url:!a||typeof a==="string"?"":"http://127.0.0.1:"+a.port,close:()=>new Promise<void>((ok,fail)=>{server.close(e=>e?fail(e):ok());server.closeAllConnections();})};
}
