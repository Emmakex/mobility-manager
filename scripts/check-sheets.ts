import {privateSheetsReader} from "../src/crm/private-config.ts";
import {CrmReadError} from "../src/crm/reader.ts";
try{
  const result=await privateSheetsReader().dashboard();
  console.log(JSON.stringify({ok:true,source:result.source,capacityPerTab:result.capacityPerTab,checked:"25-tab metadata and headers; dashboard and finance; 6 bounded source tables; formula sentinels"}));
}catch(e){console.error(JSON.stringify({ok:false,code:e instanceof CrmReadError?e.code:"CHECK_FAILED"}));process.exitCode=1;}
