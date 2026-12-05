// Synthetic fixtures only. No live CRM, credentials or network.
export type Line = "Transportes" | "Automoción";
export type ClientRecord = {id: string; name: string; line: Line; state: "Identificado" | "Cualificado"};
export type OpportunityRecord = {id: string; clientId: string; line: Line; stage: "Identificada" | "Ganada"; expectedCents: number};
export type InventoryRecord = {id: string; kind: "Furgoneta" | "Turismo"; state: "En evaluación" | "Disponible"; askingCents: number};
const clients: readonly ClientRecord[] = Object.freeze([
  {id: "DEMO-CLI-001", name: "Empresa sintética A", line: "Transportes", state: "Cualificado"},
  {id: "DEMO-CLI-002", name: "Empresa sintética B", line: "Automoción", state: "Identificado"},
]);
const opportunities: readonly OpportunityRecord[] = Object.freeze([
  {id: "DEMO-OPP-001", clientId: "DEMO-CLI-001", line: "Transportes", stage: "Identificada", expectedCents: 25_000},
  {id: "DEMO-OPP-002", clientId: "DEMO-CLI-002", line: "Automoción", stage: "Identificada", expectedCents: 900_000},
]);
const inventory: readonly InventoryRecord[] = Object.freeze([
  {id: "DEMO-STK-001", kind: "Furgoneta", state: "En evaluación", askingCents: 950_000},
  {id: "DEMO-STK-002", kind: "Turismo", state: "Disponible", askingCents: 800_000},
]);
export type Page = {offset: number; limit: number};
function page<T extends object>(items: readonly T[], p: Page) {
  if (!Number.isSafeInteger(p.offset) || p.offset < 0 || p.offset > 10_000 ||
      !Number.isSafeInteger(p.limit) || p.limit < 1 || p.limit > 50) throw new RangeError("Invalid page");
  const rows = items.slice(p.offset, p.offset + p.limit).map(row => ({...row}));
  const next = p.offset + rows.length;
  return {source: "synthetic-fixtures", asOf: new Date().toISOString(), rows, total: items.length,
    nextOffset: next < items.length ? next : null};
}
export function listClients(p: Page, line?: Line) {
  return page(clients.filter(x => !line || x.line === line), p);
}
export function listOpportunities(p: Page, line?: Line) {
  return page(opportunities.filter(x => !line || x.line === line), p);
}
export function listInventory(p: Page, kind?: InventoryRecord["kind"]) {
  return page(inventory.filter(x => !kind || x.kind === kind), p);
}
export function dashboard() {
  return {source: "synthetic-fixtures", asOf: new Date().toISOString(), currency: "EUR",
    lines: (["Transportes", "Automoción"] as const).map(line => ({
      line, clients: clients.filter(x => x.line === line).length,
      opportunities: opportunities.filter(x => x.line === line).length,
      openExpectedCents: opportunities.filter(x => x.line === line && x.stage !== "Ganada").reduce((sum,x)=>sum+x.expectedCents,0),
    })), inventoryCount: inventory.length, actualResultsAvailable: false};
}
