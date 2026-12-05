import type {Line,Page} from "./synthetic.ts";
export interface CrmReader {
  dashboard(): Promise<Record<string,unknown>> | Record<string,unknown>;
  listClients(p:Page,line?:Line): Promise<Record<string,unknown>> | Record<string,unknown>;
  listOpportunities(p:Page,line?:Line): Promise<Record<string,unknown>> | Record<string,unknown>;
  listInventory(p:Page,kind?:"Furgoneta"|"Turismo"): Promise<Record<string,unknown>> | Record<string,unknown>;
}
export type ReadDiagnostic = {operation:"metadata"|"values"|"formulas";httpStatus?:number;networkCode?:string};
export class CrmReadError extends Error {
  readonly code: string;
  readonly diagnostic?:ReadDiagnostic;
  constructor(code:string,diagnostic?:ReadDiagnostic) {super("CRM read unavailable");this.name="CrmReadError";this.code=code;this.diagnostic=diagnostic;}
}
