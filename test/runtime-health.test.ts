import assert from "node:assert/strict";
import {test} from "node:test";
import {privateSheetsReader} from "../src/crm/private-config.ts";
import {assertLiveCrmHealth,healthErrorCode} from "../src/crm/health.ts";
import {CrmReadError} from "../src/crm/reader.ts";
import type {CrmReader} from "../src/crm/reader.ts";

const env={MOBILITY_CRM_WORKBOOK_ID:"synthetic_fixture_workbook_00000000",MOBILITY_CRM_ISSUER_DIR:"/tmp/issuer-fixture",MOBILITY_CRM_FEDERATION_AUDIENCE:"//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/mobility-test/providers/oidc-test",MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT:"mobility-crm-reader@fixture-project.iam.gserviceaccount.com"};
const err=(code:string)=>(e:unknown)=>e instanceof CrmReadError&&e.code===code;
test("local issuer mode is explicit and exclusive",()=>{
  assert.ok(privateSheetsReader(env));
  for(const extra of [{MOBILITY_CRM_TOKEN_FILE:"/tmp/token"},{MOBILITY_CRM_SERVICE_ACCOUNT_FILE:"/tmp/key"},{MOBILITY_CRM_FEDERATION_SUBJECT_FILE:"/tmp/assertion"},{MOBILITY_CRM_ISSUER_DIR:"relative"},{MOBILITY_CRM_FEDERATION_AUDIENCE:undefined}])assert.throws(()=>privateSheetsReader({...env,...extra}),err("INVALID_CONFIGURATION"));
});
test("local issuer missing files fail before Google request",async()=>{await assert.rejects(()=>privateSheetsReader({...env,MOBILITY_CRM_ISSUER_DIR:"/nonexistent/mobility-fixture"}).dashboard(),err("FEDERATION_SUBJECT_UNAVAILABLE"));});
function reader(data:Record<string,unknown>):CrmReader{
  return {dashboard:()=>data,listClients:()=>({}),listOpportunities:()=>({}),listInventory:()=>({})};
}
test("health requires actual real-source marker and correct capacity",async()=>{
  await assertLiveCrmHealth(reader({source:"google-sheets",actualResultsAvailable:true,capacityPerTab:300}));
  for(const data of [{source:"synthetic",actualResultsAvailable:true,capacityPerTab:300},{source:"google-sheets",actualResultsAvailable:false,capacityPerTab:300},{source:"google-sheets",actualResultsAvailable:true,capacityPerTab:301}])await assert.rejects(()=>assertLiveCrmHealth(reader(data)),err("LIVE_READ_INVALID"));
});
test("health errors are redacted",()=>{
  assert.equal(healthErrorCode(new Error("secret")), "HEALTH_CHECK_FAILED");
  assert.equal(healthErrorCode(new CrmReadError("ISSUER_DENIED")),"ISSUER_DENIED");
  assert.equal(healthErrorCode(new CrmReadError("private secret")),"HEALTH_CHECK_FAILED");
});
