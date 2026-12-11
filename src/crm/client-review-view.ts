// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Minimal presentation contract. Neither this view nor IPC grants authorization.
import {z} from "zod";
import type {WebPrincipal} from "../auth/web-access.ts";
export const reviewNonce=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const change=z.object({field:z.enum(["ID cliente","Nombre o empresa","Línea","Estado"]),before:z.string().max(160).nullable(),after:z.string().min(1).max(160)});
const view=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("review"),csrf:reviewNonce,plan:z.object({changes:z.array(change).min(1).max(4)})}),
 z.object({kind:z.literal("outcome"),outcome:z.object({requestId:z.string().uuid(),transport:z.enum(["acknowledged","uncertain"]),observation:z.enum(["expected-state-observed","prior-state-observed","conflict","unavailable"])})})
]);
export type ClientReviewView=
 | {kind:"review";csrf:string;plan:{changes:{field:string;before:string|null;after:string}[]}}
 | Extract<z.infer<typeof view>,{kind:"outcome"}>;
export function parseClientReviewView(raw:unknown):ClientReviewView{return view.parse(raw);}
export type ClientReviewPort={
 begin:(p:WebPrincipal,session:string)=>string|Promise<string>;
 submit:(raw:string,session:string,currentOwner:()=>Promise<WebPrincipal|null>)=>Promise<ClientReviewView>;
};
