# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import os
import pathlib
import subprocess
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "scripts/journal-custody-manifest.py"
ID = "22222222-2222-4222-8222-222222222222"

class Custody(unittest.TestCase):
    def test_compare_and_reject_drift(self):
        with tempfile.TemporaryDirectory() as tmp:
            a, b = pathlib.Path(tmp, "a"), pathlib.Path(tmp, "b")
            for p in (a, b):
                p.mkdir(mode=0o700)
                for suffix in ("plan", "write-approval", "write-intent"):
                    f = p / (ID + "." + suffix)
                    f.write_bytes(os.urandom(40) if p == a else (a / f.name).read_bytes())
                    f.chmod(0o600)
            def run():
                return subprocess.run(["python3", str(SCRIPT), "compare", "--confirm-quiescent", str(a), str(b)], capture_output=True)
            result = run()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn(b"JOURNAL_ENCRYPTED_COPY_MATCH", result.stdout)
            self.assertIn(b"JOURNAL_UNRESOLVED_INTENT_COUNT=1", result.stdout)
            self.assertNotIn(ID.encode(), result.stdout)
            p = b / (ID + ".plan")
            original = p.read_bytes()
            p.write_bytes(b"x" * 40)
            self.assertNotEqual(run().returncode, 0)
            p.write_bytes(original)
            p.chmod(0o644)
            self.assertNotEqual(run().returncode, 0)
            p.chmod(0o600)
            p.unlink()
            p.symlink_to(a / p.name)
            self.assertNotEqual(run().returncode, 0)
            p.unlink()
            p.write_bytes(original)
            p.chmod(0o600)
            (b / ".pending-fixture").touch(mode=0o600)
            self.assertNotEqual(run().returncode, 0)

if __name__ == "__main__":
    unittest.main()
