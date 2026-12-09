// Disposable inherited-fd fixture; no real identity or CRM.
import {WebAccessPolicy} from "../src/auth/web-access.ts";
import {WebSessions} from "../src/auth/web-sessions.ts";
import {startPrivateWebLab} from "../src/runtime/private-web-lab.ts";
import {startActivatedConnectionProxy} from "../src/runtime/connection-proxy.ts";
const subject="11111111-1111-4111-8111-111111111111";
if(process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=="1")throw Error("ACTIVATION_REQUIRED");
const mode=process.argv[2];
if(mode==="web"){
 const policy=new WebAccessPolicy({workspaceId:"mobility-owner",ownerSubject:subject,members:[{subject,role:"owner",enabled:true}]});
 const unused=()=>{throw Error("UNEXPECTED_CALL");};
 const sessions=new WebSessions(policy,{exchange:unused,introspect:unused});
 await startPrivateWebLab({policy,sessions,reader:{dashboard:unused,listClients:unused,listOpportunities:unused,listInventory:unused},socket:{fd:3}});
}else if(mode==="proxy"){
 await startActivatedConnectionProxy({callback:"https://chatgpt.com/connector_platform_oauth_redirect",web:true,loadCa:async()=>{throw Error("UNEXPECTED_ISSUER");}});
}else throw Error("FIXTURE_MODE");
