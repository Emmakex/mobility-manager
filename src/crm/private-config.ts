import {open,constants} from "node:fs/promises";
import {isAbsolute} from "node:path";
import {GoogleSheetsReader} from "./google-sheets.ts";
import {CrmReadError} from "./reader.ts";

// Local staging only: an independently provisioned short-lived read-only access token.
// The tool never mints tokens, opens arbitrary URLs or accepts credentials from MCP arguments.
export function privateSheetsReader(env:NodeJS.ProcessEnv=process.env){
  const workbookId=env.MOBILITY_CRM_WORKBOOK_ID,tokenFile=env.MOBILITY_CRM_TOKEN_FILE;
  if(!workbookId||!tokenFile||!isAbsolute(tokenFile))throw new CrmReadError("INVALID_CONFIGURATION");
  return new GoogleSheetsReader({workbookId,token:async()=>{
    try{
      const handle=await open(tokenFile,constants.O_RDONLY|constants.O_NOFOLLOW);
      try{
        const stat=await handle.stat();
        if(!stat.isFile()||(stat.mode&0o077)!==0||stat.size>8192||stat.size<20||
          (typeof process.getuid==="function"&&stat.uid!==process.getuid()))throw new CrmReadError("INVALID_CREDENTIAL");
        return (await handle.readFile("utf8")).trim();
      }finally{await handle.close();}
    }catch{throw new CrmReadError("INVALID_CREDENTIAL");}
  }});
}
