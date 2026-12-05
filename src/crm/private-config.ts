import {isAbsolute} from "node:path";
import {GoogleSheetsReader} from "./google-sheets.ts";
import {CrmReadError} from "./reader.ts";
import {readPrivateFile} from "../auth/private-file.ts";
import {serviceAccountToken} from "../auth/google-service-account.ts";

// Local staging only. Exactly one credential mode; no implicit Application Default Credentials.
export function privateSheetsReader(env:NodeJS.ProcessEnv=process.env){
  const workbookId=env.MOBILITY_CRM_WORKBOOK_ID,tokenFile=env.MOBILITY_CRM_TOKEN_FILE,keyFile=env.MOBILITY_CRM_SERVICE_ACCOUNT_FILE;
  if(!workbookId||Boolean(tokenFile)===Boolean(keyFile)||!isAbsolute((tokenFile??keyFile)!))throw new CrmReadError("INVALID_CONFIGURATION");
  const token=keyFile?serviceAccountToken({load:()=>readPrivateFile(keyFile,32768)}):async()=>(await readPrivateFile(tokenFile!,8192)).trim();
  return new GoogleSheetsReader({workbookId,token});
}
