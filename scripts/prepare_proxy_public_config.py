# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Project only nonsecret callback configuration. No account or service changes."""
import json, os, pathlib, sys
from connection_realm_config import load_production_package

def project(package, destination, profile="status"):
    if profile not in ("status","status-web"):
        raise ValueError("INVALID_PROXY_PROFILE")
    cfg=load_production_package(package)
    out=pathlib.Path(destination)
    if out.is_symlink() or not out.is_dir() or out.stat().st_uid!=os.getuid() or out.stat().st_mode&0o777!=0o700 or any(out.iterdir()):
        raise ValueError("PRIVATE_EMPTY_DESTINATION_REQUIRED")
    data={"profile":profile,"callback":cfg["callback"]}
    fd=os.open(out/"proxy-callback.json",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"w") as f:
        if profile=="status-web":
            # Exact installed web profile, including compact encoding and newline.
            json.dump(data,f,separators=(",",":"));f.write("\n")
        else:json.dump(data,f)
    return data

if __name__=="__main__":
    try:
        if len(sys.argv) not in (2,3) or os.getuid()==0:raise ValueError("OPERATOR_REQUIRED")
        os.umask(0o077)
        project(pathlib.Path.home()/".mobility-connection-staging",sys.argv[1],sys.argv[2] if len(sys.argv)==3 else "status")
        print("MOBILITY_PROXY_PUBLIC_CONFIG_PROJECTED")
    except Exception:
        print("MOBILITY_PROXY_PUBLIC_CONFIG_FAILED",file=sys.stderr)
        sys.exit(1)
