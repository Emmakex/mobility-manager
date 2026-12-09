# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Normalize only the exact known project ID or its verified project number."""
import json,re,sys

def parse_ancestors(a,project,number):
    if not isinstance(a,list) or not 1<=len(a)<=32:
        raise ValueError("ANCESTRY_SHAPE_INVALID")
    if not all(isinstance(x,dict) and isinstance(x.get("type"),str) and isinstance(x.get("id"),(str,int)) and not isinstance(x["id"],bool) for x in a):
        raise ValueError("ANCESTRY_ENTRY_INVALID")
    if a[0]["type"]!="project" or str(a[0]["id"]) not in (project,number):
        raise ValueError("ANCESTRY_PROJECT_MISMATCH")
    parents=[];seen=set()
    for x in a[1:]:
        kind=x["type"]; ident=str(x["id"])
        if kind not in ("folder","organization") or not re.fullmatch(r"[0-9]{1,20}",ident):
            raise ValueError("ANCESTRY_PARENT_INVALID")
        if (kind,ident) in seen or any(k=="organization" for k,_ in parents):
            raise ValueError("ANCESTRY_ORDER_OR_DUPLICATE")
        seen.add((kind,ident));parents.append((kind,ident))
    return parents

if __name__=="__main__":
    try:
        if len(sys.argv)!=4 or sys.argv[2]!="kairoseth-mobility-manager" or not re.fullmatch(r"[0-9]{6,20}",sys.argv[3]):
            raise ValueError("ANCESTRY_INPUT_INVALID")
        with open(sys.argv[1],encoding="utf-8") as f: a=json.load(f)
        for kind,ident in parse_ancestors(a,sys.argv[2],sys.argv[3]):print(kind,ident)
        print("PROJECT_ANCESTRY_VALIDATED",file=sys.stderr)
    except ValueError as exc:
        code=str(exc)
        print(code if re.fullmatch(r"ANCESTRY_[A-Z_]+",code) else "ANCESTRY_JSON_INVALID",file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("ANCESTRY_READ_FAILED",file=sys.stderr);sys.exit(1)
