// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import assert from "node:assert/strict";
import {test} from "node:test";
import {CrmReadError} from "../src/crm/reader.ts";
import {assertDisabledWriter} from "../src/auth/writer-denial.ts";

test("disabled writer probe accepts only explicit issuer denial and calls once",async()=>{
 let calls=0;
 await assertDisabledWriter(async()=>{calls++;throw new CrmReadError("ISSUER_DENIED");});
 assert.equal(calls,1);
});
test("disabled writer probe rejects any issued assertion without exposing it",async()=>{
 await assert.rejects(assertDisabledWriter(async()=>"synthetic-secret-jwt"),{message:"WRITER_UNEXPECTED_ASSERTION"});
});
test("disabled writer probe does not confuse network, TLS or configuration failure with denial",async()=>{
 for(const error of [new CrmReadError("ISSUER_UNAVAILABLE"),new CrmReadError("ISSUER_INVALID_CONFIG"),new Error("private diagnostic")]){
  await assert.rejects(assertDisabledWriter(async()=>{throw error;}),{message:"WRITER_DENIAL_INCONCLUSIVE"});
 }
});
