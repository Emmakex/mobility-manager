// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Internal composition candidate. No production service or public tool is wired.
// A trusted operator must establish external-editor exclusion separately.
import {executeReviewedClientWrite,type ClientWritePorts} from "./client-write-executor.ts";
import {clientWriteTransport} from "./client-write-transport.ts";
type Options=Omit<ClientWritePorts,"sendOnce"> & {
 workbookId:string;
 writerToken:()=>Promise<string>;
 fetcher?:typeof fetch;
 // Must be independently established by the trusted service/operator.
 // Never populate this from browser fields or MCP arguments.
 verifyCustody:()=>Promise<boolean>;
};
export function restrictedClientWriter(o:Options){
 const transport=clientWriteTransport({workbookId:o.workbookId,token:o.writerToken,fetcher:o.fetcher});
 let attempted=false;
 return async(requestId:string)=>{
  if(attempted)throw Error("WRITER_ATTEMPT_ALREADY_USED");
  attempted=true;
  return executeReviewedClientWrite(requestId,{
   journal:o.journal,currentOwner:o.currentOwner,now:o.now,readGrid:o.readGrid,
   withExclusiveWriter:fn=>o.withExclusiveWriter(async()=>{
    if(await o.verifyCustody()!==true)throw Error("WRITER_CUSTODY_REQUIRED");
    // All earlier ambiguous operations block new writes, not just replay
    // of the same request. Reconciliation remains a separate owner task.
    if(o.journal.auditQuiescent().reviewRequired!==0)throw Error("WRITER_RECONCILIATION_REQUIRED");
    return fn();
   }),
   sendOnce:transport
  });
 };
}
