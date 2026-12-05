# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline least-privilege projection for the status-only gateway. No install or login."""
import json, os, pathlib, stat, subprocess, sys
from connection_realm_config import load_production_package

def read_regular(path,modes,max_bytes):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_uid!=os.getuid() or s.st_mode&0o777 not in modes or not 1<=s.st_size<=max_bytes:
            raise ValueError("INVALID_SOURCE_FILE")
        data=f.read(max_bytes+1)
        if len(data)>max_bytes: raise ValueError("INVALID_SOURCE_FILE")
        return data

def private_directory(p):
    p=pathlib.Path(p)
    if p.is_symlink() or not p.is_dir() or p.stat().st_uid!=os.getuid() or p.stat().st_mode&0o777!=0o700:
        raise ValueError("PRIVATE_DIRECTORY_REQUIRED")
    return p

def project(package,identity,out):
    package=private_directory(package)
    identity=private_directory(identity)
    out=private_directory(out)
    if any(out.iterdir()):raise ValueError("DESTINATION_NOT_EMPTY")
    c=load_production_package(package)
    public=json.loads(read_regular(package/"public-identity.json",{0o600},65536))
    if public.get("subject")!=c["subject"] or public.get("issuer")!=c["issuer"]:
        raise ValueError("PINNED_IDENTITY_MISMATCH")
    ca=read_regular(identity/"tls.crt",{0o600,0o644},32768)
    if not ca.startswith(b"-----BEGIN CERTIFICATE-----\n") or ca.count(b"-----BEGIN ")!=1 or ca.count(b"-----END CERTIFICATE-----")!=1 or not ca.rstrip().endswith(b"-----END CERTIFICATE-----"):
        raise ValueError("INVALID_PUBLIC_CERTIFICATE")
    valid=subprocess.run(["openssl","x509","-noout","-checkend","86400"],input=ca,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10)
    if valid.returncode:raise ValueError("INVALID_PUBLIC_CERTIFICATE")
    args=["openssl","x509","-noout","-checkip","127.0.0.1"]
    # openssl x509 -checkip output varies by version; require positive match text and valid exit.
    result=subprocess.run(args,input=ca,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=10)
    if result.returncode or b"does match certificate" not in result.stdout+result.stderr:
        raise ValueError("INVALID_PUBLIC_CERTIFICATE")
    cfg=dict(resource=c["resource"],issuer=c["issuer"],clientId=c["resource"],clientSecret=c["clientSecret"],ownerSubject=c["subject"],workspaceId="mobility-owner",profile="status")
    for name,value in (("resource.json",json.dumps(cfg).encode()),("issuer-trust.pem",ca)):
        fd=os.open(out/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,"wb") as f:f.write(value)
    return cfg

if __name__=="__main__":
    try:
        if len(sys.argv)!=2 or os.getuid()==0:raise ValueError("OPERATOR_REQUIRED")
        os.umask(0o077)
        project(pathlib.Path.home()/".mobility-connection-staging",pathlib.Path.home()/".mobility-identity-staging",sys.argv[1])
        print("MOBILITY_GATEWAY_MINIMAL_RESOURCE_PROJECTED")
        print("NO_SERVICE_INSTALLED")
    except Exception:
        print("MOBILITY_GATEWAY_PROJECTION_FAILED",file=sys.stderr)
        sys.exit(1)
