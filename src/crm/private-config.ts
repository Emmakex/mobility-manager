import {isAbsolute} from "node:path";
import {GoogleSheetsReader} from "./google-sheets.ts";
import {CrmReadError} from "./reader.ts";
import {readPrivateFile} from "../auth/private-file.ts";
import {serviceAccountToken} from "../auth/google-service-account.ts";
import {federatedSheetsToken} from "../auth/google-federation.ts";

// Private staging only. Exactly one credential mode; no implicit Application Default Credentials.
export function privateSheetsReader(env:NodeJS.ProcessEnv=process.env){
  const workbookId=env.MOBILITY_CRM_WORKBOOK_ID,tokenFile=env.MOBILITY_CRM_TOKEN_FILE,keyFile=env.MOBILITY_CRM_SERVICE_ACCOUNT_FILE;
  const subjectFile=env.MOBILITY_CRM_FEDERATION_SUBJECT_FILE,audience=env.MOBILITY_CRM_FEDERATION_AUDIENCE,sa=env.MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT;
  const modes=[tokenFile,keyFile,subjectFile].filter(Boolean);
  if(!workbookId||modes.length!==1||!isAbsolute(modes[0]!)||(!subjectFile&&(audience||sa))||(subjectFile&&(!audience||!sa)))throw new CrmReadError("INVALID_CONFIGURATION");
  const token=subjectFile?federatedSheetsToken({audience:audience!,serviceAccount:sa!,subject:()=>readPrivateFile(subjectFile,16384)}):
    keyFile?serviceAccountToken({load:()=>readPrivateFile(keyFile,32768)}):async()=>(await readPrivateFile(tokenFile!,8192)).trim();
  return new GoogleSheetsReader({workbookId,token});
}
