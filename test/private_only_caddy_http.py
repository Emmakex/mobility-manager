#!/usr/bin/env python3
# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Exercise the actual Caddyfile with a disposable Caddy 2.11.7 HTTP listener."""
import http.client
import pathlib
import subprocess
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parents[1]
HOST = "mobility.kairoseth.com"
IMAGE = "caddy:2.11.7"
PORT = 18080

def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, timeout=90).strip()

def main():
    source = (ROOT / "deploy/edge/mobility-private-only.caddy").read_text()
    assert source.count(HOST + " {") == 1
    # Change only the listener to plaintext on an isolated test port.
    source = "{\n    admin off\n    auto_https off\n}\n" + source.replace(
        HOST + " {", f"http://{HOST}:{PORT} {{", 1)
    with tempfile.TemporaryDirectory(prefix="mobility-caddy-http-") as work:
        path = pathlib.Path(work)
        config = path / "Caddyfile"
        config.write_text(source)
        config.chmod(0o644)
        demo = path / "demo"
        demo.mkdir()
        (demo / "index.html").write_text("SYNTHETIC-DEMO-MUST-NOT-BE-SERVED")
        cid = docker("run", "-d", "--cap-drop", "ALL",
                     "--cap-add", "NET_BIND_SERVICE",
                     "--entrypoint", "caddy",
                     "--security-opt", "no-new-privileges",
                     "-p", f"127.0.0.1::{PORT}/tcp",
                     "--mount", f"type=bind,source={config},target=/etc/caddy/Caddyfile,readonly",
                     "--mount", f"type=bind,source={demo},target=/etc/caddy/sites/.mobility-demo,readonly",
                     IMAGE, "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile")
        try:
            actual = docker("port", cid, f"{PORT}/tcp")
            assert actual.startswith("127.0.0.1:")
            port = int(actual.rsplit(":", 1)[1])
            def request(method, route):
                con = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
                try:
                    con.request(method, route, headers={"Host": f"{HOST}:{PORT}"})
                    res = con.getresponse()
                    return res.status, res.getheader("Location"), res.read()
                finally:
                    con.close()
            for _ in range(40):
                try:
                    request("GET", "/")
                    break
                except (OSError, http.client.HTTPException):
                    time.sleep(0.25)
            for method in ("GET", "HEAD"):
                status, location, body = request(method, "/")
                print(f"FIXTURE_{method}_HTTP={status} LOCATION={location}")
                assert status == 302 and location == "/app"
                assert b"SYNTHETIC-DEMO" not in body
            assert request("GET", "/?next=https://invalid.example")[0:2] == (302, "/app")
            assert request("POST", "/")[0] == 405
            for route in ("/index.html","/clientes","/oportunidades","/transportes","/flota",
                          "/inventario","/finanzas","/agenda","/revisiones","/dashboard.css",
                          "/transport-calculator.js","/transport-quote.js","/transport-operation.js",
                          "/transport-finance.js","/app/admin"):
                assert request("GET", route)[0] == 404, route
            print("MOBILITY_REAL_CADDY_HTTP_ROUTES_OK")
        except Exception:
            # This container contains only synthetic configuration and fixtures.
            subprocess.run(["docker", "logs", "--tail", "80", cid], timeout=30)
            raise
        finally:
            subprocess.run(["docker", "rm", "-f", cid], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=30)

if __name__ == "__main__":
    main()
