# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Project only nonsecret callback configuration. No account or service changes."""
import json, os, pathlib, sys
from connection_realm_config import load_production_package

def project(package, destination):
    cfg=load_production_package(package)
    out=pathlib.Path(destination)
    if out.is_symlink() or not out.is_dir() or out.stat().st_uid!=os.getuid() or out.stat().st_mode&0o777!=0o700 or any(out.iterdir()):
        raise ValueError("PRIVATE_EMPTY_DESTINATION_REQUIRED")
    data={"profile":"status","callback":cfg["callback"]}
    fd=os.open(out/"proxy-callback.json",os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,"w") as f:json.dump(data,f)
    return data

if __name__=="__main__":
    try:
        if len(sys.argv)!=2 or os.getuid()==0:raise ValueError("OPERATOR_REQUIRED")
        os.umask(0o077)
        project(pathlib.Path.home()/".mobility-connection-staging",sys.argv[1])
        print("MOBILITY_PROXY_PUBLIC_CONFIG_PROJECTED")
    except Exception:
        print("MOBILITY_PROXY_PUBLIC_CONFIG_FAILED",file=sys.stderr)
        sys.exit(1)
