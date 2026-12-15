# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import hashlib
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from drive_writer_permission import WriterPermission, READER, WRITER, iso

BOOK = "fixture_workbook_123456789"
PARENT = "fixture_parent_123456789"
OWNER = "owner@example.test"
NOW = 1800000000


def perm(email, role, expiry=None):
    p = {"id": {OWNER: "owner", READER: "reader", WRITER: "writer"}.get(email, "other"),
         "type": "user", "role": role, "emailAddress": email}
    if expiry is not None:
        p["expirationTime"] = iso(expiry)
    return p


class Fake:
    def __init__(self):
        self.file = [perm(OWNER, "owner"), perm(READER, "reader")]
        self.parent = [perm(OWNER, "owner")]
        self.calls = []
        self.failure = None

    def owner(self):
        return OWNER

    def metadata(self, file_id):
        return {"id": file_id, "mimeType": "application/vnd.google-apps." +
                ("spreadsheet" if file_id == BOOK else "folder"),
                "trashed": False, "capabilities": {"canShare": True},
                "parents": [PARENT] if file_id == BOOK else []}

    def permissions(self, file_id):
        return self.file.copy() if file_id == BOOK else self.parent.copy()

    def create(self, file_id, expiry):
        self.calls.append("create")
        assert file_id == BOOK
        p = perm(WRITER, "writer", expiry if self.failure != "no-expiry" else None)
        self.file.append(p)
        if self.failure == "timeout":
            raise TimeoutError()
        return p

    def delete(self, file_id, permission_id):
        self.calls.append("delete")
        assert file_id == BOOK and permission_id == "writer"
        if self.failure == "delete-fails":
            raise TimeoutError()
        self.file = [p for p in self.file if p["id"] != permission_id]


class Boundary(unittest.TestCase):
    def setup_guard(self, api=None):
        api = api or Fake()
        return api, WriterPermission(api, BOOK, hashlib.sha256(BOOK.encode()).hexdigest(),
                                     OWNER, lambda: NOW)

    def test_exact_grant_and_revoke(self):
        api, guard = self.setup_guard()
        guard.inspect()
        self.assertEqual(guard.grant(NOW + 600, approved=True), "writer")
        guard.close(approved=True)
        self.assertEqual(api.calls, ["create", "delete"])
        guard.inspect()

    def test_no_consent_bad_digest_and_expiry(self):
        api, guard = self.setup_guard()
        for expiry, approval in ((NOW+1, False), (NOW, True), (NOW+901, True)):
            with self.assertRaises(ValueError):
                guard.grant(expiry, approved=approval)
        with self.assertRaises(ValueError):
            WriterPermission(api, BOOK, "0"*64, OWNER, lambda: NOW)
        self.assertEqual(api.calls, [])

    def test_external_editor_ancestor_or_existing_writer_blocks_grant(self):
        for where in ("file", "parent"):
            api, guard = self.setup_guard()
            getattr(api, where).append(perm("other@example.test", "writer"))
            with self.assertRaises(ValueError):
                guard.grant(NOW+600, approved=True)
            self.assertEqual(api.calls, [])
        api, guard = self.setup_guard()
        api.file.append(perm(WRITER, "reader"))
        with self.assertRaises(ValueError):
            guard.grant(NOW+600, approved=True)

    def test_ambiguous_or_nonexpiring_create_is_not_retried(self):
        for failure in ("timeout", "no-expiry"):
            api, guard = self.setup_guard()
            api.failure = failure
            with self.assertRaisesRegex(RuntimeError, "RECHECK_REQUIRED"):
                guard.grant(NOW+600, approved=True)
            self.assertEqual(api.calls, ["create", "delete"])
            guard.inspect()

    def test_close_only_writer_even_with_unrelated_drift(self):
        api, guard = self.setup_guard()
        api.file.extend([perm(WRITER, "writer", NOW+600), perm("other@example.test", "writer")])
        with self.assertRaises(ValueError):
            guard.close(approved=True)
        self.assertEqual(api.calls, ["delete"])
        self.assertEqual(len(api.file), 3)

    def test_delete_failure_is_not_reported_closed(self):
        api, guard = self.setup_guard()
        api.file.append(perm(WRITER, "writer", NOW+600))
        api.failure = "delete-fails"
        with self.assertRaises(TimeoutError):
            guard.close(approved=True)
        self.assertEqual(api.calls, ["delete"])
        self.assertEqual(len(api.file), 3)



