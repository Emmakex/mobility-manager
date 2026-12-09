# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline exact-subject temporary service-account policy transaction.
No cloud calls. Preserve etag; reject unexpected bindings rather than overwrite.
"""
import copy,datetime,json,re,sys
from cloud_sts_condition import base_condition

ROLE="roles/iam.workloadIdentityUser"
TITLE="mobility_writer_account_probe"
ACCOUNT="mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com"

def member(identity,number):
    base_condition(identity)
    if not re.fullmatch(r"[0-9]{6,20}",number):
        raise ValueError("ACCOUNT_PROJECT_INVALID")
    return f"principal://iam.googleapis.com/projects/{number}/locations/global/workloadIdentityPools/mobility-writer/subject/{identity['subject']}"

def binding(identity,number,cutoff):
    if not isinstance(cutoff,str) or not re.fullmatch(r"20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z",cutoff):
        raise ValueError("ACCOUNT_CUTOFF_INVALID")
    datetime.datetime.strptime(cutoff,"%Y-%m-%dT%H:%M:%SZ")
    return {"role":ROLE,"members":[member(identity,number)],"condition":{"title":TITLE,"expression":f'request.time < timestamp("{cutoff}")'}}

def validate(policy):
    if not isinstance(policy,dict) or not isinstance(policy.get("etag"),str) or not policy["etag"] or set(policy)-{"etag","version","bindings","auditConfigs"}:
        raise ValueError("ACCOUNT_POLICY_SHAPE_INVALID")
    if policy.get("version",0) not in (0,1,3) or not isinstance(policy.get("bindings",[]),list):
        raise ValueError("ACCOUNT_POLICY_SHAPE_INVALID")
    if policy.get("auditConfigs",[])!=[]:
        raise ValueError("ACCOUNT_POLICY_AUDIT_CONFIG_REVIEW")

def plan(policy,identity,number,cutoff):
    validate(policy)
    if policy.get("bindings",[])!=[]:
        raise ValueError("ACCOUNT_POLICY_NOT_EMPTY")
    return {"etag":policy["etag"],"version":3,"bindings":[binding(identity,number,cutoff)]}

def verify(policy,identity,number,cutoff):
    validate(policy)
    if policy.get("version")!=3 or policy.get("bindings")!=[binding(identity,number,cutoff)]:
        raise ValueError("ACCOUNT_POLICY_GRANT_MISMATCH")

def restore(policy,identity,number):
    validate(policy)
    bindings=policy.get("bindings",[])
    if not bindings:
        return None
    if len(bindings)!=1 or not isinstance(bindings[0],dict):
        raise ValueError("ACCOUNT_POLICY_DRIFT")
    condition=bindings[0].get("condition",{})
    if not isinstance(condition,dict):
        raise ValueError("ACCOUNT_POLICY_DRIFT")
    match=re.fullmatch(r'request.time < timestamp\("(20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z)"\)',condition.get("expression",""))
    if not match:
        raise ValueError("ACCOUNT_POLICY_DRIFT")
    verify(policy,identity,number,match[1])
    return {"etag":policy["etag"],"version":3,"bindings":[]}

def main():
    if len(sys.argv)<5:
        raise ValueError("ACCOUNT_ARGUMENT_INVALID")
    mode,identity_path,number,policy_path=sys.argv[1:5]
    with open(identity_path,encoding="utf-8") as f: identity=json.load(f)
    with open(policy_path,encoding="utf-8") as f: policy=json.load(f)
    member(identity,number)
    if mode=="plan" and len(sys.argv)==6:
        print(json.dumps(plan(policy,identity,number,sys.argv[5])))
    elif mode=="verify" and len(sys.argv)==6:
        verify(policy,identity,number,sys.argv[5]);print("ACCOUNT_EXACT_CONDITIONAL_GRANT_VERIFIED")
    elif mode=="restore" and len(sys.argv)==5:
        print(json.dumps(restore(policy,identity,number)))
    else:
        raise ValueError("ACCOUNT_ARGUMENT_INVALID")

if __name__=="__main__":
    try: main()
    except Exception as exc:
        code=str(exc)
        print(code if re.fullmatch(r"ACCOUNT_[A-Z_]+",code) else "ACCOUNT_POLICY_VALIDATION_FAILED",file=sys.stderr)
        sys.exit(1)
