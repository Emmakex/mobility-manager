import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";

const flags="--dns-result-order=ipv4first --no-network-family-autoselection";
const node="/opt/mobility-runtime/node/bin/node";
const read=(path:string)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("reader launch profiles preserve the certified IPv4 flags and exact roles",()=>{
  for(const [path,script] of [
    ["deploy/runtime/mobility-crm-dashboard.service","/opt/mobility-dashboard/app/src/runtime/crm-dashboard-worker.ts"],
    ["deploy/runtime/mobility-crm-health.service","/opt/mobility-runtime/app/scripts/runtime-health.ts --supervise"],
    ["scripts/install-remote-records.sh","/opt/mobility-records/app/src/runtime/crm-dashboard-worker.ts"],
    ["deploy/runtime/writer/mobility-client-grid.service","/opt/mobility-client-writer/app/src/runtime/client-grid-runtime.ts"]
  ])assert.ok(read(path).split("\n").includes("ExecStart="+node+" "+flags+" --experimental-strip-types "+script),path);
  assert.ok(read("scripts/install-remote-records.sh").includes("Environment=MOBILITY_REMOTE_RECORDS=enabled"));
  assert.ok(!read("deploy/runtime/mobility-connection-gateway.service").includes(flags));
  assert.ok(read("deploy/runtime/writer/mobility-client-review.service").split("\n").includes("ExecStart="+node+" "+flags+" --experimental-strip-types /opt/mobility-client-writer/app/src/runtime/client-review-runtime.ts"));
  assert.ok(read("deploy/runtime/writer/mobility-client-review.service").split("\n").includes("RestrictAddressFamilies=AF_UNIX AF_INET"));
});

test("pinned Node accepts the scoped startup flags",()=>{
  const output=execFileSync(process.execPath,flags.split(" ").concat(["-e","const dns=require('node:dns');const net=require('node:net');console.log(dns.getDefaultResultOrder(),net.getDefaultAutoSelectFamily())"]),{encoding:"utf8"});
  assert.equal(output.trim(),"ipv4first false");
});
