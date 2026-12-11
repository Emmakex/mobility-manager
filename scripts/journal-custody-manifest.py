#!/usr/bin/env python3
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Read-only integrity check of a quiescent encrypted client journal.
Never decrypts, copies or exports records. No cloud calls.
"""
import hashlib
import json
import os
import re
import stat
import sys
import uuid

NAME = re.compile(r"([0-9a-fA-F-]{36})\.(plan|review|claim|write-approval|write-intent|write-outcome)")
MAX_FILES = 100000

def require(ok):
    if not ok:
        raise ValueError("JOURNAL_CUSTODY_INVALID")

def private(st, mode, kind):
    require(kind(st.st_mode) and st.st_uid == os.getuid() and stat.S_IMODE(st.st_mode) == mode)

def signature(st):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns

def manifest(path):
    require(os.path.isabs(path) and os.path.realpath(path) == path)
    root = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        initial = os.fstat(root)
        private(initial, 0o700, stat.S_ISDIR)
        names = sorted(os.listdir(root))
        require(len(names) <= MAX_FILES)
        entries = []
        groups = {}
        for name in names:
            match = NAME.fullmatch(name)
            require(match is not None)
            request, kind = match.groups()
            require(str(uuid.UUID(request)) == request.lower())
            groups.setdefault(request, set()).add(kind)
            fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=root)
            try:
                before = os.fstat(fd)
                private(before, 0o600, stat.S_ISREG)
                require(29 <= before.st_size <= 32768 and before.st_nlink == 1)
                raw = bytearray()
                while len(raw) <= 32768:
                    chunk = os.read(fd, 32769 - len(raw))
                    if not chunk:
                        break
                    raw.extend(chunk)
                require(len(raw) == before.st_size and signature(before) == signature(os.fstat(fd)))
                require(signature(before) == signature(os.stat(name, dir_fd=root, follow_symlinks=False)))
                entries.append([name, len(raw), hashlib.sha256(raw).hexdigest()])
            finally:
                os.close(fd)
        require(names == sorted(os.listdir(root)) and signature(initial) == signature(os.fstat(root)))
        require(signature(initial) == signature(os.stat(path, follow_symlinks=False)))
        for kinds in groups.values():
            require("plan" in kinds)
            require("claim" not in kinds or "review" in kinds)
            require("write-intent" not in kinds or "write-approval" in kinds)
            require("write-outcome" not in kinds or "write-intent" in kinds)
        encoded = json.dumps(["mobility-journal-manifest-v1", entries], separators=(",", ":"), ensure_ascii=True).encode("ascii")
        return {"sha256": hashlib.sha256(encoded).hexdigest(), "files": len(entries),
                "unresolved": sum("write-intent" in k and "write-outcome" not in k for k in groups.values())}
    finally:
        os.close(root)

def main():
    args = sys.argv[1:]
    require(len(args) in (3, 4) and args[0] in ("manifest", "compare") and args[1] == "--confirm-quiescent")
    require((args[0] == "manifest" and len(args) == 3) or (args[0] == "compare" and len(args) == 4))
    first = manifest(args[2])
    if args[0] == "compare":
        require(not os.path.samefile(args[2], args[3]))
        require(first == manifest(args[3]) == manifest(args[2]))
        print("JOURNAL_ENCRYPTED_COPY_MATCH")
    print("JOURNAL_MANIFEST_SHA256=" + first["sha256"])
    print("JOURNAL_RECORD_COUNT=" + str(first["files"]))
    print("JOURNAL_UNRESOLVED_INTENT_COUNT=" + str(first["unresolved"]))
    print("NO_KEY_ACCESSED")
    print("NO_CRM_WRITES")
    print("NO_RESTORE_AUTHORIZATION")

if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("JOURNAL_CUSTODY_CHECK_FAILED", file=sys.stderr)
        sys.exit(1)
