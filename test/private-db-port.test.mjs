import assert from "node:assert/strict";
import {test} from "node:test";
import {isPrivateDb} from "../scripts/check-private-db-port.mjs";
const base={bindings:{},publishAll:false,networkMode:"mobility-identity-staging_identity",ports:{"5432/tcp":null},running:true};
test("unpublished database EXPOSE declaration accepted",()=>{assert.equal(isPrivateDb(base),true);assert.equal(isPrivateDb({...base,bindings:null}),true);});
test("actual host port bindings fail closed",()=>{assert.equal(isPrivateDb({...base,ports:{"5432/tcp":[{HostIp:"127.0.0.1",HostPort:"5432"}]}}),false);assert.equal(isPrivateDb({...base,bindings:{"5432/tcp":[{HostIp:"",HostPort:"5432"}]}}),false);});
test("host network, automatic publication and missing state rejected",()=>{for(const s of [{...base,networkMode:"host"},{...base,publishAll:true},{...base,ports:undefined},{...base,running:false},{...base,bindings:undefined},null])assert.equal(isPrivateDb(s),false);});
