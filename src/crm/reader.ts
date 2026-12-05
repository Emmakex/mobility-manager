import type {Line,Page} from "./synthetic.ts";
export interface CrmReader {
  dashboard(): Promise<Record<string,unknown>> | Record<string,unknown>;
  listClients(p:Page,line?:Line): Promise<Record<string,unknown>> | Record<string,unknown>;
  listOpportunities(p:Page,line?:Line): Promise<Record<string,unknown>> | Record<string,unknown>;
  listInventory(p:Page,kind?:"Furgoneta"|"Turismo"): Promise<Record<string,unknown>> | Record<string,unknown>;
}
export class CrmReadError extends Error {
  readonly code: string;
  constructor(code:string) {super("CRM read unavailable");this.name="CrmReadError";this.code=code;}
}
