// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure, integer-cent EUR estimates. No VAT, tax or external side effects.
export const MAX_CENTS = 100_000_000;
export const MAX_METRES = 10_000_000;
export const MAX_MINUTES = 100_000;

function integer(value: number, min: number, max: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(field + " outside permitted integer range");
  }
  return value;
}
function money(value: number, field: string): number {
  return integer(value, 0, MAX_CENTS, field);
}
function ratio(n: number, d: number, factor: number): number | null {
  if (d === 0) return null;
  const sign = n < 0 ? -1n : 1n;
  const abs = BigInt(Math.abs(n)) * BigInt(factor);
  const divisor = BigInt(d);
  return Number(sign * ((2n * abs + divisor) / (2n * divisor)));
}

export type TransportInput = {
  revenueCents: number; fuelCents: number; tollParkingCents: number;
  otherDirectCents: number; totalMetres: number; durationMinutes: number;
};
export function transportMargin(x: TransportInput) {
  const revenueCents = money(x.revenueCents, "revenueCents");
  const directCostCents = money(x.fuelCents, "fuelCents")
    + money(x.tollParkingCents, "tollParkingCents") + money(x.otherDirectCents, "otherDirectCents");
  const metres = integer(x.totalMetres, 0, MAX_METRES, "totalMetres");
  const minutes = integer(x.durationMinutes, 0, MAX_MINUTES, "durationMinutes");
  const marginCents = revenueCents - directCostCents;
  return {currency: "EUR", taxBasis: "net-of-VAT", revenueCents, directCostCents, marginCents,
    marginBps: ratio(marginCents, revenueCents, 10_000),
    marginPerKmCents: ratio(marginCents, metres, 1_000),
    marginPerHourCents: ratio(marginCents, minutes, 60),
    excludes: ["indirect overhead", "income tax", "depreciation", "owner remuneration"]};
}

export type QuoteInput = {
  directCostCents: number; allocatedOverheadCents: number; targetMarginBps: number;
};
export function transportQuote(x: QuoteInput) {
  const directCostCents = money(x.directCostCents, "directCostCents");
  const allocatedOverheadCents = money(x.allocatedOverheadCents, "allocatedOverheadCents");
  const targetMarginBps = integer(x.targetMarginBps, 0, 9_000, "targetMarginBps");
  const costCents = directCostCents + allocatedOverheadCents;
  if (costCents === 0) throw new RangeError("A positive cost basis is required");
  const divisor = BigInt(10_000 - targetMarginBps);
  const price = (BigInt(costCents) * 10_000n + divisor - 1n) / divisor;
  return {currency: "EUR", taxBasis: "net-of-VAT", costCents, targetMarginBps,
    suggestedPriceCents: Number(price), contributionCents: Number(price) - costCents,
    estimateOnly: true};
}

export type PurchaseInput = {
  purchaseCents: number; reconditioningCents: number; paperworkCents: number;
  advertisingCents: number; warrantyReserveCents: number; otherCents: number;
  expectedSaleCents: number;
};
export function evaluatePurchase(x: PurchaseInput) {
  const totalCostCents = money(x.purchaseCents, "purchaseCents")
    + money(x.reconditioningCents, "reconditioningCents")
    + money(x.paperworkCents, "paperworkCents")
    + money(x.advertisingCents, "advertisingCents")
    + money(x.warrantyReserveCents, "warrantyReserveCents")
    + money(x.otherCents, "otherCents");
  const expectedSaleCents = money(x.expectedSaleCents, "expectedSaleCents");
  const marginCents = expectedSaleCents - totalCostCents;
  return {currency: "EUR", taxBasis: "net-of-VAT", totalCostCents, expectedSaleCents, marginCents,
    marginOnCostBps: ratio(marginCents, totalCostCents, 10_000),
    marginOnSaleBps: ratio(marginCents, expectedSaleCents, 10_000),
    breakEvenSaleCents: totalCostCents, estimateOnly: true,
    excludes: ["indirect overhead", "income tax", "unmodeled tax treatment"]};
}
