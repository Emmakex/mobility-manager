import {join,isAbsolute} from "node:path";
import {lstat,readdir,readFile,writeFile} from "node:fs/promises";
import {X509Certificate} from "node:crypto";
import {z} from "zod";
import {readPrivateFile} from "../src/auth/private-file.ts";
const clientSchema=z.object({
  clientId:z.literal("mobility-workload"),clientSecret:z.string().regex(/^[a-f0-9]{64}$/),
  issuer:z.literal("https://mobility-issuer.kairoseth.com/realms/mobility-workload"),audience:z.literal("mobility-google-wif")
});
try{
  const [source,target,...extra]=process.argv.slice(2);
  if(!source||!target||extra.length||!isAbsolute(source)||!isAbsolute(target)||source===target)throw Error();
  for(const p of [source,target]){
    const s=await lstat(p);
    if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid?.()||(s.mode&0o077)!==0)throw Error();
  }
  if((await readdir(target)).length)throw Error();
  // Only these four client fields, never an admin password, DB secret or private key.
  const c=clientSchema.parse(JSON.parse(await readPrivateFile(join(source,"config.json"),32768)));
  const identity=await readPrivateFile(join(source,"public-identity.json"),32768);
  const id=JSON.parse(identity);
  if(id.issuer!==c.issuer||id.audience!==c.audience||id.clientId!==c.clientId)throw Error();
  const tls=join(source,"tls.crt"),st=await lstat(tls);
  if(!st.isFile()||st.isSymbolicLink()||st.uid!==process.getuid?.()||(st.mode&0o022)!==0||st.size>32768)throw Error();
  const ca=await readFile(tls,"utf8");
  const cert=new X509Certificate(ca);
  if(!cert.checkIP("127.0.0.1")||Date.parse(cert.validTo)<=Date.now()+86400000||Date.parse(cert.validFrom)>Date.now())throw Error();
  for(const [name,body] of [["client.json",JSON.stringify(c)],["public-identity.json",identity],["tls.crt",ca]]){
    await writeFile(join(target,name),body,{mode:0o600,flag:"wx"});
  }
  console.log("MOBILITY_WORKLOAD_ONLY_FILES_READY");
}catch{
  console.error("MOBILITY_RUNTIME_CREDENTIAL_PREPARATION_FAILED");
  process.exitCode=1;
}
