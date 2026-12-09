# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Build and validate a narrow, temporary STS acceptance condition.
No credentials, network calls or mutation in this module.
"""
import json,re,sys

ISSUER="https://mobility-issuer.kairoseth.com/realms/mobility-workload"
AUDIENCE="mobility-google-wif-writer"
CLIENT="mobility-writer-workload"
PROJECT="kairoseth-mobility-manager"

def base_condition(identity):
    if not isinstance(identity,dict) or set(identity)!={"issuer","audience","clientId","subject","jwks"}:
        raise ValueError("STS_IDENTITY_INVALID")
    subject=identity["subject"]
    if (identity["issuer"],identity["audience"],identity["clientId"])!=(ISSUER,AUDIENCE,CLIENT) or not isinstance(subject,str) or not re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}",subject):
        raise ValueError("STS_IDENTITY_INVALID")
    return f"assertion.sub == '{subject}' && assertion.azp == '{CLIENT}' && assertion.iss == '{ISSUER}'"

def bounded_condition(identity, cutoff):
    if not re.fullmatch(r"[0-9]{10}",cutoff):
        raise ValueError("STS_CUTOFF_INVALID")
    return base_condition(identity)+" && int(assertion.exp) <= "+cutoff

def verify_provider(provider, identity, number=None):
    if not isinstance(provider,dict):
        raise ValueError("STS_PROVIDER_INVALID")
    name=provider.get("name","")
    pattern=r"projects/[0-9]{6,20}/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc"
    if not isinstance(name,str) or not re.fullmatch(pattern,name) or (number is not None and name!=f"projects/{number}/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc"):
        raise ValueError("STS_PROVIDER_NAME_MISMATCH")
    oidc=provider.get("oidc",{})
    if provider.get("state")!="ACTIVE" or provider.get("attributeMapping")!={"google.subject":"assertion.sub"} or provider.get("actorProviders") or oidc.get("issuerUri")!=ISSUER or oidc.get("allowedAudiences")!=[AUDIENCE] or oidc.get("discoveryUri"):
        raise ValueError("STS_PROVIDER_RESTRICTIONS_MISMATCH")
    keys=json.loads(oidc.get("jwksJson",""))
    expected=identity["jwks"]
    if set(keys)!={"keys"} or set(expected)!={"keys"} or sorted(keys["keys"],key=lambda k:k["kid"])!=sorted(expected["keys"],key=lambda k:k["kid"]):
        raise ValueError("STS_PROVIDER_JWKS_MISMATCH")

def restore_action(provider,identity,number=None):
    verify_provider(provider,identity,number)
    if provider.get("disabled") is not True:
        raise ValueError("STS_PROVIDER_NOT_DISABLED")
    base=base_condition(identity)
    condition=provider.get("attributeCondition")
    if condition==base:
        return "BASE_CONDITION_PRESENT"
    if isinstance(condition,str) and re.fullmatch(re.escape(base)+r" && int\(assertion\.exp\) <= [0-9]{10}",condition):
        return "RESTORE_BASE_CONDITION"
    raise ValueError("STS_PROVIDER_CONDITION_DRIFT")

def verify_open(provider,identity,cutoff,number):
    if not re.fullmatch(r"[0-9]{6,20}",number):
        raise ValueError("STS_PROJECT_NUMBER_INVALID")
    verify_provider(provider,identity,number)
    if provider.get("disabled",False) is not False or provider.get("attributeCondition")!=bounded_condition(identity,cutoff):
        raise ValueError("STS_PROVIDER_OPEN_MISMATCH")

def main():
    if len(sys.argv)<3:
        raise ValueError("STS_ARGUMENT_INVALID")
    mode=sys.argv[1]
    with open(sys.argv[2],encoding="utf-8") as f: identity=json.load(f)
    base_condition(identity)
    if mode=="base" and len(sys.argv)==3:
        print(base_condition(identity))
    elif mode=="bounded" and len(sys.argv)==4:
        print(bounded_condition(identity,sys.argv[3]))
    elif mode=="restore" and len(sys.argv)==4:
        if not re.fullmatch(r"[0-9]{6,20}",sys.argv[3]):
            raise ValueError("STS_PROJECT_NUMBER_INVALID")
        print(restore_action(json.load(sys.stdin),identity,sys.argv[3]))
    elif mode=="open" and len(sys.argv)==5:
        verify_open(json.load(sys.stdin),identity,sys.argv[3],sys.argv[4])
        print("CLOUD_STS_WINDOW_OPEN")
        print("CLOUD_STS_ASSERTION_CUTOFF_VERIFIED")
    else:
        raise ValueError("STS_ARGUMENT_INVALID")

if __name__=="__main__":
    try: main()
    except Exception as exc:
        code=str(exc)
        print(code if re.fullmatch(r"STS_[A-Z_]+",code) else "STS_CONDITION_VALIDATION_FAILED",file=sys.stderr)
        sys.exit(1)
