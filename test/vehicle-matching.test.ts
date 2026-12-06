import test from "node:test";
import assert from "node:assert/strict";
import {matchBuyerDemand,type BuyerDemand} from "../src/domain/vehicle-matching.ts";
import type {StockItem} from "../src/domain/vehicle-inventory.ts";
const owned:StockItem={id:"STK-001",vehicleKey:"CAR-001",revision:0,enteredOn:"2026-12-01",lastEventOn:"2026-12-01",status:"listed",targetNetPriceCents:800000,buyerId:null,mode:"owned",purchaseCents:600000,investedDirectCents:50000};
const broker:StockItem={id:"STK-002",vehicleKey:"CAR-002",revision:0,enteredOn:"2026-12-01",lastEventOn:"2026-12-01",status:"listed",targetNetPriceCents:780000,buyerId:null,mode:"brokerage",commissionBps:500,investedDirectCents:10000};
const d:BuyerDemand={id:"DEM-001",clientId:"CLI-001",type:"van",maximumBuyerPriceCents:1000000,maximumKm:180000,minimumYear:2016,preferredMake:"Renault",preferredModel:"Trafic",allowedFuels:["diesel"],minimumPayloadKg:800,status:"open"};
type Candidate=Parameters<typeof matchBuyerDemand>[1][number];
const a:Candidate={stock:owned,type:"van",make:"Renault",model:"Trafic",year:2018,odometerKm:140000,fuel:"diesel",verifiedTotalBuyerPriceCents:950000,verifiedPayloadKg:950};
const b:Candidate={...a,stock:broker,make:"Ford",model:"Transit",verifiedTotalBuyerPriceCents:900000};
const run=(xs:readonly Candidate[],demand=d,limit=20)=>matchBuyerDemand(demand,xs,"2026-12-06",limit);
test("ranks buyer preferences ahead of price without favoring commission",()=>{
 const r=run([b,a]);assert.deepEqual(r.matches.map(x=>x.stockId),["STK-001","STK-002"]);
 assert.equal(r.matches[0]?.budgetHeadroomCents,50000);assert.equal(r.totalMatches,2);
 assert.deepEqual(run([a,b]),r);
});
test("uses verified total buyer price, never net listing price for affordability",()=>{
 const r=run([{...a,verifiedTotalBuyerPriceCents:1100000},{...b,verifiedTotalBuyerPriceCents:null}]);
 assert.equal(r.totalMatches,0);assert.equal(r.excluded.budget,1);assert.equal(r.excluded.priceUnknown,1);
});
test("blocks reserved units, incompatible type, fuel, mileage and age",()=>{
 const cases:readonly [Candidate,string][]=[
  [{...a,stock:{...owned,status:"reserved",buyerId:"CLI-002"}},"unavailable"],
  [{...a,type:"car"},"type"],[{...a,fuel:"petrol"},"fuel"],
  [{...a,odometerKm:180001},"mileage"],[{...a,year:2015},"year"]];
 for(const [x,reason] of cases){const r=run([x]);assert.equal(r.totalMatches,0);assert.equal(r.excluded[reason],1);}
});
test("requires known sufficient payload when requested",()=>{
 assert.equal(run([{...a,verifiedPayloadKg:null}]).excluded.payloadUnknown,1);
 assert.equal(run([{...a,verifiedPayloadKg:799}]).excluded.payload,1);
 assert.equal(run([{...a,verifiedPayloadKg:800}]).totalMatches,1);
});
test("inactive demand produces no suggestions and result limit preserves count",()=>{
 assert.equal(run([a,b],{...d,status:"paused"}).totalMatches,0);
 const r=run([a,b],d,1);assert.equal(r.totalMatches,2);assert.equal(r.matches.length,1);
});
test("rejects duplicated vehicles, invalid requirements and unreviewed dates",()=>{
 assert.throws(()=>run([a,a]),RangeError);
 assert.throws(()=>run([a],{...d,maximumBuyerPriceCents:0}),RangeError);
 assert.throws(()=>run([a],{...d,allowedFuels:["diesel","diesel"]}),RangeError);
 assert.throws(()=>run([{...a,stock:{...owned,lastEventOn:"2026-12-07"}}]),RangeError);
});
