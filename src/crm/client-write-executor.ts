// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Internal candidate only. Never register as a public tool or accept approval from request fields.
import {z} from "zod";
import type {WebPrincipal} from "../auth/web-access.ts";
import {ClientOperationJournal,type ClientWriteOutcome} from "./client-operation-journal.ts";
import {prepareClientCellWrite,reconcileClientCellWrite} from "./client-cell-write.ts";
type Prepared=ReturnType<typeof prepareClientCellWrite>;
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const approvalSchema=z.object({
 kind:z.literal("owner-client-write-v1"),requestId:z.string().uuid(),fingerprint:digest,
 gridBefore:digest,gridAfter:digest,workspaceId:z.literal("mobility-owner"),
 reviewerId:z.string().uuid(),approvedAt:z.string().datetime()
}).strict();
export type ClientWriteApproval=z.infer<typeof approvalSchema>;
// Only an authenticated server may construct these ports. withExclusiveWriter must
// exclude ALL other writers, including external/manual Sheets editors, not merely
// concurrent requests within one process. No default writer or lock is provided.
export type ClientWritePorts={
 journal:ClientOperationJournal;
 loadApprovedReview:(requestId:string)=>Promise<unknown>;
 currentOwner:()=>Promise<WebPrincipal|null>;
 withExclusiveWriter:<T>(fn:()=>Promise<T>)=>Promise<T>;
 readGrid:()=>Promise<unknown>;
 sendOnce:(body:Prepared["body"])=>Promise<void>;
 now?:()=>number;
};
export async function executeReviewedClientWrite(requestId:string,o:ClientWritePorts):Promise<ClientWriteOutcome>{
 const id=z.string().uuid().parse(requestId),now=o.now??Date.now;
 return o.withExclusiveWriter(async()=>{
   const p=o.journal.read(id);
   const approved=approvalSchema.parse(await o.loadApprovedReview(id));
   if(approved.requestId!==id||approved.fingerprint!==p.fingerprint||approved.workspaceId!==p.context.workspaceId||approved.reviewerId!==p.context.actorId)throw Error("WRITE_REVIEW_MISMATCH");
   const first=await o.currentOwner();
   const isOwner=(v:WebPrincipal|null,t:number)=>!!v&&v.role==="owner"&&v.subject===approved.reviewerId&&v.workspaceId===approved.workspaceId&&v.expiresAt>t;
   if(!isOwner(first,now()))throw Error("WRITE_OWNER_REQUIRED");
   const grid=await o.readGrid();
   const owner=await o.currentOwner(),time=now(),at=new Date(time).toISOString();
   if(!isOwner(owner,time))throw Error("WRITE_OWNER_REQUIRED");
   if(Date.parse(approved.approvedAt)<Date.parse(p.context.createdAt)||Date.parse(approved.approvedAt)>time)throw Error("WRITE_REVIEW_TIME");
   const prepared=prepareClientCellWrite(p,grid,at);
   if(prepared.gridBefore!==approved.gridBefore||prepared.gridAfter!==approved.gridAfter)throw Error("WRITE_GRID_CHANGED");
   // A successful durable append is the only one-attempt reservation.
   // If it fails (including an existing intent), do not call the writer.
   o.journal.reserveWriteIntent({requestId:id,fingerprint:p.fingerprint,workspaceId:approved.workspaceId,reviewerId:approved.reviewerId,gridBefore:prepared.gridBefore,gridAfter:prepared.gridAfter,at});
   let transport:ClientWriteOutcome["transport"]="uncertain";
   try{await o.sendOnce(structuredClone(prepared.body));transport="acknowledged";}catch{/* outcome unknown; never retry */}
   let observation:ClientWriteOutcome["observation"]="unavailable";
   try{observation=reconcileClientCellWrite(prepared,await o.readGrid());}catch{/* no reliable post-read */}
   // An outcome persistence failure also leaves the durable intent in place.
   return o.journal.recordWriteOutcome({requestId:id,fingerprint:p.fingerprint,transport,observation,at:new Date(now()).toISOString()});
 });
}
