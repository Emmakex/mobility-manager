import {isAbsolute,join} from "node:path";
import {GoogleSheetsReader} from "./google-sheets.ts";
import {CrmReadError} from "./reader.ts";
import {readPrivateFile} from "../auth/private-file.ts";
import {serviceAccountToken} from "../auth/google-service-account.ts";
import {federatedSheetsToken} from "../auth/google-federation.ts";
import {privateIssuerSubject} from "../auth/private-issuer.ts";

// Exactly one explicit credential mode; no ambient Application Default Credentials.
export function privateSheetsReader(env:NodeJS.ProcessEnv=process.env){
  const workbookId=env.MOBILITY_CRM_WORKBOOK_ID,tokenFile=env.MOBILITY_CRM_TOKEN_FILE,keyFile=env.MOBILITY_CRM_SERVICE_ACCOUNT_FILE;
  const subjectFile=env.MOBILITY_CRM_FEDERATION_SUBJECT_FILE,issuerDir=env.MOBILITY_CRM_ISSUER_DIR;
  const audience=env.MOBILITY_CRM_FEDERATION_AUDIENCE,sa=env.MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT;
  const modes=[tokenFile,keyFile,subjectFile,issuerDir].filter(Boolean);
  const federation=Boolean(subjectFile||issuerDir);
  if(!workbookId||modes.length!==1||!isAbsolute(modes[0]!)||(!federation&&(audience||sa))||(federation&&(!audience||!sa)))throw new CrmReadError("INVALID_CONFIGURATION");
  const subject=issuerDir?privateIssuerSubject({
    loadClient:()=>readPrivateFile(join(issuerDir,"client.json"),32768),
    loadIdentity:()=>readPrivateFile(join(issuerDir,"public-identity.json"),32768),
    loadCa:()=>readPrivateFile(join(issuerDir,"tls.crt"),32768)
  }):async()=>readPrivateFile(subjectFile!,16384);
  const token=federation?federatedSheetsToken({audience:audience!,serviceAccount:sa!,subject}):
    keyFile?serviceAccountToken({load:()=>readPrivateFile(keyFile,32768)}):async()=>(await readPrivateFile(tokenFile!,8192)).trim();
  return new GoogleSheetsReader({workbookId,token});
}
