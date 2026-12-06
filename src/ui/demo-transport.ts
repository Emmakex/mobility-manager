// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Fixed synthetic scenarios, not real quotations or a live booking interface.
import {estimateTransportOperation,type TransportOperationInput} from "../domain/transport-operation.ts";
import {draftTransportQuote} from "../domain/transport-commercial-quote.ts";
export function demoTransport(){
 const input:TransportOperationInput={loadedMetres:60000,emptyMetres:40000,drivingMinutes:120,serviceMinutes:60,
   fuelMlPerKm:85,fuelPriceCentsPerLitre:160,maintenanceCentsPerKm:8,depreciationCentsPerKm:10,tollParkingCents:500,
   otherDirectCents:0,monthlyFixedCents:50000,monthlyProductiveMinutes:9600,ownerHourlyCents:1800,
   targetMarginBps:2000,proposedRevenueCents:12500};
 const estimate=estimateTransportOperation(input);
 const quotes=[1000,2000,3500].map(discountBps=>draftTransportQuote({operation:input,
   listPriceCents:15000,discountBps,minimumMarginBps:1000,vatRateBps:2100,issuedOn:"2026-12-06",validDays:7}));
 return {source:"synthetic-fixtures" as const,input,estimate,quotes,executable:false as const};
}
