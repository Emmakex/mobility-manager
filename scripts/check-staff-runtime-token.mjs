// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// Disposable hosted CI only; never output a token or credential.
import {readFileSync} from "node:fs";
import {createStaffTokenSupplier} from "../src/auth/staff-token-provider.ts";
try{
 if(process.env.GITHUB_ACTIONS!=="true"||process.env.RUNNER_ENVIRONMENT!=="github-hosted")throw Error();
 const input=JSON.parse(readFileSync(0,"utf8"));
 await createStaffTokenSupplier(input)();
 console.log("MOBILITY_STAFF_RUNTIME_TOKEN_CONTRACT_OK");
}catch{process.exitCode=1;}
