# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import pathlib
import runpy
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
check = runpy.run_path(str(ROOT / "scripts/check-private-only-edge.py"))["check"]
old = (ROOT / "deploy/edge/mobility-private-web.caddy").read_text()
new = (ROOT / "deploy/edge/mobility-private-only.caddy").read_text()

class PrivateOnly(unittest.TestCase):
    def test_exact_candidate(self):
        check(old, new)
        self.assertNotIn("file_server", new)
        self.assertEqual(old.count("rewrite *"), new.count("rewrite *"))
        self.assertEqual(old.count("handle "), new.count("handle "))

    def test_preserves_login_proxy(self):
        for changed in (
            new.replace("log_skip", "# log_skip"),
            new.replace("/app/callback ", "/app/callback /admin "),
            new.replace(".mobility-gateway.sock", ".other.sock"),
            new.replace("(login|common)", "(login|admin)"),
        ):
            with self.assertRaises(ValueError):
                check(old, changed)

    def test_rejects_demo_and_external_redirect(self):
        for changed in (
            new.replace("redir * /app 302", "redir * https://other.example 302"),
            new.replace("redir * /app 302", "redir /app 302"),
            new.replace("respond \"Not found\" 404", "file_server"),
            new.replace("not method GET HEAD", "not method GET HEAD POST"),
            new.replace("rewrite * /index.html", "rewrite * /other.html"),
            new.replace("rewrite * {path}.html", "# removed rewrite"),
            new.replace("handle @css {", "handle {"),
            new.replace("respond \"Not found\" 404", "respond \"Demo\" 200"),
        ):
            with self.assertRaises(ValueError):
                check(old, changed)

if __name__ == "__main__":
    unittest.main()
