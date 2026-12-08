#!/usr/bin/env python3
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Fail closed on any change outside the reviewed public fallback."""
import pathlib
import sys

OLD_MARKER = "        handle {\n            root * /etc/caddy/sites/.mobility-demo\n"
NEW_MARKER = "        handle {\n            header {\n"
FALLBACK = """        handle {
            header {
                Cache-Control no-store
                Referrer-Policy no-referrer
                X-Content-Type-Options nosniff
                X-Robots-Tag "noindex, nofollow"
            }
            @home {
                path /
                method GET HEAD
            }
            handle @home {
                redir /app 302
            }
            @notRead not method GET HEAD
            handle @notRead {
                respond "Method not allowed" 405
            }
            handle {
                respond "Not found" 404
            }
        }
    }
}
"""

def check(old, new):
    # Compare every byte of the connection and login asset route definitions.
    if old.count(OLD_MARKER) != 1 or new.count(NEW_MARKER) != 1:
        raise ValueError("FALLBACK_BOUNDARY_MISMATCH")
    old_prefix = old.split(OLD_MARKER)[0]
    new_prefix, _ = new.split(NEW_MARKER)
    if old_prefix[old_prefix.index("mobility.kairoseth.com {"):] != new_prefix[new_prefix.index("mobility.kairoseth.com {"):]:
        raise ValueError("CONNECTION_ROUTES_CHANGED")
    if new[len(new_prefix):] != FALLBACK:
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
