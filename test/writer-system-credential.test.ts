// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import assert from "node:assert/strict";
import {test} from "node:test";
import {validCredentialMetadata} from "../src/auth/writer-system-credential.ts";

test("systemd credential accepts only expected owner read-only or root ACL mask",()=>{
 assert.equal(validCredentialMetadata(61123,61123,0o100400,61123),true);
 assert.equal(validCredentialMetadata(0,0,0o100440,61123),true);
 for(const [u,g,m,p] of [[0,0,0o400,0],[0,0,0o444,61123],[0,42,0o440,61123],[61123,61123,0o600,61123],[61124,61123,0o400,61123],[61123,61123,0o440,61123],[0,0,0o640,61123],[0,0,0o4440,61123]]){
  assert.equal(validCredentialMetadata(u!,g!,m!,p!),false);
 }
});
