# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Scan observed IAM allow policies for writer-related or broad principals.
No network, policy changes, group expansion or claim of effective-access proof.
"""
import json,re,sys

def inspect_policy(policy, number, account):
    if not isinstance(policy,dict) or not isinstance(policy.get("bindings",[]),list):
        raise ValueError("POLICY_SHAPE_INVALID")
    counts={"writer":0,"broad":0,"group":0}
    pool=f"/projects/{number}/locations/global/workloadIdentityPools/mobility-writer"
    for binding in policy.get("bindings",[]):
        if not isinstance(binding,dict) or not isinstance(binding.get("role"),str) or not isinstance(binding.get("members"),list):
            raise ValueError("BINDING_SHAPE_INVALID")
        for member in binding["members"]:
            if not isinstance(member,str):raise ValueError("MEMBER_SHAPE_INVALID")
            if member.removeprefix("deleted:").split("?uid=",1)[0]=="serviceAccount:"+account or (pool in member and (member.split(pool,1)[1].startswith("/") or member.endswith(pool))):
                counts["writer"]+=1
            elif member in ("allUsers","allAuthenticatedUsers") or member.startswith(("domain:","principalSet://cloudresourcemanager.googleapis.com/","principalSet://iam.googleapis.com/")):
                counts["broad"]+=1
            elif member.startswith("group:"):
                counts["group"]+=1
    return counts

def main():
    if len(sys.argv)!=4 or not re.fullmatch(r"[0-9]{6,20}",sys.argv[1]) or sys.argv[2]!="mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com":
        raise ValueError("AUDIT_INPUT_INVALID")
    with open(sys.argv[3],encoding="utf-8") as f: policies=json.load(f)
    if not isinstance(policies,list) or not policies:raise ValueError("POLICY_INVENTORY_EMPTY")
    counts={"writer":0,"broad":0,"group":0}
    for p in policies:
        for k,v in inspect_policy(p,sys.argv[1],sys.argv[2]).items():counts[k]+=v
    print("WRITER_PRINCIPAL_BINDINGS="+str(counts["writer"]))
    print("BROAD_PRINCIPAL_BINDINGS_REVIEW="+str(counts["broad"]))
    print("GROUP_BINDINGS_REVIEW="+str(counts["group"]))
    if any(counts.values()):
        print("IAM_BINDINGS_REQUIRE_OWNER_REVIEW")
        return 2
    print("NO_MATCHING_PRINCIPALS_IN_OBSERVED_ALLOW_POLICIES")
    return 0
if __name__=="__main__":
    try: sys.exit(main())
    except Exception:
        print("IAM_POLICY_INVENTORY_INVALID",file=sys.stderr);sys.exit(1)
