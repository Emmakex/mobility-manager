# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline closure sequencing/failure tests; no systemd or issuer calls."""
import pathlib
import sys
import unittest
import os
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from close_live_client_window import close_local, UNITS, ENABLE, SOCKETS, seal_closure, SEAL


class LocalClosure(unittest.TestCase):
    def exercise(self, failed_stop=False, failed_disable=False, active=False,
                 socket_exists=False, enable_present=False, enable_stop_fail=False):
        calls = []

        def run(args, timeout):
            calls.append(tuple(args))
            if args[:2] == ["systemctl", "stop"]:
                if args[2] == ENABLE:
                    if enable_stop_fail:
                        raise RuntimeError()
                elif failed_stop:
                    raise RuntimeError()
                return ""
            if args[:2] == ["systemctl", "show"]:
                unit, field = args[2], args[4]
                if field == "LoadState":
                    return "loaded" if enable_present else "not-found"
                if field == "ActiveState":
                    return "active" if (active and unit == UNITS[0]) else "inactive"
            raise AssertionError(args)

        def disable():
            calls.append(("disable",))
            if failed_disable:
                raise RuntimeError()

        errors = close_local(run, disable, lambda path: socket_exists and path == SOCKETS[0])
        self.assertIn(("disable",), calls)
        self.assertEqual(calls[0], ("systemctl", "show", ENABLE, "-p", "LoadState", "--value"))
        if enable_present:
            self.assertLess(calls.index(("systemctl", "stop", ENABLE)), calls.index(("systemctl", "stop", *UNITS)))
            self.assertLess(calls.index(("systemctl", "stop", ENABLE)), calls.index(("disable",)))
        return errors

    def test_closure_seal_is_persistent_and_rejects_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            seal_closure(root, os.getuid(), os.getgid())
            marker = root / SEAL
            self.assertEqual(marker.read_text(), "closing\n")
            self.assertEqual(marker.stat().st_mode & 0o777, 0o600)
            seal_closure(root, os.getuid(), os.getgid())
            marker.unlink()
            marker.symlink_to(root / "absent")
            with self.assertRaises(ValueError):
                seal_closure(root, os.getuid(), os.getgid())

    def test_normal(self):
        self.assertEqual(self.exercise(), [])
        self.assertEqual(self.exercise(enable_present=True), [])

    def test_stop_failure_does_not_skip_disable(self):
        self.assertIn("STOP_REVIEW_GRID", self.exercise(failed_stop=True))
        self.assertIn("STOP_ENABLE", self.exercise(enable_present=True, enable_stop_fail=True))

    def test_failed_disable_or_residual_access_is_uncertain(self):
        self.assertIn("DISABLE_ISSUER", self.exercise(failed_disable=True))
        self.assertIn("VERIFY_" + UNITS[0], self.exercise(active=True))
        self.assertIn("VERIFY_SOCKET_PATHS", self.exercise(socket_exists=True))


if __name__ == "__main__":
    unittest.main()
