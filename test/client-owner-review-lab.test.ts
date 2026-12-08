import test from "node:test";
import {request} from "node:http";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdtempSync,realpathSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {previewClientOperation} from "../src/crm/client-operation-plan.ts";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
import {makeOwnerVerifier,ownerPasswordVerifier,OwnerReviewSessions} from "../src/runtime/client-owner-session.ts";
import {startClientOwnerReviewLab} from "../src/runtime/client-owner-review-lab.ts";
test("generated owner secret, scrypt verification, bounded attempts, replacement and expiry",async()=>{
 const secret=randomBytes(32).toString("hex"),verifier=await makeOwnerVerifier(secret),verify=ownerPasswordVerifier(verifier);
 assert.equal(await verify(secret),true);assert.equal(await verify(randomBytes(32).toString("hex")),false);
 let now=1000000;const sessions=new OwnerReviewSessions(async v=>v===secret,()=>now);
 for(let i=0;i<5;i++)assert.equal(await sessions.login("bad"),null);
 assert.equal(await sessions.login(secret),null);
 now+=300001;const first=await sessions.login(secret);assert.ok(first);
 const second=await sessions.login(secret);assert.ok(second);assert.equal(sessions.authenticated(first),false);
 now+=600001;assert.equal(sessions.authenticated(second),false);
});
test("challenge is bound to the exact request and fingerprint, single-use and short-lived",async()=>{
 let now=1000000;const secret=randomBytes(32).toString("hex"),s=new OwnerReviewSessions(async()=>true,()=>now);
 const token=await s.login(secret);assert.ok(token);
 const b={requestId:"12345678-1234-4234-8234-123456789abc",fingerprint:"a".repeat(64),expiresAt:now+600000};
 const csrf=s.issue(token,b);
 assert.equal(s.consume(token,csrf,{...b,fingerprint:"b".repeat(64)}),false);
 assert.equal(s.consume(token,csrf,b),true);assert.equal(s.consume(token,csrf,b),false);
 const next=s.issue(token,b);now+=300001;assert.equal(s.consume(token,next,b),false);
});
test("loopback review authenticates independently, escapes diff and records only non-executable decision",async()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),"mobility-owner-lab-")));
 const key=randomBytes(32),journal=new ClientOperationJournal(root,key);
 const authority={ownerId:"fixture-owner",workspaceId:"fixture"};
 const createdAt="2026-01-01T10:00:00.000Z",now=Date.parse(createdAt);
 const context={actorId:authority.ownerId,workspaceId:authority.workspaceId,requestId:"12345678-1234-4234-8234-123456789abc",createdAt,expiresAt:"2026-01-01T10:15:00.000Z"};
 const snapshot={source:"google-sheets",asOf:createdAt,rows:[]};
 const plan=previewClientOperation(context,snapshot,{operation:"create",clientId:"CLI-1",name:"<script>Fixture</script>",line:"Transportes"});
 journal.store(plan);
 const secret=randomBytes(32).toString("hex");
 const app=await startClientOwnerReviewLab({journal,authority,verifier:await makeOwnerVerifier(secret),readSnapshot:async()=>snapshot,now:()=>now});
 const host="mobility.kairoseth.com",origin="https://"+host,route="/owner/review?requestId="+context.requestId;
 try{
  // Node fetch may replace the explicit Host header. Use raw HTTP to model the edge.
  const call=(path:string,method:string,headers:Record<string,string>,body?:string)=>new Promise<Response>((resolve,reject)=>{
    const req=request(app.url+path,{method,headers:{host,...headers,...(body===undefined?{}:{"content-length":String(Buffer.byteLength(body))})}},res=>{
      const chunks:Buffer[]=[];
      res.on("data",c=>chunks.push(Buffer.from(c)));
      res.on("error",reject);
      res.on("end",()=>{
        const h=new Headers();
        for(const [k,v] of Object.entries(res.headers)){if(Array.isArray(v))for(const item of v)h.append(k,item);else if(v!==undefined)h.set(k,String(v));}
        resolve(new Response(Buffer.concat(chunks).toString("utf8"),{status:res.statusCode!,headers:h}));
      });
    });
    req.on("error",reject);req.end(body);
  });
  const get=(cookie?:string)=>call(route,"GET",cookie?{cookie}:{});
  const post=(path:string,data:Record<string,string>,cookie?:string,requestOrigin=origin)=>call(path,"POST",{origin:requestOrigin,"content-type":"application/x-www-form-urlencoded",...(cookie?{cookie}:{})},new URLSearchParams(data).toString());
  const unauth=await get();assert.equal(unauth.status,200);assert.doesNotMatch(await unauth.text(),/Fixture/);
  const credentials={requestId:context.requestId,password:secret};
  assert.equal((await post("/owner/login",credentials,undefined,"https://other.invalid")).status,403);
  const login=await post("/owner/login",credentials);assert.equal(login.status,303);
  const setCookie=login.headers.get("set-cookie")!;assert.match(setCookie,/Secure; HttpOnly; SameSite=Strict/);
  const cookie=setCookie.split(";")[0];
  const review=await get(cookie);assert.equal(review.status,200);assert.match(review.headers.get("content-security-policy")!,/frame-ancestors 'none'/);
  const body=await review.text();assert.match(body,/&lt;script&gt;Fixture&lt;\/script&gt;/);assert.doesNotMatch(body,/<script>/);
  const csrf=body.match(/name="csrf" value="([a-f0-9]{64})"/)![1];
  const decision={requestId:context.requestId,fingerprint:plan.fingerprint,csrf,confirm:"yes",decision:"approve-in-lab"};
  assert.equal((await post("/owner/decision",decision)).status,403);
  assert.equal((await post("/owner/decision",decision,cookie,"https://other.invalid")).status,403);
  const accepted=await post("/owner/decision",decision,cookie);assert.equal(accepted.status,200);
  assert.match(await accepted.text(),/No se ha escrito ningún dato/);
  assert.equal((await post("/owner/decision",decision,cookie)).status,403);
  assert.equal(journal.claimInLab(context.requestId,authority,snapshot,createdAt).executable,false);
 }finally{await app.close();rmSync(root,{recursive:true,force:true});}
});
