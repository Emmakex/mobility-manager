// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// One-shot private read only. Never print data, identifiers, tokens or provider bodies.
import {privateSheetsReader} from "../src/crm/private-config.ts";
import {CrmReadError} from "../src/crm/reader.ts";
try{
 await privateSheetsReader().validatedClientGrid();
 console.log("MOBILITY_CLIENT_GRID_READ_OK");
 console.log("NO_CRM_WRITES");
}catch(e){
 const safe=new Set(["INVALID_CONFIGURATION","INVALID_CREDENTIAL","ACCESS_DENIED","RATE_LIMITED","INVALID_PROVIDER_REQUEST","WORKBOOK_NOT_FOUND","PROVIDER_UNAVAILABLE","PROVIDER_TIMEOUT","INVALID_RESPONSE","RESPONSE_TOO_LARGE","CLIENT_GRID_VALIDATION_FAILED","CLIENT_GRID_RESPONSE","CLIENT_WORKBOOK_MISMATCH","CLIENT_GRID_VALIDATION","CLIENT_GRID_EFFECTIVE_MISMATCH","CLIENT_GRID_FORMULA","CLIENT_GRID_HEADER","CLIENT_GRID_SCHEMA","CLIENT_GRID_CAPACITY","CLIENT_GRID_DUPLICATE_ID"]);
 const code=e instanceof CrmReadError&&safe.has(e.code)?e.code:"CHECK_FAILED";
 console.error(JSON.stringify({ok:false,code}));
 process.exitCode=1;
}
