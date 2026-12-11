// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Trusted private service composition. No production listener or credentials.
// External write exclusion must be established by the operator, not browser input.
import {createOwnerSessionResolver} from "../auth/owner-session-ipc.ts";
import {ClientReviewController} from "./client-review-controller.ts";
import {createClientReviewWorker} from "./client-review-ipc.ts";
import {restrictedClientWriter} from "./restricted-client-writer.ts";
type Options=Omit<Parameters<typeof restrictedClientWriter>[0],"currentOwner"|"writerToken"> & {
 ownerSubject:string;
 ownerSocketPath?:string;
 // Fresh single-attempt credential supplier per approved operation.
 createWriterToken:(currentOwner:Parameters<typeof restrictedClientWriter>[0]["currentOwner"])=>()=>Promise<string>;
};
export function createRestrictedClientReviewWorker(o:Options){
 const resolveOwner=createOwnerSessionResolver({ownerSubject:o.ownerSubject,socketPath:o.ownerSocketPath,now:o.now});
 const controller=new ClientReviewController({
  journal:o.journal,readGrid:o.readGrid,now:o.now,
  execute:(id,currentOwner)=>restrictedClientWriter({
   journal:o.journal,readGrid:o.readGrid,now:o.now,workbookId:o.workbookId,
   fetcher:o.fetcher,withExclusiveWriter:o.withExclusiveWriter,verifyCustody:o.verifyCustody,
   currentOwner,writerToken:o.createWriterToken(currentOwner)
  })(id)
 });
 return createClientReviewWorker({controller,resolveOwner,now:o.now});
}
