import {randomBytes} from "node:crypto";
import {writeFileSync} from "node:fs";
const dir=process.env.MOBILITY_IDENTITY_DIR;
if(!dir)throw Error("PRIVATE_DIR_REQUIRED");
const secret=()=>randomBytes(32).toString("hex");
const config={clientSecret:secret(),adminPassword:secret(),adminUser:"mobility-staging-admin",clientId:"mobility-workload",audience:"mobility-google-wif",issuer:"https://mobility-issuer.kairoseth.com/realms/mobility-workload"};
const db=secret();
const realm={realm:"mobility-workload",enabled:true,registrationAllowed:false,accessTokenLifespan:300,clients:[{
  clientId:config.clientId,enabled:true,protocol:"openid-connect",publicClient:false,clientAuthenticatorType:"client-secret",secret:config.clientSecret,
  serviceAccountsEnabled:true,standardFlowEnabled:false,directAccessGrantsEnabled:false,implicitFlowEnabled:false,fullScopeAllowed:false,
  defaultClientScopes:[],optionalClientScopes:[],protocolMappers:[
    {name:"subject",protocol:"openid-connect",protocolMapper:"oidc-sub-mapper",config:{"access.token.claim":"true","introspection.token.claim":"true"}},
    {name:"google-audience",protocol:"openid-connect",protocolMapper:"oidc-audience-mapper",config:{"included.custom.audience":config.audience,"access.token.claim":"true","id.token.claim":"false","introspection.token.claim":"true"}}
  ]
}]};
const write=(name,body)=>writeFileSync(dir+"/"+name,body,{mode:0o600,flag:"wx"});
write("config.json",JSON.stringify(config));
write("realm.json",JSON.stringify(realm));
write("postgres.env","POSTGRES_DB=mobilityidentity\nPOSTGRES_USER=mobilityidentity\nPOSTGRES_PASSWORD="+db+"\n");
write("keycloak.env","KC_BOOTSTRAP_ADMIN_USERNAME="+config.adminUser+"\nKC_BOOTSTRAP_ADMIN_PASSWORD="+config.adminPassword+"\nKC_DB_PASSWORD="+db+"\n");
console.log("MOBILITY_PRIVATE_CONFIG_CREATED");
