import {setTimeout as delay} from "node:timers/promises";
import {privateSheetsReader} from "../src/crm/private-config.ts";
import {assertLiveCrmHealth,healthErrorCode} from "../src/crm/health.ts";
import {CrmReadError} from "../src/crm/reader.ts";

try{
  const args=process.argv.slice(2);
  if(args.length!==1||!["--once","--supervise"].includes(args[0])||!process.env.MOBILITY_CRM_ISSUER_DIR)throw new CrmReadError("INVALID_CONFIGURATION");
  const reader=privateSheetsReader();
  do{
    await assertLiveCrmHealth(reader);
    console.log("MOBILITY_RUNTIME_HEALTH_OK");
    if(args[0]==="--once")break;
    await delay(300000);
  }while(true);
}catch(e){
  console.error("MOBILITY_RUNTIME_HEALTH_FAILED:"+healthErrorCode(e));
  process.exitCode=1;
}
