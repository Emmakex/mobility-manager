# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Verify the complete locked dependency inventory after a separate npm ci."""
import json, pathlib, sys

def verify(root):
    root=pathlib.Path(root).resolve(strict=True)
    source=json.loads((root/"package-lock.json").read_text())
    actual=json.loads((root/"node_modules/.package-lock.json").read_text())
    assert source["lockfileVersion"]==actual["lockfileVersion"]==3
    expected={k:v for k,v in source["packages"].items() if k}
    found=actual["packages"]
    assert set(expected)==set(found)
    for name,p in expected.items():
        assert name.startswith("node_modules/") and not p.get("link") and not p.get("optional")
        assert p["resolved"].startswith("https://registry.npmjs.org/") and p["integrity"].startswith("sha512-")
        assert all(p[k]==found[name][k] for k in ("version","resolved","integrity"))
        target=root/name
        assert target.is_dir() and target.resolve()==target
        assert json.loads((target/"package.json").read_text())["version"]==p["version"]
    for path in (root/"node_modules").rglob("*"):
        if path.is_symlink():
            assert path.parent.name==".bin"
            assert path.resolve(strict=True).is_relative_to(root/"node_modules")
    print("MOBILITY_STAFF_DEPENDENCY_LOCK_OK")

if __name__=="__main__":
    try:
        assert len(sys.argv)==2
        verify(sys.argv[1])
    except Exception:
        print("MOBILITY_STAFF_DEPENDENCY_LOCK_FAILED",file=sys.stderr)
        sys.exit(1)
