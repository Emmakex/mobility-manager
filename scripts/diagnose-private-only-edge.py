#!/usr/bin/env python3
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline adaptation in disposable containers. No reload or live file changes."""
import copy
import json
import os
import pathlib
import re
import runpy
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
EDGE = "kairoseth-edge-caddy"
TARGET = "/etc/caddy/sites/mobility-demo.caddy"
CONFIG = "/etc/caddy/Caddyfile"

def docker(*args):
    return subprocess.check_output(["docker", *args], stderr=subprocess.DEVNULL, timeout=60)

def normalize(obj):
    groups = {}
    def visit(v):
        if isinstance(v, dict):
            out = {}
            for k in sorted(v):
                value = v[k]
                if (k == "group" and "handle" in v and isinstance(value, str)
                        and re.fullmatch(r"group\d+", value)):
                    value = groups.setdefault(value, len(groups))
                out[k] = visit(value)
            return out
        if isinstance(v, list):
            return [visit(x) for x in v]
        return v
    return visit(obj)

def differences(a, b):
    # Report only fixed schema categories, never values, hostnames or arbitrary keys.
    counts = {}
    def walk(x, y, field="other"):
        if type(x) is not type(y):
            counts[field] = counts.get(field, 0) + 1
        elif isinstance(x, dict):
            for k in x.keys() | y.keys():
                category = k if k in {"group","routes","handle","match","handler","logs","logger_names","listen","headers","upstreams","tls_connection_policies","automation","terminal","root","status_code","body"} else field
                if k not in x or k not in y:
                    counts[category] = counts.get(category, 0) + 1
                else:
                    walk(x[k], y[k], category)
        elif isinstance(x, list):
            if len(x) != len(y):
                counts[field] = counts.get(field, 0) + 1
            for i, j in zip(x, y):
                walk(i, j, field)
        elif x != y:
            counts[field] = counts.get(field, 0) + 1
    walk(a,b)
    return counts

def main():
    if os.geteuid() != 0:
        raise ValueError("ROOT_REQUIRED")
    baseline = (ROOT / "deploy/edge/mobility-private-web.caddy").read_bytes()
    candidate = (ROOT / "deploy/edge/mobility-private-only.caddy").read_bytes()
    assert docker("exec", EDGE, "cat", TARGET) == baseline
    info = json.loads(docker("inspect", EDGE))[0]
    image = info["Image"]
    assert re.fullmatch(r"sha256:[a-f0-9]{64}", image)
    mounts = []
    for m in info["Mounts"]:
        dest = m["Destination"]
        if dest != "/etc/caddy" and not dest.startswith("/etc/caddy/"):
            continue
        source = m["Source"]
        if m["Type"] not in ("bind", "volume") or not source.startswith("/") or "," in source or "," in dest:
            raise ValueError("UNSUPPORTED_MOUNT")
        if not (os.path.isdir(source) or os.path.isfile(source)):
            raise ValueError("UNSUPPORTED_MOUNT_SOURCE")
        mounts.append((source, dest))
    if not mounts:
        raise ValueError("CONFIG_MOUNTS_REQUIRED")
    def adapt_live():
        return json.loads(docker("exec", EDGE, "caddy", "adapt", "--config", CONFIG, "--adapter", "caddyfile"))
    def adapt_shadow(replacement=None):
        args = ["run", "--rm", "--pull", "never", "--network", "none", "--read-only",
                "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "--pids-limit", "64", "--memory", "256m", "--entrypoint", "caddy"]
        selected = [(s,d) for s,d in mounts if replacement is None or d != TARGET]
        if replacement is not None:
            selected.append((str(replacement), TARGET))
        for source,dest in sorted(selected, key=lambda x:x[1].count("/")):
            args += ["--mount", f"type=bind,source={source},target={dest},readonly"]
        return json.loads(docker(*args, image, "adapt", "--config", CONFIG, "--adapter", "caddyfile"))
    live = adapt_live()
    before = adapt_shadow()
    print("SHADOW_BASELINE_EXACT_EQUAL=" + str(live == before), flush=True)
    if live != before:
        print("SHADOW_BASELINE_DIFF_CLASSES=" + json.dumps(differences(live,before), sort_keys=True), flush=True)
        if normalize(live) != normalize(before):
            raise ValueError("SHADOW_BASELINE_MISMATCH")
        print("SHADOW_BASELINE_GROUP_EQUIVALENT", flush=True)
    with tempfile.TemporaryDirectory(prefix="mobility-edge-shadow-", dir="/var/tmp") as tmp:
        path = pathlib.Path(tmp) / "candidate.caddy"
        path.write_bytes(candidate)
        path.chmod(0o644)
        after = adapt_shadow(path)
    if adapt_live() != live:
        raise ValueError("LIVE_BASELINE_CHANGED_DURING_DIAGNOSTIC")
    inspect = runpy.run_path(str(ROOT / "scripts/check-mobility-edge-logging.py"))["inspect"]
    a,b = copy.deepcopy(before),copy.deepcopy(after)
    inspect(a,True)
    inspect(b,True)
    print("OTHER_CONFIG_EXACT_EQUAL=" + str(a == b))
    print("OTHER_CONFIG_GROUP_NORMALIZED_EQUAL=" + str(normalize(a) == normalize(b)))
    print("OTHER_CONFIG_DIFF_CLASSES=" + json.dumps(differences(a,b), sort_keys=True))
    print("NO_CHANGES_APPLIED")

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        # Never output subprocess stderr, config content, or mount paths.
        print("DIAGNOSTIC_STOPPED:" + (str(e) if isinstance(e, ValueError) and str(e) in {"ROOT_REQUIRED","UNSUPPORTED_MOUNT","UNSUPPORTED_MOUNT_SOURCE","CONFIG_MOUNTS_REQUIRED","SHADOW_BASELINE_MISMATCH","LIVE_BASELINE_CHANGED_DURING_DIAGNOSTIC"} else type(e).__name__))
        print("NO_LIVE_CHANGES_APPLIED")
        raise SystemExit(1)
