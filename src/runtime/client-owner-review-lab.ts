// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Local-only independent review surface. The journal records LAB decisions, never write grants.
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {z} from "zod";
import {OwnerReviewSessions,ownerPasswordVerifier} from "./client-owner-session.ts";
import type {ClientOperationJournal} from "../crm/client-operation-journal.ts";
const ORIGIN="https://mobility.kairoseth.com",HOST="mobility.kairoseth.com";
const COOKIE="__Host-mobility-review";
const uuid=z.string().uuid(),hex=z.string().regex(/^[a-f0-9]{64}$/);
const identity=z.object({workspaceId:z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),ownerId:z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/)}).strict();
const loginSchema=z.object({requestId:uuid,password:hex}).strict();
const decisionSchema=z.object({requestId:uuid,fingerprint:hex,csrf:hex,decision:z.enum(["approve-in-lab","reject"]),confirm:z.literal("yes")}).strict();
const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const hidden=(key:string,value:string)=>'<input type="hidden" name="'+esc(key)+'" value="'+esc(value)+'">';
const reviewPath=(id:string)=>"/owner/review?requestId="+uuid.parse(id);
function html(title:string,body:string){return '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(title)+'</title><main><h1>'+esc(title)+'</h1>'+body+'</main></html>';}
function send(res:ServerResponse,status:number,body:string){
 if(res.destroyed||res.writableEnded)return;
 res.writeHead(status,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff","x-frame-options":"DENY","content-security-policy":"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'","strict-transport-security":"max-age=31536000"});
 res.end(body);
}
function cookie(req:IncomingMessage){
 const values=(req.headers.cookie??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+"="));
 if(values.length!==1)return undefined;
 const value=values[0].slice(COOKIE.length+1);
 return hex.safeParse(value).success?value:undefined;
}
async function form(req:IncomingMessage){
 if(!/^application\/x-www-form-urlencoded(?:;\s*charset=utf-8)?$/i.test(req.headers["content-type"]??""))throw Error("INVALID_FORM");
 let n=0;const chunks:Buffer[]=[];
 for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);n+=b.length;if(n>4096)throw Error("FORM_LIMIT");chunks.push(b);}
 const params=new URLSearchParams(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
 const entries=[...params.entries()];
 if(new Set(entries.map(([k])=>k)).size!==entries.length)throw Error("DUPLICATE_FIELD");
 return Object.fromEntries(entries);
}
type Options={journal:ClientOperationJournal;authority:{workspaceId:string;ownerId:string};verifier:unknown;readSnapshot:()=>Promise<unknown>;now?:()=>number};
export async function startClientOwnerReviewLab(options:Options){
 const authority=identity.parse(options.authority),now=options.now??Date.now;
 const sessions=new OwnerReviewSessions(ownerPasswordVerifier(options.verifier),now);
 function ownedPlan(id:string){
   const p=options.journal.read(id);
   if(p.context.actorId!==authority.ownerId||p.context.workspaceId!==authority.workspaceId||Date.parse(p.context.expiresAt)<=now())throw Error("REVIEW_UNAVAILABLE");
   return p;
 }
 let inFlight=0;
 const server=createServer({requestTimeout:10000,maxHeaderSize:8192},(req,res)=>{
   if(req.socket.remoteAddress!=="127.0.0.1"||req.headers.host!==HOST||req.headers.authorization!==undefined||req.headers["transfer-encoding"]!==undefined){send(res,403,html("Acceso denegado",""));return;}
   if(inFlight>=4){send(res,503,html("Servicio ocupado",""));return;}
   inFlight++;
   void(async()=>{
     try{
       const token=cookie(req);
       if(req.method==="GET"&&req.url?.startsWith("/owner/review?")){
         const q=new URLSearchParams(req.url.slice("/owner/review?".length)),id=uuid.parse(q.get("requestId"));
         if(req.url!==reviewPath(id))throw Error("INVALID_ROUTE");
         if(!sessions.authenticated(token)){
           send(res,200,html("Acceso del propietario",'<p>Revisión de laboratorio. No se realizará ninguna escritura.</p><form method="post" action="/owner/login">'+hidden("requestId",id)+'<label>Clave privada <input type="password" name="password" required autocomplete="current-password"></label><button>Entrar</button></form>'));return;
         }
         const p=ownedPlan(id),csrf=sessions.issue(token,{requestId:id,fingerprint:p.fingerprint,expiresAt:Date.parse(p.context.expiresAt)});
         const diff=p.changes.map(c=>"<tr><th>"+esc(c.field)+"</th><td>"+esc(c.before??"—")+"</td><td>"+esc(c.after)+"</td></tr>").join("");
         send(res,200,html("Revisar cliente",'<p>Propuesta de laboratorio: '+esc(p.operation)+' · '+esc(p.clientId)+'</p><table><thead><tr><th>Campo</th><th>Antes</th><th>Después</th></tr></thead><tbody>'+diff+'</tbody></table><p>Caduca: '+esc(p.context.expiresAt)+' (UTC)</p><p>Huella: <code>'+esc(p.fingerprint)+'</code></p><form method="post" action="/owner/decision">'+hidden("requestId",id)+hidden("fingerprint",p.fingerprint)+hidden("csrf",csrf)+'<label><input type="checkbox" name="confirm" value="yes" required> Confirmo los cambios exactos.</label><button name="decision" value="approve-in-lab">Aceptar en laboratorio</button><button name="decision" value="reject">Rechazar</button></form><p>No autoriza ninguna escritura en Google Sheets.</p>'));return;
       }
       if(req.method!=="POST"||!["/owner/login","/owner/decision"].includes(req.url??"")){send(res,404,html("No encontrado",""));return;}
       if(req.headers.origin!==ORIGIN){send(res,403,html("Acceso denegado",""));return;}
       if(req.url==="/owner/login"){
         const a=loginSchema.parse(await form(req)),session=await sessions.login(a.password);
         if(!session){send(res,403,html("Acceso denegado",""));return;}
         res.setHeader("set-cookie",COOKIE+"="+session+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600");
         res.setHeader("location",reviewPath(a.requestId));
         send(res,303,html("Sesión iniciada",""));return;
       }
       if(!sessions.authenticated(token)){send(res,403,html("Acceso denegado",""));return;}
       const a=decisionSchema.parse(await form(req)),p=ownedPlan(a.requestId);
       if(a.fingerprint!==p.fingerprint||!sessions.consume(token,a.csrf,{requestId:a.requestId,fingerprint:a.fingerprint})){send(res,403,html("Revisión no válida",""));return;}
       const snapshot=a.decision==="approve-in-lab"?await options.readSnapshot():undefined;
       if(!sessions.authenticated(token))throw Error("SESSION_EXPIRED");
       options.journal.observeInLab({requestId:a.requestId,fingerprint:a.fingerprint,decision:a.decision},authority,snapshot,new Date(now()).toISOString());
       sessions.logout(token);
       res.setHeader("set-cookie",COOKIE+"=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0");
       send(res,200,html("Decisión registrada","<p>Solo laboratorio. No se ha escrito ningún dato del CRM.</p>"));
     }catch{send(res,400,html("Revisión no disponible","<p>No se ha autorizado ninguna escritura.</p>"));}
     finally{inFlight--;}
   })();
 });
 server.headersTimeout=5000;
 await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",()=>{server.off("error",fail);ok();});});
 const address=server.address();if(!address||typeof address==="string")throw Error("LAB_BIND_FAILED");
 return {url:"http://127.0.0.1:"+address.port,close:async()=>new Promise<void>((ok,fail)=>{server.close(e=>e?fail(e):ok());server.closeAllConnections();})};
}
