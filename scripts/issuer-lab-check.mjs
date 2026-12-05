import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {request} from "node:https";
import {createPublicKey,verify} from "node:crypto";
const dir=process.env.WORK;
const port=Number(process.env.MOBILITY_LAB_PORT);
const c=JSON.parse(readFileSync(dir+"/config.json","utf8"));
const ca=readFileSync(dir+"/tls.crt");
const base="/realms/mobility-workload";
const tokenPath=base+"/protocol/openid-connect/token";
let stage="CONFIG";
function requireTrue(value){if(!value)throw new Error("LAB_ASSERTION_FAILED");}
function call(path,{method="GET",form,authorization}={}){
  return new Promise((resolve,reject)=>{
    const data=form?new URLSearchParams(form).toString():undefined;
    const req=request({hostname:"127.0.0.1",port,path,method,ca,rejectUnauthorized:true,timeout:10000,headers:{
      Accept:"application/json",...(authorization?{Authorization:authorization}:{}),...(data?{"Content-Type":"application/x-www-form-urlencoded","Content-Length":Buffer.byteLength(data)}:{})
    }},res=>{
      const chunks=[];let size=0;
      res.on("data",chunk=>{size+=chunk.length;if(size>262144){res.destroy();reject(new Error("BODY_LIMIT"));}else chunks.push(chunk);});
      res.on("error",reject);
      res.on("end",()=>{try{resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks).toString("utf8"))});}catch{reject(new Error("INVALID_JSON"));}});
    });
    req.on("timeout",()=>req.destroy(new Error("TIMEOUT")));req.on("error",reject);req.end(data);
  });
}
function jwt(token,jwks,expectedSubject){
  requireTrue(typeof token==="string"&&token.length<=16384);
  const parts=token.split(".");requireTrue(parts.length===3);
  const header=JSON.parse(Buffer.from(parts[0],"base64url").toString());
  const claims=JSON.parse(Buffer.from(parts[1],"base64url").toString());
  const keys=jwks.keys.filter(k=>k.kid===header.kid&&k.kty==="RSA"&&k.use==="sig"&&k.alg==="RS256");
  requireTrue(header.alg==="RS256"&&keys.length===1);
  requireTrue(verify("RSA-SHA256",Buffer.from(parts[0]+"."+parts[1]),createPublicKey({key:keys[0],format:"jwk"}),Buffer.from(parts[2],"base64url")));
  const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud],now=Math.floor(Date.now()/1000);
  requireTrue(claims.iss===c.issuer&&aud.length===1&&aud[0]===c.audience&&claims.azp===c.clientId&&claims.sub===expectedSubject);
  requireTrue(Number.isInteger(claims.iat)&&Number.isInteger(claims.exp)&&claims.iat<=now+5&&claims.exp>now&&claims.exp-claims.iat<=300);
  return claims;
}
try{
  requireTrue(Number.isInteger(port)&&port>0&&port<65536);
  stage="DISCOVERY";
  const discovery=await call(base+"/.well-known/openid-configuration");
  requireTrue(discovery.status===200&&discovery.body.issuer===c.issuer);
  stage="ADMIN_TOKEN";
  // Synthetic admin credentials only; never use password grant in deployment.
  const admin=await call("/realms/master/protocol/openid-connect/token",{method:"POST",form:{client_id:"admin-cli",grant_type:"password",username:c.adminUser,password:c.adminPassword}});
  requireTrue(admin.status===200&&typeof admin.body.access_token==="string");
  const authorization="Bearer "+admin.body.access_token;
  stage="ADMIN_CLIENT_LOOKUP";
  const clients=await call("/admin/realms/mobility-workload/clients?clientId="+encodeURIComponent(c.clientId),{authorization});
  requireTrue(clients.status===200&&Array.isArray(clients.body)&&clients.body.length===1&&clients.body[0].clientId===c.clientId&&clients.body[0].serviceAccountsEnabled===true&&typeof clients.body[0].id==="string");
  stage="ADMIN_SERVICE_ACCOUNT_LOOKUP";
  const user=await call("/admin/realms/mobility-workload/clients/"+encodeURIComponent(clients.body[0].id)+"/service-account-user",{authorization});
  requireTrue(user.status===200&&typeof user.body.id==="string"&&user.body.id.length>0&&user.body.username==="service-account-"+c.clientId&&user.body.enabled===true);
  const expectedSubject=user.body.id;
  stage="JWKS";
  const jwks=await call(base+"/protocol/openid-connect/certs");
  requireTrue(jwks.status===200&&Array.isArray(jwks.body.keys));
  requireTrue(jwks.body.keys.every(k=>!["d","p","q","dp","dq","qi","k"].some(f=>f in k)));
  stage="CLIENT_CREDENTIALS";
  const issue=secret=>call(tokenPath,{method:"POST",form:{grant_type:"client_credentials",client_id:c.clientId,client_secret:secret}});
  const first=await issue(c.clientSecret);
  requireTrue(first.status===200);
  stage="FIRST_SIGNED_JWT";
  jwt(first.body.access_token,jwks.body,expectedSubject);
  stage="SECOND_CLIENT_CREDENTIALS";
  const second=await issue(c.clientSecret);
  requireTrue(second.status===200);
  stage="SECOND_SIGNED_JWT";
  jwt(second.body.access_token,jwks.body,expectedSubject);
  stage="NEGATIVE_CREDENTIALS";
  const wrong=await issue("invalid-synthetic-secret");
  requireTrue((wrong.status===400||wrong.status===401)&&!wrong.body.access_token);
  const password=await call(tokenPath,{method:"POST",form:{grant_type:"password",client_id:c.clientId,client_secret:c.clientSecret,username:"unused",password:"unused"}});
  requireTrue((password.status===400||password.status===401)&&!password.body.access_token);
  if(process.env.MOBILITY_EXPORT_PUBLIC==="1"){
    stage="PUBLIC_IDENTITY_EXPORT";
    const keys=jwks.body.keys.filter(k=>k.kty==="RSA"&&k.use==="sig"&&k.alg==="RS256").map(k=>({kty:k.kty,use:k.use,alg:k.alg,kid:k.kid,n:k.n,e:k.e}));
    requireTrue(keys.length>0&&keys.length<=8&&keys.every(k=>typeof k.kid==="string"&&typeof k.n==="string"&&typeof k.e==="string"));
    const publicIdentity={issuer:c.issuer,audience:c.audience,subject:expectedSubject,clientId:c.clientId,jwks:{keys:keys.sort((a,b)=>a.kid.localeCompare(b.kid))}};
    const path=dir+"/public-identity.json";
    if(existsSync(path)){
      requireTrue(JSON.stringify(JSON.parse(readFileSync(path,"utf8")))===JSON.stringify(publicIdentity));
      console.log("MOBILITY_IDENTITY_AND_KEYS_STABLE");
    }else{
      writeFileSync(path,JSON.stringify(publicIdentity,null,2)+"\n",{flag:"wx",mode:0o600});
      console.log("MOBILITY_PUBLIC_IDENTITY_EXPORTED");
    }
  }
  console.log("MOBILITY_ISSUER_LAB_OK");
  console.log("TLS_JWKS_SIGNATURE_SUBJECT_AUDIENCE_OK");
  console.log("INVALID_CREDENTIALS_AND_PASSWORD_GRANT_REJECTED");
}catch{
  console.error("MOBILITY_ISSUER_LAB_FAILED_STAGE="+stage);
  process.exitCode=1;
}
