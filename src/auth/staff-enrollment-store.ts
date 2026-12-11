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
const auditSchema=z.object({requestId:uuid,actor:uuid,subject:uuid.optional(),role:staffRole,stage:z.enum(["intent","disabled-created","membership-added","enabled","review-required"])}).strict();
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
export function staffEnrollmentStore(o:{members:string;audit:string;custody:Custody;owner:string}){
 const owner=uuid.parse(o.owner);directory(o.members,o.custody,0o750);directory(o.audit,o.custody,0o700);
 if(o.members===o.audit||process.getuid?.()!==o.custody.uid)throw Error("STAFF_STORE_WRITER");
 let locked=false;
 return {
  // Single dedicated worker only. Deployment must enforce one writer process.
  async exclusive<T>(fn:()=>Promise<T>){if(locked)throw Error("STAFF_STORE_BUSY");locked=true;try{return await fn();}finally{locked=false;}},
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
