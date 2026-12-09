// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Denial-only probe. No Google token exchange, workbook ID or Sheets client.
import {CrmReadError} from "../crm/reader.ts";
export async function assertDisabledWriter(subject:()=>Promise<string>):Promise<void>{
 try{
  await subject();
 }catch(e){
  if(e instanceof CrmReadError&&e.code==="ISSUER_DENIED")return;
  throw Error("WRITER_DENIAL_INCONCLUSIVE");
 }
 throw Error("WRITER_UNEXPECTED_ASSERTION");
}
