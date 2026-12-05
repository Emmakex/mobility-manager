// Copyright (c) 2026 Eduardo Yauri. All rights reserved.
// RFC 7662-style bounded server-to-server adapter. Explicit fixed endpoint; no redirects.
type Config=Readonly<{endpoint:string;clientId:string;clientSecret:string}>;
function encode(v:string){return new URLSearchParams({v}).toString().slice(2);}
function unavailable():never{throw Error("INTROSPECTION_UNAVAILABLE");}
export function createIntrospector(config:Config,send:typeof fetch=fetch){
  const url=new URL(config.endpoint);
  if(url.protocol!=="https:"||url.href!==config.endpoint||url.username||url.password||url.search||url.hash||
    !config.clientId||config.clientId.length>128||!config.clientSecret||config.clientSecret.length>4096)throw Error("INVALID_INTROSPECTION_CONFIG");
  const authorization="Basic "+Buffer.from(encode(config.clientId)+":"+encode(config.clientSecret)).toString("base64");
  return async(token:string):Promise<unknown>=>{
    if(!token||token.length>16384||!/^[A-Za-z0-9._~+\/-]+=*$/.test(token))return unavailable();
    try{
      const response=await send(url.href,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(3000),
        headers:{authorization,accept:"application/json","content-type":"application/x-www-form-urlencoded"},
        body:new URLSearchParams({token,token_type_hint:"access_token"}).toString()});
      if(!response.ok||response.redirected||!/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type")??"")||
        Number(response.headers.get("content-length")??0)>32768||!response.body){
        if(response.body)void response.body.cancel().catch(()=>{});
        return unavailable();
      }
      const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
      try{
        for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768)return unavailable();chunks.push(value);}
      }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
      const parsed:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
      if(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||typeof (parsed as Record<string,unknown>).active!=="boolean")return unavailable();
      return parsed;
    }catch{return unavailable();}
  };
}
