// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Pure matching of reviewed vehicle and buyer requirement snapshots. No external actions.
import {MAX_CENTS} from "./finance.ts";
import {summarizeInventory,type StockItem} from "./vehicle-inventory.ts";
type VehicleType="van"|"car";
type Fuel="diesel"|"petrol"|"hybrid"|"electric";
type Candidate=Readonly<{stock:StockItem;type:VehicleType;make:string;model:string;year:number;odometerKm:number;
 fuel:Fuel;verifiedTotalBuyerPriceCents:number|null;verifiedPayloadKg:number|null}>;
export type BuyerDemand=Readonly<{id:string;clientId:string;type:VehicleType;maximumBuyerPriceCents:number;
 maximumKm:number;minimumYear:number;preferredMake:string|null;preferredModel:string|null;
 allowedFuels:readonly Fuel[];minimumPayloadKg:number|null;status:"open"|"paused"|"closed"}>;
function integer(v:number,min:number,max:number,name:string){
 if(!Number.isSafeInteger(v)||v<min||v>max)throw new RangeError(name+" outside permitted range");
 return v;
}
function id(v:string){
 if(typeof v!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(v))throw new RangeError("invalid identifier");
}
function normalized(v:string){
 if(typeof v!=="string"||!v.trim()||v.length>100||/[\u0000-\u001f]/.test(v))throw new RangeError("invalid vehicle label");
 return v.normalize("NFKC").trim().toLowerCase();
}
const fuels:readonly Fuel[]=["diesel","petrol","hybrid","electric"];
export function matchBuyerDemand(d:BuyerDemand,candidates:readonly Candidate[],asOf:string,limit:number=20){
 id(d.id);id(d.clientId);
 if(!["open","paused","closed"].includes(d.status)||!["van","car"].includes(d.type))throw new RangeError("invalid demand");
 integer(d.maximumBuyerPriceCents,1,MAX_CENTS,"maximumBuyerPriceCents");
 integer(d.maximumKm,0,10000000,"maximumKm");
 integer(d.minimumYear,1900,2100,"minimumYear");
 integer(limit,1,100,"limit");
 if(d.minimumPayloadKg!==null)integer(d.minimumPayloadKg,0,100000,"minimumPayloadKg");
 const make=d.preferredMake===null?null:normalized(d.preferredMake);
 const model=d.preferredModel===null?null:normalized(d.preferredModel);
 if(!Array.isArray(d.allowedFuels)||d.allowedFuels.length>fuels.length||new Set(d.allowedFuels).size!==d.allowedFuels.length||d.allowedFuels.some(f=>!fuels.includes(f)))throw new RangeError("invalid fuels");
 if(!Array.isArray(candidates)||candidates.length>5000)throw new RangeError("invalid candidate snapshot");
 const records:readonly Candidate[]=candidates;
 // Reuse inventory validation for stock identity, mode, revision and temporal consistency.
 summarizeInventory(records.map(c=>c.stock),asOf,MAX_CENTS,30);
 const matches:{stockId:string;mode:StockItem["mode"];buyerPriceCents:number;budgetHeadroomCents:number;
  year:number;odometerKm:number;preferenceScore:number}[]=[];
 const excluded:Record<string,number>={unavailable:0,type:0,priceUnknown:0,budget:0,mileage:0,year:0,fuel:0,payloadUnknown:0,payload:0};
 for(const c of records){
   if(!["van","car"].includes(c.type)||!fuels.includes(c.fuel))throw new RangeError("invalid candidate vehicle");
   const cm=normalized(c.make),mod=normalized(c.model);
   integer(c.year,1900,2100,"year");integer(c.odometerKm,0,10000000,"odometerKm");
   if(c.verifiedTotalBuyerPriceCents!==null)integer(c.verifiedTotalBuyerPriceCents,1,MAX_CENTS,"buyerPrice");
   if(c.verifiedPayloadKg!==null)integer(c.verifiedPayloadKg,0,100000,"verifiedPayloadKg");
   if(c.stock.status!=="listed"){excluded.unavailable!++;continue;}
   if(c.type!==d.type){excluded.type!++;continue;}
   if(c.verifiedTotalBuyerPriceCents===null){excluded.priceUnknown!++;continue;}
   if(c.verifiedTotalBuyerPriceCents>d.maximumBuyerPriceCents){excluded.budget!++;continue;}
   if(c.odometerKm>d.maximumKm){excluded.mileage!++;continue;}
   if(c.year<d.minimumYear){excluded.year!++;continue;}
   if(d.allowedFuels.length&&!d.allowedFuels.includes(c.fuel)){excluded.fuel!++;continue;}
   if(d.minimumPayloadKg!==null){
     if(c.verifiedPayloadKg===null){excluded.payloadUnknown!++;continue;}
     if(c.verifiedPayloadKg<d.minimumPayloadKg){excluded.payload!++;continue;}
   }
   if(d.status!=="open")continue;
   matches.push({stockId:c.stock.id,mode:c.stock.mode,buyerPriceCents:c.verifiedTotalBuyerPriceCents,
     budgetHeadroomCents:d.maximumBuyerPriceCents-c.verifiedTotalBuyerPriceCents,
     year:c.year,odometerKm:c.odometerKm,preferenceScore:Number(make!==null&&cm===make)+Number(model!==null&&mod===model)});
 }
 // Soft preferences first, then price, mileage, newer year and stable ID. No commission-based ranking.
 matches.sort((a,b)=>b.preferenceScore-a.preferenceScore||a.buyerPriceCents-b.buyerPriceCents||
   a.odometerKm-b.odometerKm||b.year-a.year||(a.stockId<b.stockId?-1:a.stockId>b.stockId?1:0));
 return {demandId:d.id,asOf,status:d.status,currency:"EUR",priceBasis:"reviewed-total-buyer-price",
  totalMatches:matches.length,matches:matches.slice(0,limit),excluded,
  requiresReview:true,basis:"provided-records-only",
  excludes:["market search","availability verification","mechanical inspection","tax calculation","contact or reservation"]};
}
