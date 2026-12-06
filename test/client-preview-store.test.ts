import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,chmodSync,readFileSync,writeFileSync,readdirSync,statSync,symlinkSync,realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {storeClientPreview,readStoredClientPreview} from "../src/crm/client-preview-store.ts";
import type {ClientChangeInput} from "../src/crm/client-change-plan.ts";
const input:ClientChangeInput={snapshot:{clientId:"CLI-001",revision:"a".repeat(64),values:{"Nombre o empresa":"Empresa de prueba","Sector":"Comercio","Municipio":"Barcelona","Notas":""}},changes:{Municipio:"Granollers",Notas:"Revisar ficha"}};
const at="2026-12-06T14:00:00.000Z";
function fixture(t:import("node:test").TestContext){
 const path=realpathSync(mkdtempSync(join(tmpdir(),"mobility-preview-")));
 chmodSync(path,0o700);t.after(()=>rmSync(path,{recursive:true,force:true}));return path;
}
test("persists exact preview and reloads without an in-memory instance",t=>{
 const path=fixture(t),r=storeClientPreview(path,input,at);
 assert.equal(r.created,true);assert.equal(r.executable,false);assert.equal(r.createdAt,at);
 assert.deepEqual(readStoredClientPreview(path,r.id),{id:r.id,createdAt:at,preview:r.preview,executable:false});
 assert.deepEqual(readdirSync(path),[r.id+".json"]);assert.equal(statSync(join(path,r.id+".json")).mode&0o777,0o600);
});
test("duplicate preview preserves first timestamp and never overwrites",t=>{
 const path=fixture(t),a=storeClientPreview(path,input,at);
 const before=readFileSync(join(path,a.id+".json"),"utf8");
 const b=storeClientPreview(path,input,"2026-12-06T15:00:00.000Z");
 assert.equal(b.created,false);assert.equal(b.id,a.id);assert.equal(b.createdAt,at);
 assert.equal(readFileSync(join(path,a.id+".json"),"utf8"),before);
});
test("different revision or diff creates distinct immutable preview",t=>{
 const path=fixture(t),a=storeClientPreview(path,input,at);
 const b=storeClientPreview(path,{...input,changes:{Municipio:"Mataró"}},at);
 assert.notEqual(a.id,b.id);assert.equal(readdirSync(path).length,2);
});
test("corruption is rejected and duplicate attempt never repairs record",t=>{
 const path=fixture(t),r=storeClientPreview(path,input,at),file=join(path,r.id+".json");
 const damaged=readFileSync(file,"utf8").replace("Granollers","Sabadell");
 writeFileSync(file,damaged);
 assert.throws(()=>readStoredClientPreview(path,r.id));
 assert.throws(()=>storeClientPreview(path,input,at));
 assert.equal(readFileSync(file,"utf8"),damaged);assert.deepEqual(readdirSync(path),[r.id+".json"]);
});
test("rejects loose permissions, symlink files and invalid identifiers",t=>{
 const path=fixture(t),r=storeClientPreview(path,input,at);
 assert.throws(()=>readStoredClientPreview(path,"../outside"));
 chmodSync(join(path,r.id+".json"),0o644);
 assert.throws(()=>readStoredClientPreview(path,r.id));chmodSync(join(path,r.id+".json"),0o600);
 const other="b".repeat(64);
 symlinkSync(join(path,r.id+".json"),join(path,other+".json"));
 assert.throws(()=>readStoredClientPreview(path,other));
 chmodSync(path,0o755);assert.throws(()=>storeClientPreview(path,input,at));
});
test("rejects malformed or no-op preview before writing any file",t=>{
 const path=fixture(t);
 assert.throws(()=>storeClientPreview(path,input,"2026-02-30T00:00:00.000Z"));
 assert.throws(()=>storeClientPreview(path,{...input,changes:{Municipio:"Barcelona"}},at));
 assert.throws(()=>storeClientPreview(path,{...input,changes:{Notas:"=1"}},at));
 assert.deepEqual(readdirSync(path),[]);
});
