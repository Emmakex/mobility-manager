// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Owner-operated offline audit; never run against an active journal.
import {constants,openSync,fstatSync,readSync,closeSync,realpathSync} from "node:fs";
import {isAbsolute,relative} from "node:path";
import {ClientOperationJournal} from "../src/crm/client-operation-journal.ts";
const key=Buffer.alloc(33);
try{
 const [flag,root,keyPath,...extra]=process.argv.slice(2);
 if(flag!=="--confirm-isolated-quiescent"||!root||!keyPath||extra.length||!isAbsolute(root)||!isAbsolute(keyPath)||realpathSync(root)!==root||realpathSync(keyPath)!==keyPath)throw Error();
 const rel=relative(root,keyPath);
 if(!rel||(!rel.startsWith("../")&&rel!==".."&&!isAbsolute(rel)))throw Error();
 const fd=openSync(keyPath,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid?.()||(s.mode&0o777)!==0o600||s.size!==32)throw Error();
  let n=0;
  while(n<key.length){const count=readSync(fd,key,n,key.length-n,null);if(!count)break;n+=count;}
  const end=fstatSync(fd);
  if(n!==32||end.size!==32||end.mtimeMs!==s.mtimeMs||end.ctimeMs!==s.ctimeMs)throw Error();
 }finally{closeSync(fd);}
 const result=new ClientOperationJournal(root,key.subarray(0,32)).auditQuiescent();
 console.log("JOURNAL_RECOVERY_AUDIT_OK");
 console.log("JOURNAL_RECORD_COUNT="+result.records);
 console.log("JOURNAL_PLAN_COUNT="+result.plans);
 console.log("JOURNAL_INTENT_COUNT="+result.intents);
 console.log("JOURNAL_UNRESOLVED_INTENT_COUNT="+result.unresolved);
 console.log("JOURNAL_REVIEW_REQUIRED_COUNT="+result.reviewRequired);
 console.log("JOURNAL_EXPECTED_STATE_OBSERVED_COUNT="+result.expectedObserved);
 console.log("NO_CRM_WRITES");
 console.log("NO_RESTORE_AUTHORIZATION");
}catch{
 console.error("JOURNAL_RECOVERY_AUDIT_FAILED");
 process.exitCode=1;
}finally{key.fill(0);}
