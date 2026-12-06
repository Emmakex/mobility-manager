// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Independent fictional automotive examples; no market search, title or transaction.
import {summarizeInventory,type StockItem} from "../domain/vehicle-inventory.ts";
import {appraiseVehicle,type AppraisalInput} from "../domain/vehicle-appraisal.ts";
import {matchBuyerDemand,type BuyerDemand} from "../domain/vehicle-matching.ts";
import {proposeVehicleSale,type SaleInput} from "../domain/vehicle-sale.ts";
export function demoInventory(){
 const asOf="2026-12-06";
 const own:StockItem={id:"DEMO-STK-001",vehicleKey:"DEMO-CAR-001",revision:0,enteredOn:"2026-11-01",lastEventOn:"2026-11-01",status:"listed",targetNetPriceCents:950000,buyerId:null,mode:"owned",purchaseCents:600000,investedDirectCents:100000};
 const broker:StockItem={id:"DEMO-STK-002",vehicleKey:"DEMO-CAR-002",revision:0,enteredOn:"2026-12-01",lastEventOn:"2026-12-01",status:"listed",targetNetPriceCents:1200000,buyerId:null,mode:"brokerage",commissionBps:500,investedDirectCents:15000};
 const stock=[own,broker];
 const inventory=summarizeInventory(stock,asOf,1000000,30);
 const appraisalInput:AppraisalInput={asOf,maximumAgeDays:30,
  comparables:[{id:"DEMO-CMP-1",askingPriceCents:900000,adjustmentCents:0,observedOn:"2026-12-01"},{id:"DEMO-CMP-2",askingPriceCents:1050000,adjustmentCents:-50000,observedOn:"2026-12-02"},{id:"DEMO-CMP-3",askingPriceCents:1100000,adjustmentCents:0,observedOn:"2026-12-03"}],
  saleDiscountBps:500,targetMarginBps:1500,maximumCapitalCents:1000000,
  purchase:{purchaseCents:600000,reconditioningCents:60000,paperworkCents:35000,advertisingCents:15000,warrantyReserveCents:40000,otherCents:0},storageCostPerDayCents:500,holdingDays:30};
 const demand:BuyerDemand={id:"DEMO-DEM-001",clientId:"DEMO-BUYER-001",type:"van",maximumBuyerPriceCents:1000000,maximumKm:180000,minimumYear:2016,preferredMake:null,preferredModel:null,allowedFuels:["diesel"],minimumPayloadKg:800,status:"open"};
 type Candidate=Parameters<typeof matchBuyerDemand>[1][number];
 const candidates:Candidate[]=[{stock:own,type:"van",make:"Marca ficticia A",model:"Modelo A",year:2018,odometerKm:140000,fuel:"diesel",verifiedTotalBuyerPriceCents:990000,verifiedPayloadKg:950},
  {stock:broker,type:"van",make:"Marca ficticia B",model:"Modelo B",year:2019,odometerKm:120000,fuel:"diesel",verifiedTotalBuyerPriceCents:null,verifiedPayloadKg:900}];
 const matching=matchBuyerDemand(demand,candidates,asOf);
 // Separate hypothetical closing examples, not changes to the inventory snapshot.
 const saleOwn:StockItem={...own,id:"DEMO-CLOSE-001",vehicleKey:"DEMO-CLOSE-CAR-001",status:"reserved",buyerId:"DEMO-BUYER-002",revision:2,lastEventOn:"2026-12-01"};
 const saleBroker:StockItem={...broker,id:"DEMO-CLOSE-002",vehicleKey:"DEMO-CLOSE-CAR-002",status:"reserved",buyerId:"DEMO-BUYER-002",revision:2};
 const saleInput:SaleInput={saleId:"DEMO-SALE-001",buyerId:"DEMO-BUYER-002",stock:saleOwn,expectedRevision:2,closedOn:"2026-12-02",vehicleNetPriceCents:950000,additionalDirectCents:15000,warrantyReserveCents:40000,reviewedTaxCents:0,dueOn:"2026-12-15",asOf,receipts:[{id:"DEMO-REC-001",on:"2026-12-03",amountCents:200000}]};
 const sales=[proposeVehicleSale(saleInput),proposeVehicleSale({...saleInput,saleId:"DEMO-SALE-002",stock:saleBroker,vehicleNetPriceCents:1200000,additionalDirectCents:0,warrantyReserveCents:0,reviewedTaxCents:12600,receipts:[]})];
 return {source:"synthetic-fixtures" as const,executable:false as const,stock,inventory,appraisalInput,appraisal:appraiseVehicle(appraisalInput),demand,candidates,matching,sales};
}
