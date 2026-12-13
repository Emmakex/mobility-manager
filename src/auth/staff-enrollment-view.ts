// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Exact private enrollment response; credentials only in the successful owner response.
import {z} from "zod";
import {enrollment} from "./staff-enrollment.ts";
import type {WebPrincipal} from "./web-access.ts";
export const staffNonce=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const uuid=z.string().uuid();
const schema=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("review"),input:enrollment,csrf:staffNonce}).strict(),
 z.object({kind:z.literal("review-required"),requestId:uuid}).strict(),
 z.object({kind:z.literal("created"),subject:uuid,input:enrollment,password:z.string().regex(/^[A-Za-z0-9_-]{32}!Aa7$/),requestId:uuid}).strict()
]);
export type StaffEnrollmentView=z.infer<typeof schema>;
export function parseStaffEnrollmentView(value:unknown):StaffEnrollmentView{
 return schema.parse(value);
}
export type StaffEnrollmentPort={
 begin:(p:WebPrincipal,session:string)=>string|Promise<string>;
 submit:(raw:string,session:string,currentOwner:()=>Promise<WebPrincipal|null>)=>Promise<StaffEnrollmentView>;
};
