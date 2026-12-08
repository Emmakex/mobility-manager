// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Socket-activated under the existing dedicated workload identity, not the OAuth gateway user.
import {privateSheetsReader} from "../crm/private-config.ts";
import {createDashboardWorker} from "../crm/dashboard-ipc.ts";
try{
  if(process.argv.length!==2||typeof process.getuid!=="function"||process.getuid()===0||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=="1"||process.env.MOBILITY_CRM_ISSUER_DIR!=="/etc/mobility-runtime/credentials"||process.env.MOBILITY_CRM_TOKEN_FILE||process.env.MOBILITY_CRM_SERVICE_ACCOUNT_FILE||process.env.MOBILITY_CRM_FEDERATION_SUBJECT_FILE)throw Error();
  const reader=privateSheetsReader();
  const enabled=process.env.MOBILITY_REMOTE_RECORDS;
  if(enabled!==undefined&&enabled!=="enabled")throw Error();
  const server=createDashboardWorker(()=>reader.dashboard(),enabled==="enabled"?reader:undefined);
  server.once("error",()=>{console.error("MOBILITY_DASHBOARD_WORKER_FAILED");process.exitCode=1;});
  server.listen({fd:3},()=>console.log("MOBILITY_DASHBOARD_WORKER_READY"));
  process.once("SIGTERM",()=>{server.close();server.closeAllConnections();});
}catch{console.error("MOBILITY_DASHBOARD_WORKER_FAILED");process.exitCode=1;}
