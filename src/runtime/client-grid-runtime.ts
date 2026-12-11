// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import {fstatSync} from "node:fs";
import {privateSheetsReader} from "../crm/private-config.ts";
import {createClientGridWorker} from "../crm/client-grid-ipc.ts";
try{
 if(process.argv.length!==2||!process.getuid?.()||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=="1"||!fstatSync(3).isSocket()||
 process.env.MOBILITY_CRM_ISSUER_DIR!=="/etc/mobility-runtime/credentials"||process.env.MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT!=="mobility-crm-reader@kairoseth-mobility-manager.iam.gserviceaccount.com"||
 process.env.MOBILITY_CRM_TOKEN_FILE||process.env.MOBILITY_CRM_SERVICE_ACCOUNT_FILE||process.env.MOBILITY_CRM_FEDERATION_SUBJECT_FILE)throw Error();
 const reader=privateSheetsReader(),server=createClientGridWorker({workbookId:process.env.MOBILITY_CRM_WORKBOOK_ID!,readGrid:()=>reader.validatedClientGrid()});
 server.once("error",()=>{console.error("MOBILITY_CLIENT_GRID_FAILED");process.exitCode=1;});
 server.listen({fd:3},()=>console.log("MOBILITY_CLIENT_GRID_READY"));
 process.once("SIGTERM",()=>{server.close();server.closeAllConnections();});
}catch{console.error("MOBILITY_CLIENT_GRID_FAILED");process.exitCode=1;}
