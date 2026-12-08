#!/usr/bin/env python3
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Fail closed on any change outside the reviewed public fallback."""
import pathlib
import sys

REPLACEMENTS = [
    [
        "rewrite * /index.html\n                file_server",
        "rewrite * /index.html\n                redir * /app 302"
    ],
    [
        "rewrite * {path}.html\n                file_server",
        "rewrite * {path}.html\n                respond \"Not found\" 404"
    ],
    [
        "handle @css {\n                file_server",
        "handle @css {\n                respond \"Not found\" 404"
    ]
]
OLD_COMMENT = "# Combined candidate only. Replace the existing demo site only after separate approval."
NEW_COMMENT = "# Private-only entry. Preserve route groups; never serve demo files."

def check(old, new):
    if old.count(OLD_COMMENT) != 1 or old.count("file_server") != 3:
        raise ValueError("BASELINE_MISMATCH")
    expected = old.replace(OLD_COMMENT, NEW_COMMENT, 1)
    for before, after in REPLACEMENTS:
        if expected.count(before) != 1:
            raise ValueError("BASELINE_HANDLER_MISMATCH")
        expected = expected.replace(before, after, 1)
    if new != expected or "file_server" in new:
        raise ValueError("PRIVATE_FALLBACK_MISMATCH")

if __name__ == "__main__":
    try:
        if len(sys.argv) != 3:
            raise ValueError("ARGUMENTS")
        check(*(pathlib.Path(p).read_text() for p in sys.argv[1:]))
        print("MOBILITY_PRIVATE_ONLY_ROUTE_SCOPE_OK")
    except Exception:
        print("MOBILITY_PRIVATE_ONLY_ROUTE_SCOPE_FAILED", file=sys.stderr)
        sys.exit(1)
