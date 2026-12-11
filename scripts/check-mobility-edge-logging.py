#!/usr/bin/env python3
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Inspect adapted Caddy JSON locally; emit only a non-Mobility configuration digest."""
import hashlib
import json
import sys

HOST = "mobility.kairoseth.com"
REALM = "/realms/mobility-connection"
PATHS = {
    "/app", "/app/login", "/app/callback", "/app/logout", "/app/dashboard",
    "/app/clients", "/app/opportunities", "/app/inventory", "/app/finance", "/app/users",
    "/mcp", "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-authorization-server" + REALM,
    REALM + "/.well-known/openid-configuration",
    *(REALM + "/protocol/openid-connect/" + x for x in ("auth", "token", "revoke", "certs")),
    REALM + "/login-actions/authenticate", REALM + "/login-actions/required-action",
}
def require(condition):
    if not condition:
        raise ValueError("MOBILITY_EDGE_SCOPE_CHECK_FAILED")

def first_handler(routes):
    require(isinstance(routes, list) and routes)
    first = routes[0]
    require(not first.get("match"))
    handlers = first.get("handle", [])
    require(handlers)
    h = handlers[0]
    if h.get("handler") == "subroute":
        return first_handler(h.get("routes", []))
    return h

def connection_route(routes, review=False):
    # Follow the first unconditional route wrapper produced by the Caddyfile route directive.
    require(isinstance(routes, list) and routes)
    first = routes[0]
    match = first.get("match")
    if match:
        if review:
            require(match == [{"path": ["/app/clients"], "method": ["POST"]}])
            require(len(routes) >= 2)
            general = routes[1]
            match = general.get("match", [])
            require(len(match) == 1 and set(match[0]) == {"path"} and set(match[0]["path"]) == PATHS)
            return [first, general]
        require(len(match) == 1 and set(match[0]) == {"path"} and set(match[0]["path"]) == PATHS)
        return [first]
    handlers = first.get("handle", [])
    require(len(handlers) == 1 and handlers[0].get("handler") == "subroute")
    return connection_route(handlers[0].get("routes", []), review)

def inspect(config, candidate, review=False):
    require(not review or candidate)
    servers = config["apps"]["http"]["servers"]
    found = []
    for server in servers.values():
        routes = server.get("routes", [])
        for i, route in enumerate(routes):
            match = route.get("match", [])
            if match == [{"host": [HOST]}]:
                found.append((routes, i, route))
    require(len(found) == 1)
    routes, i, route = found[0]
    if candidate:
        handlers = route.get("handle", [])
        require(len(handlers) == 1 and handlers[0].get("handler") == "subroute")
        connections = connection_route(handlers[0].get("routes", []), review)
        for index, connection in enumerate(connections):
            h = connection.get("handle", [])
            require(h)
            first = h[0]
            if first.get("handler") == "subroute":
                first = first_handler(first.get("routes", []))
            require(first == {"handler": "vars", "log_skip": True})
            # Both branches must terminate at the fixed existing socket.
            def walk(v):
                if isinstance(v, dict):
                    yield v
                    for item in v.values():
                        yield from walk(item)
                elif isinstance(v, list):
                    for item in v:
                        yield from walk(item)
            nodes = list(walk(connection))
            require(not any(n.get("handler") == "vars" and "log_skip" in n and n["log_skip"] is not True for n in nodes))
            proxies = [n for n in nodes if n.get("handler") == "reverse_proxy"]
            require(len(proxies) == 1 and proxies[0].get("upstreams") == [{"dial":"unix//etc/caddy/sites/.mobility-gateway.sock"}])
            if review:
                transport = proxies[0].get("transport", {})
                require(transport.get("protocol") == "http" and transport.get("dial_timeout") == 3_000_000_000)
                require(transport.get("response_header_timeout") == (190 if index == 0 else 30) * 1_000_000_000)
    del routes[i]
    return hashlib.sha256(json.dumps(config, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2 and sys.argv[1] in ("baseline", "candidate", "review"))
        print(inspect(json.load(sys.stdin), sys.argv[1] != "baseline", sys.argv[1] == "review"))
    except Exception:
        print("MOBILITY_EDGE_SCOPE_CHECK_FAILED", file=sys.stderr)
        sys.exit(1)
