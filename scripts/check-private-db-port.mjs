// Verify actual Docker state. EXPOSE with null bindings is not a published host port.
import {readFileSync} from "node:fs";
export function isPrivateDb(state){
  if(!state||state.running!==true||state.publishAll!==false||typeof state.networkMode!=="string"||
    state.networkMode!=="mobility-identity-staging_identity")return false;
  const bindings=state.bindings;
  const ports=state.ports;
  if(bindings!==null&&(typeof bindings!=="object"||Array.isArray(bindings)||Object.keys(bindings).length!==0))return false;
  return !!ports&&typeof ports==="object"&&!Array.isArray(ports)&&Object.values(ports).every(v=>v===null||Array.isArray(v)&&v.length===0);
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
  try{if(!isPrivateDb(JSON.parse(readFileSync(0,"utf8"))))process.exitCode=1;}catch{process.exitCode=1;}
}
