// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Private staff store: worker-owned immutable per-subject memberships and audit records.
// The web service receives group-read access only to the membership directory.
import {constants,openSync,closeSync,readFileSync,writeFileSync,fstatSync,fchmodSync,fsyncSync,lstatSync,realpathSync,linkSync,unlinkSync,readdirSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {staffRole,type EnrollmentPorts,type StaffMember} from "./staff-enrollment.ts";
const uuid=z.string().uuid();
const memberSchema=z.object({subject:uuid,role:staffRole,enabled:z.literal(true)}).strict();
const auditSchema=z.object({requestId:uuid,actor:uuid,subject:uuid.optional(),emailSha256:z.string().regex(/^[a-f0-9]{64}$/),role:staffRole,stage:z.enum(["intent","disabled-created","membership-added","enabled","review-required"])}).strict();
type Custody={uid:number;gid:number};
function directory(path:string,c:Custody,mode:number){
 if(!isAbsolute(path)||realpathSync(path)!==path)throw Error("STAFF_STORE_PATH");
 const st=lstatSync(path);if(!st.isDirectory()||st.uid!==c.uid||st.gid!==c.gid||(st.mode&0o777)!==mode)throw Error("STAFF_STORE_CUSTODY");
}
function syncDir(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function read(path:string,c:Custody,mode:number){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const st=fstatSync(fd);if(!st.isFile()||st.uid!==c.uid||st.gid!==c.gid||(st.mode&0o777)!==mode||st.size>4096||st.size<2)throw Error("STAFF_STORE_CUSTODY");const raw=readFileSync(fd);if(raw.length!==st.size)throw Error("STAFF_STORE_SIZE");return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));}finally{closeSync(fd);}
}
function append(dir:string,file:string,value:unknown,c:Custody,mode:number){
 const path=join(dir,file),temp=join(dir,".pending-"+randomUUID());
 const fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,mode);
 try{
  try{fchmodSync(fd,mode);const s=fstatSync(fd);if(s.uid!==c.uid||s.gid!==c.gid||(s.mode&0o777)!==mode)throw Error("STAFF_STORE_CUSTODY");writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}
  linkSync(temp,path);syncDir(dir);
 }finally{unlinkSync(temp);syncDir(dir);}
}
export function readStaffMemberships(path:string,c:Custody,owner:string):StaffMember[]{
 directory(path,c,0o750);
 const files=readdirSync(path).filter(f=>!f.startsWith(".pending-"));
 if(files.length>99)throw Error("STAFF_STORE_CAPACITY");
 return files.sort().map(f=>{
  if(!/^[0-9a-f-]{36}\.json$/.test(f))throw Error("STAFF_STORE_FILE");
  const v=memberSchema.parse(read(join(path,f),c,0o640));
  if(v.subject===owner||f!==v.subject+".json")throw Error("STAFF_STORE_IDENTITY");return v;
 });
}
const savedAudit=auditSchema.extend({at:z.string().datetime()}).strict();
const completedStages=["intent","disabled-created","membership-added","enabled"] as const;
// Every new mutation requires a complete, internally consistent history.
// No automatic repair, deletion, or completion of an ambiguous prior intent.
export function assertStaffAuditQuiescent(o:{members:string;audit:string;custody:Custody;owner:string}){
 const owner=uuid.parse(o.owner);
 directory(o.audit,o.custody,0o700);
 const members=readStaffMemberships(o.members,o.custody,owner);
 const files=readdirSync(o.audit);
 if(files.length>396)throw Error("STAFF_AUDIT_CAPACITY");
 const requests=new Map<string,Map<string,z.infer<typeof savedAudit>>>();
 for(const file of files){
  if(!/^[0-9a-f-]{36}\.(intent|disabled-created|membership-added|enabled|review-required)\.json$/.test(file))throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  const e=savedAudit.parse(read(join(o.audit,file),o.custody,0o600));
  if(file!==e.requestId+"."+e.stage+".json"||e.actor!==owner||e.subject===owner)throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  let events=requests.get(e.requestId);
  if(!events){events=new Map();requests.set(e.requestId,events);}
  if(events.has(e.stage))throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  events.set(e.stage,e);
 }
 const matched=new Set<string>();
 for(const events of requests.values()){
  if(events.size!==completedStages.length||completedStages.some(stage=>!events.has(stage)))throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  const intent=events.get("intent")!,done=events.get("enabled")!;
  if(intent.subject!==undefined||!done.subject||matched.has(done.subject))throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  for(const stage of completedStages.slice(1)){
   const e=events.get(stage)!;
   if(e.subject!==done.subject||e.emailSha256!==intent.emailSha256||e.role!==intent.role)throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  }
  if(!members.some(m=>m.subject===done.subject&&m.role===done.role&&m.enabled))throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
  matched.add(done.subject);
 }
 if(matched.size!==members.length)throw Error("STAFF_AUDIT_REVIEW_REQUIRED");
}
export function staffEnrollmentStore(o:{members:string;audit:string;custody:Custody;owner:string}){
 const owner=uuid.parse(o.owner);directory(o.members,o.custody,0o750);directory(o.audit,o.custody,0o700);
 if(o.members===o.audit||process.getuid?.()!==o.custody.uid)throw Error("STAFF_STORE_WRITER");
 let locked=false;
 return {
  // Single dedicated worker only. Deployment must enforce one writer process.
  async exclusive<T>(fn:()=>Promise<T>){if(locked)throw Error("STAFF_STORE_BUSY");locked=true;try{assertStaffAuditQuiescent(o);return await fn();}finally{locked=false;}},
  async addMembership(raw:StaffMember){
   if(!locked)throw Error("STAFF_STORE_LOCK");
   const v=memberSchema.parse(raw),members=readStaffMemberships(o.members,o.custody,owner);
   if(v.subject===owner||members.length>=99||members.some(m=>m.subject===v.subject))throw Error("STAFF_STORE_DUPLICATE");
   append(o.members,v.subject+".json",v,o.custody,0o640);
  },
  async audit(raw:Parameters<EnrollmentPorts["audit"]>[0]){
   if(!locked)throw Error("STAFF_STORE_LOCK");
   const v=auditSchema.parse(raw);
   if(v.actor!==owner||v.subject===owner)throw Error("STAFF_AUDIT_IDENTITY");
   append(o.audit,v.requestId+"."+v.stage+".json",{...v,at:new Date().toISOString()},o.custody,0o600);
  }
 };
}
