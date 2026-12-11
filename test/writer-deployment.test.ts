// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {parseWriterWindow,createWriterWindowGuard} from "../src/crm/writer-window.ts";
import {createClientGridWorker,createClientGridReader} from "../src/crm/client-grid-ipc.ts";
import {HEADERS} from "../src/crm/schema.ts";

test("supervised window is single-use across restart and fails closed on stale lock",async()=>{
 const root=await mkdtemp(join(tmpdir(),"mobility-window-"));
 let now=Date.parse("2026-01-01T10:00:00Z");
 const raw={version:1,kind:"supervised-client-write-window",windowId:"11111111-1111-4111-8111-111111111111",ownerSubject:"22222222-2222-4222-8222-222222222222",workbookId:"fixture_workbook_123456789",projectNumber:"123456789",openedAt:now,expiresAt:now+300000,exclusiveEditorConfirmed:true};
 try{
  assert.throws(()=>parseWriterWindow({...raw,exclusiveEditorConfirmed:false}));
  assert.throws(()=>parseWriterWindow({...raw,expiresAt:now+600001}));
  const w=parseWriterWindow(raw),g=createWriterWindowGuard(root,w,()=>now);
  assert.equal(await g.verifyCustody(),false);
  await g.withExclusiveWriter(async()=>{
   assert.equal(await g.verifyCustody(),true);
   assert.equal(await g.verifyCustody(),false);
   await assert.rejects(g.withExclusiveWriter(async()=>{}));
  });
  const restarted=createWriterWindowGuard(root,w,()=>now);
  await assert.rejects(restarted.withExclusiveWriter(async()=>restarted.verifyCustody()));
  await writeFile(join(root,"operation.lock"),"crash marker\n",{mode:0o600,flag:"wx"});
  await assert.rejects(restarted.withExclusiveWriter(async()=>{}));
  now=w.expiresAt;
  assert.equal(restarted.live(),false);
 }finally{await rm(root,{recursive:true,force:true});}
});

test("writer grid is bounded to the configured workbook and rejects malformed rows",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"mobility-grid-")),socketPath=join(dir,"grid.sock"),workbookId="fixture_workbook_123456789";
 const rows:(string|null)[][]=Array.from({length:1000},()=>Array<string|null>(11).fill(null));
 rows[0]=[...HEADERS.Clientes];
 const grid={source:"google-sheets",asOf:"2026-01-01T10:00:00.000Z",rowCount:1000,rows};
 let malformed=false;
 const server=createClientGridWorker({workbookId,readGrid:async()=>malformed?{...grid,rows:rows.slice(0,1)}:grid});
 try{
  await new Promise<void>((ok,fail)=>{server.once("error",fail);server.listen(socketPath,ok);});
  const read=createClientGridReader({workbookId,socketPath});
  assert.deepEqual(await read(),grid);
  await assert.rejects(createClientGridReader({workbookId:"fixture_other_workbook_1234",socketPath})());
  malformed=true;
  await assert.rejects(read());
 }finally{
  await new Promise<void>(ok=>server.close(()=>ok()));
  await rm(dir,{recursive:true,force:true});
 }
});
