import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,realpathSync,chmodSync,rmSync,readdirSync,readFileSync,writeFileSync,statSync,renameSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {recoverReconciliationLab,persistReconciliationObservation} from "../src/crm/reconciliation-store-lab.ts";
const c={workspaceId:"LAB-001",requestId:"REV-001",reviewFingerprint:"a".repeat(64),beforeDigest:"b".repeat(64),afterDigest:"c".repeat(64)};
const at="2026-12-06T14:00:00.000Z";
type Event=Parameters<typeof persistReconciliationObservation>[2];
function fixture(t:import("node:test").TestContext){
 const p=realpathSync(mkdtempSync(join(tmpdir(),"mobility-audit-")));
 chmodSync(p,0o700);t.after(()=>rmSync(p,{recursive:true,force:true}));return p;
}
function add(p:string,kind:Event["kind"],observedDigest:string|null=null){
 const head=recoverReconciliationLab(p,c).head;
 return persistReconciliationObservation(p,c,{kind,on:at,observedDigest},head);
}
test("recovers a started observation from disk and reconciles without replay",t=>{
 const p=fixture(t),s=add(p,"simulation-started");
 assert.equal(s.state,"started");assert.deepEqual(recoverReconciliationLab(p,c),s);
 const r=add(p,"readback",c.afterDigest);
 assert.equal(r.state,"verified-in-lab");assert.equal(r.executable,false);assert.equal(r.retryAllowed,false);
 assert.equal(readdirSync(p).length,2);
 for(const name of readdirSync(p))assert.equal(statSync(join(p,name)).mode&0o777,0o600);
});
test("persists uncertain outcome and refuses duplicate start after reopening",t=>{
 const p=fixture(t);add(p,"simulation-started");const r=add(p,"simulation-uncertain");
 assert.throws(()=>add(p,"simulation-started"));assert.deepEqual(recoverReconciliationLab(p,c),r);
 assert.equal(add(p,"readback",c.beforeDigest).state,"unchanged-in-lab");
 assert.throws(()=>add(p,"simulation-started"));
});
test("stale expected head fails without modifying stored observations",t=>{
 const p=fixture(t),s=add(p,"simulation-started");
 const before=readdirSync(p);
 assert.throws(()=>persistReconciliationObservation(p,c,{kind:"simulation-uncertain",on:at,observedDigest:null},"0".repeat(64)));
 assert.deepEqual(readdirSync(p),before);assert.deepEqual(recoverReconciliationLab(p,c),s);
});
test("detects altered bytes and context for same workspace and request",t=>{
 const p=fixture(t);add(p,"simulation-started");
 assert.throws(()=>recoverReconciliationLab(p,{...c,afterDigest:"d".repeat(64)}));
 const file=join(p,readdirSync(p)[0]!);
 const raw=readFileSync(file,"utf8").replace("simulation-started","simulation-rejected");
 writeFileSync(file,raw);
 assert.throws(()=>recoverReconciliationLab(p,c));assert.throws(()=>add(p,"simulation-started"));
 assert.equal(readFileSync(file,"utf8"),raw);
});
test("detects missing earlier sequence and refuses to reconstruct it",t=>{
 const p=fixture(t);add(p,"simulation-started");add(p,"simulation-uncertain");
 const first=readdirSync(p).find(n=>n.endsWith("-1.json"))!;
 renameSync(join(p,first),join(p,"removed-fixture"));
 assert.throws(()=>recoverReconciliationLab(p,c));assert.throws(()=>add(p,"simulation-started"));
});
test("rejects loose permissions and ignores uncommitted temporary fixture",t=>{
 const p=fixture(t);writeFileSync(join(p,".audit-pending-fixture"),"partial",{mode:0o600});
 assert.equal(recoverReconciliationLab(p,c).state,"unstarted");
 const r=add(p,"simulation-started");assert.equal(r.state,"started");
 const name=readdirSync(p).find(n=>n.endsWith("-1.json"))!;
 chmodSync(join(p,name),0o644);assert.throws(()=>recoverReconciliationLab(p,c));
 chmodSync(join(p,name),0o600);chmodSync(p,0o755);assert.throws(()=>recoverReconciliationLab(p,c));
});
