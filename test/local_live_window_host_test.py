# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline host adapter tests; no systemd, credentials or live calls."""
import hashlib
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from run_live_client_window import parse_binding, guard_args, verify_guard, publish_window
from run_live_client_window import TIMER, CLOSE, GUARD, PY

BOOK = "fixture_workbook_123456789"
OWNER = "12345678-1234-4234-8234-123456789abc"
DIGEST = hashlib.sha256(BOOK.encode()).hexdigest()
ENV = "\n".join(("MOBILITY_CRM_WORKBOOK_ID=" + BOOK,
                 "MOBILITY_CRM_FEDERATION_AUDIENCE=//iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/mobility-ovh/providers/private-oidc",
                 "MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT=mobility-crm-reader@kairoseth-mobility-manager.iam.gserviceaccount.com",
                 "MOBILITY_CRM_ISSUER_DIR=/etc/mobility-runtime/credentials"))
WEB = {"clientSecret": "a" * 64, "membership": {"workspaceId": "mobility-owner",
       "ownerSubject": OWNER, "members": [{"subject": OWNER, "role": "owner", "enabled": True}]}}


class HostAdapter(unittest.TestCase):
    def test_exact_binding_and_reject_drift(self):
        self.assertEqual(parse_binding(ENV, json.dumps(WEB), DIGEST), (OWNER, BOOK, "123456789"))
        for env, digest in ((ENV, "0"*64), (ENV + "\nMOBILITY_CRM_WORKBOOK_ID=" + BOOK, DIGEST),
                            (ENV.replace("mobility-ovh", "mobility-writer"), DIGEST),
                            (ENV + "\nMOBILITY_CRM_TOKEN_FILE=/tmp/token", DIGEST)):
            with self.assertRaises(ValueError):
                parse_binding(env, json.dumps(WEB), digest)

    def test_guard_has_two_deadlines_and_fixed_closer(self):
        a = guard_args(1800000300, 1800000000)
        self.assertIn("--on-active=295s", a)
        self.assertIn("--on-calendar=@1800000295", a)
        self.assertEqual(a[-5:], [PY, "-E", "-s", "-B", str(GUARD / "close_live_client_window.py")])
        with self.assertRaises(ValueError):
            guard_args(1800000400, 1800000000)

    def test_guard_rejects_sealed_elapsed_or_wrong_closer(self):
        fields = {(TIMER, "ActiveState"): "active", (TIMER, "SubState"): "waiting",
                  (TIMER, "Unit"): CLOSE, (CLOSE, "ActiveState"): "inactive",
                  (CLOSE, "ExecStart"): "{ argv[]=" + PY + " -E -s -B " +
                    str(GUARD / "close_live_client_window.py") + " ; }"}
        def execute(args, timeout):
            return fields[(args[2], args[4])]
        verify_guard(200, execute, lambda: 100, lambda _: False)
        for clock, exists in ((lambda: 195, lambda _: False), (lambda: 100, lambda _: True)):
            with self.assertRaises(ValueError):
                verify_guard(200, execute, clock, exists)
        fields[(TIMER, "SubState")] = "elapsed"
        with self.assertRaises(ValueError):
            verify_guard(200, execute, lambda: 100, lambda _: False)

    def test_publish_is_exclusive_and_seal_blocks_late_open(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            publish_window({"fixture": True}, root)
            self.assertEqual(json.loads((root / "window.json").read_text()), {"fixture": True})
            with self.assertRaises(FileExistsError):
                publish_window({"fixture": False}, root)
            (root / "window.json").unlink()
            (root / "live-window-closing").write_text("closing\n")
            with self.assertRaises(ValueError):
                publish_window({"fixture": False}, root)


if __name__ == "__main__":
    unittest.main()
