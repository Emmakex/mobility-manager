import {join,isAbsolute} from "node:path";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {InMemoryTransport} from "@modelcontextprotocol/sdk/inMemory.js";
import {readPrivateFile} from "../src/auth/private-file.ts";
import {privateIssuerSubject} from "../src/auth/private-issuer.ts";
import {federatedSheetsToken} from "../src/auth/google-federation.ts";
import {GoogleSheetsReader} from "../src/crm/google-sheets.ts";
import {CrmReadError} from "../src/crm/reader.ts";
import {createReaderServer} from "../src/mcp/server.ts";
import {stat,readFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";

const dir=process.env.MOBILITY_IDENTITY_DIR;
const workbookId=process.env.MOBILITY_CRM_WORKBOOK_ID;
const audience=process.env.MOBILITY_CRM_FEDERATION_AUDIENCE;
const serviceAccount=process.env.MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT;
let stage="CONFIGURATION";
try{
  if(!dir||!isAbsolute(dir)||!workbookId||!audience||!serviceAccount||process.argv.slice(2).some(a=>a!=="--renew"))throw new CrmReadError("INVALID_CONFIGURATION");
  const st=await stat(dir);
  if(!st.isDirectory()||st.uid!==process.getuid?.()||(st.mode&0o077)!==0)throw new CrmReadError("INVALID_CONFIGURATION");
  // Existing staging operator config has an admin secret too. Project only the workload fields;
  // no admin API call or admin credentials are used by this smoke test.
  const source=privateIssuerSubject({
    loadClient:async()=>{const c=JSON.parse(await readPrivateFile(join(dir,"config.json"),32768));return JSON.stringify({clientId:c.clientId,clientSecret:c.clientSecret,issuer:c.issuer,audience:c.audience});},
    loadIdentity:()=>readPrivateFile(join(dir,"public-identity.json"),32768),
    loadCa:async()=>{const path=join(dir,"tls.crt");const s=await stat(path);if(!s.isFile()||s.size>32768||(s.mode&0o022)!==0)throw new CrmReadError("ISSUER_INVALID_CONFIG");return readFile(path,"utf8");}
  });
  let assertions=0;
  let lastAuthError="NONE";
  const token=federatedSheetsToken({audience,serviceAccount,subject:async()=>{const jwt=await source();assertions++;console.log("LOCAL_SIGNED_ASSERTION_OK");return jwt;}});
  const reader=new GoogleSheetsReader({workbookId,token:async()=>{try{return await token();}catch(e){lastAuthError=e instanceof CrmReadError?e.code:"AUTH_FAILED";throw e;}}});
  stage="LIVE_ADAPTER";
  const d=await reader.dashboard();
  if(d.source!=="google-sheets"||d.actualResultsAvailable!==true||d.capacityPerTab!==300)throw new CrmReadError("LIVE_READ_INVALID");
  console.log("OVH_FEDERATED_SHEETS_READ_OK");
  stage="LIVE_MCP";
  const client=new Client({name:"mobility-private-smoke",version:"0.1.0"});
  const server=createReaderServer(reader),[ct,stp]=InMemoryTransport.createLinkedPair();
  try{
    await server.connect(stp);await client.connect(ct);
    const list=await client.listTools();
    if(list.tools.length!==7)throw new CrmReadError("MCP_TOOL_CONTRACT_INVALID");
    async function check(name:string,args:Record<string,unknown>){
      const r=await client.callTool({name,arguments:args});
      if(r.isError||!r.structuredContent||(r.structuredContent as Record<string,unknown>).source!=="google-sheets"){
        throw new CrmReadError(lastAuthError!=="NONE"?lastAuthError:"LIVE_MCP_READ_FAILED");
      }
      console.log("LIVE_MCP_OK:"+name);
    }
    await check("mobility_get_dashboard",{});
    await check("crm_list_clients",{limit:1});
    await check("crm_list_opportunities",{limit:1});
    await check("vehicle_list_inventory",{limit:1});
    console.log("OVH_FEDERATED_MCP_READ_OK");
    if(process.argv.includes("--renew")){
      stage="LIVE_RENEWAL";
      const before=assertions;
      // Final token lifetime is 600s; same process must renew after its expiry.
      console.log("WAITING_FOR_REAL_TOKEN_EXPIRY");
      await delay(610000);
      await check("mobility_get_dashboard",{});
      if(assertions<=before)throw new CrmReadError("LIVE_RENEWAL_NOT_OBSERVED");
      console.log("OVH_FEDERATED_RENEWAL_OK");
    }
  }finally{await client.close();await server.close();}
  console.log("NO_PERSONAL_GOOGLE_CREDENTIALS_USED");
  console.log("NO_GOOGLE_SERVICE_ACCOUNT_KEYS_USED");
  console.log("NO_CRM_WRITES");
}catch(e){
  console.error(JSON.stringify({ok:false,stage,code:e instanceof CrmReadError?e.code:"CHECK_FAILED",...(e instanceof CrmReadError&&e.diagnostic?{diagnostic:e.diagnostic}:{})}));
  process.exitCode=1;
}