class OwnerWindow(unittest.TestCase):
    def exercise(self, *, consent=True, failure=None, expiry=NOW+600):
        from owner_drive_window import hold_window
        api, guard = Boundary().setup_guard()
        emitted = []
        def wait(end):
            self.assertEqual(end, expiry-30)
            if failure == "interrupt":
                raise InterruptedError()
            if failure == "delete-fails":
                api.failure = failure
        try:
            hold_window(guard, expiry, now=lambda: NOW,
                        confirm=lambda phrase: consent and phrase == "AUTHORIZE DRIVE WINDOW "+str(expiry),
                        wait=wait, emit=emitted.append)
            result = True
        except (ValueError, InterruptedError, TimeoutError):
            result = False
        return api, emitted, result

    def test_owner_window_closes_after_hold(self):
        api, emitted, result = self.exercise()
        self.assertTrue(result)
        self.assertEqual(api.calls, ["create", "delete"])
        self.assertIn("MOBILITY_DRIVE_PERMISSION_REMOVAL_OBSERVED", emitted)

    def test_owner_window_rejects_missing_consent_or_invalid_expiry(self):
        for opts in ({"consent": False}, {"expiry": NOW+389}, {"expiry": NOW+901}):
            api, emitted, result = self.exercise(**opts)
            self.assertFalse(result)
            self.assertEqual(api.calls, [])
            self.assertEqual(emitted, [])

    def test_owner_window_interrupt_closes_and_failed_revoke_is_uncertain(self):
        api, emitted, result = self.exercise(failure="interrupt")
        self.assertFalse(result)
        self.assertEqual(api.calls, ["create", "delete"])
        self.assertIn("MOBILITY_DRIVE_PERMISSION_REMOVAL_OBSERVED", emitted)
        api, emitted, result = self.exercise(failure="delete-fails")
        self.assertFalse(result)
        self.assertEqual(api.calls, ["create", "delete"])
        self.assertNotIn("MOBILITY_DRIVE_PERMISSION_REMOVAL_OBSERVED", emitted)

    def test_deferred_stop_after_grant_closes_without_announcing_open(self):
        from owner_drive_window import hold_window
        api, guard = Boundary().setup_guard()
        emitted = []
        checks = iter((False, True))
        with self.assertRaises(InterruptedError):
            hold_window(guard, NOW+600, now=lambda: NOW,
                        confirm=lambda phrase: True,
                        wait=lambda end: self.fail("interrupted window must not wait"),
                        emit=emitted.append, interrupted=lambda: next(checks))
        self.assertEqual(api.calls, ["create", "delete"])
        self.assertNotIn("MOBILITY_DRIVE_WINDOW_OPEN", emitted)
        self.assertIn("MOBILITY_DRIVE_PERMISSION_REMOVAL_OBSERVED", emitted)

    def test_stop_before_grant_does_not_mutate(self):
        from owner_drive_window import hold_window
        api, guard = Boundary().setup_guard()
        with self.assertRaises(ValueError):
            hold_window(guard, NOW+600, now=lambda: NOW,
                        confirm=lambda phrase: True, wait=lambda end: None,
                        emit=lambda msg: None, interrupted=lambda: True)
        self.assertEqual(api.calls, [])


class CoordinatedDriveStep(unittest.TestCase):
    def test_exact_grant_and_independent_close(self):
        from owner_drive_window import coordinated_step
        api, guard = Boundary().setup_guard()
        emitted = []
        coordinated_step(guard, "coordinated-grant", NOW+600,
                         now=lambda: NOW, approved=True, emit=emitted.append)
        self.assertEqual(api.calls, ["create"])
        coordinated_step(guard, "coordinated-close", None,
                         now=lambda: NOW, approved=True, emit=emitted.append)
        self.assertEqual(api.calls, ["create", "delete"])
        self.assertEqual(emitted, ["MOBILITY_COORDINATED_DRIVE_GRANT_VERIFIED",
                                  "MOBILITY_COORDINATED_DRIVE_REMOVAL_OBSERVED"])

    def test_missing_approval_and_invalid_expiry_do_not_mutate(self):
        from owner_drive_window import coordinated_step
        for approval, expiry in ((False, NOW+600), (True, NOW+389), (True, NOW+901)):
            api, guard = Boundary().setup_guard()
            with self.assertRaises(ValueError):
                coordinated_step(guard, "coordinated-grant", expiry,
                                 now=lambda: NOW, approved=approval, emit=lambda x: self.fail(x))
            self.assertEqual(api.calls, [])

    def test_ambiguous_grant_never_announces_ready(self):
        from owner_drive_window import coordinated_step
        api, guard = Boundary().setup_guard()
        api.failure = "timeout"
        with self.assertRaises(RuntimeError):
            coordinated_step(guard, "coordinated-grant", NOW+600,
                             now=lambda: NOW, approved=True, emit=lambda x: self.fail(x))
        self.assertEqual(api.calls, ["create", "delete"])


class QuotaProject(unittest.TestCase):
    def test_fixed_project_header_on_every_method(self):
        from drive_writer_permission import DriveAPI
        class Response:
            def __init__(self, status, data):
                self.status, self.data = status, data
            def __enter__(self):
                return self
            def __exit__(self, *args):
                return False
            def read(self, n):
                return self.data
        class Opener:
            def __init__(self):
                self.requests = []
            def open(self, request, timeout):
                self.requests.append(request)
                if request.get_method() == "DELETE":
                    return Response(204, b"")
                return Response(200, b"{}")
        api = DriveAPI("synthetic_token_not_a_credential")
        api._opener = Opener()
        api.request("GET", "about", {"fields": "user(emailAddress)"})
        api.request("POST", "files/fixture/permissions", {}, {"role": "writer"})
        api.request("DELETE", "files/fixture/permissions/fixture", {})
        self.assertEqual(len(api._opener.requests), 3)
        for request in api._opener.requests:
            self.assertEqual(request.get_header("X-goog-user-project"), "kairoseth-mobility-manager")
            self.assertTrue(request.full_url.startswith("https://www.googleapis.com/drive/v3/"))

if __name__ == "__main__":
    unittest.main()
