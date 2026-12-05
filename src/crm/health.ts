import type {CrmReader} from "./reader.ts";
import {CrmReadError} from "./reader.ts";

export async function assertLiveCrmHealth(reader:CrmReader):Promise<void>{
  const data=await reader.dashboard();
  if(data.source!=="google-sheets"||data.actualResultsAvailable!==true||data.capacityPerTab!==300)throw new CrmReadError("LIVE_READ_INVALID");
}
// No records, URLs, credentials or provider error body leave the health process.
export function healthErrorCode(error:unknown):string{
  return error instanceof CrmReadError&&/^[A-Z][A-Z0-9_]{2,64}$/.test(error.code)?error.code:"HEALTH_CHECK_FAILED";
}
