// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Internal-only preparation service; caller must derive identity from trusted authentication.
// No remote registration, durable storage, approval or mutation.
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {previewClientOperation} from "./client-operation-plan.ts";
const args=z.discriminatedUnion("operation",[
 z.object({operation:z.literal("create"),name:z.string(),line:z.enum(["Transportes","Automoción","Ambas"])}).strict(),
 z.object({operation:z.literal("rename"),clientId:z.string(),name:z.string()}).strict()
]);
export async function prepareClientOperation(input:unknown,identity:{actorId:string;workspaceId:string},readSnapshot:()=>Promise<unknown>){
 const parsed=args.parse(input);
 const snapshot=await readSnapshot();
 const now=Date.now();
 const command=parsed.operation==="create"?{...parsed,clientId:"CLI-"+randomUUID()}:parsed;
 const context={actorId:identity.actorId,workspaceId:identity.workspaceId,requestId:randomUUID(),createdAt:new Date(now).toISOString(),expiresAt:new Date(now+15*60*1000).toISOString()};
 return previewClientOperation(context,snapshot,command);
}
