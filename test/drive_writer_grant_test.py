# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline fake-Drive tests. No OAuth, real sharing or network."""
import datetime as dt
import hashlib
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from drive_writer_grant import audit, close, config, grant, grant_body, WRITER, READER, SHEET, FOLDER, UTC

OWNER = "owner@example.test"
BOOK = "fixture_workbook_123456789"
CFG = config({"workbookId": BOOK, "workbookSha256": hashlib.sha256(BOOK.encode()).hexdigest(), "ownerEmail": OWNER})
NOW = dt.datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
CUTOFF = "2026-01-01T12:15:00Z"


def perm(email, role, ident, **extra):
    return {"id": ident, "type": "user", "emailAddress": email, "role": role, **extra}


class Fake:
    def __init__(self):
        self.items = {BOOK: [perm(OWNER, "owner", "o"), perm(READER, "reader", "r")],
                      "folder": [perm(OWNER, "owner", "o")], "rootid": [perm(OWNER, "owner", "o")]}
        self.share = False
        self.actor = OWNER
        self.create_mode = "normal"
        self.deleted = []
        self.created = 0

    def owner(self):
        return self.actor

    def file(self, ident):
        if ident == "root":
            ident = "rootid"
        return {"id": ident, "mimeType": SHEET if ident == BOOK else FOLDER,
                "ownedByMe": True, "trashed": False, "writersCanShare": self.share,
                "capabilities": {"canShare": True},
                "parents": ["folder"] if ident == BOOK else ["rootid"] if ident == "folder" else []}

    def permissions(self, ident):
        return self.items[ident]

    def create(self, ident, body):
        self.created += 1
        self.items[ident].append(perm(WRITER, "writer", "w",
            **({} if self.create_mode == "no_expiry" else {"expirationTime": body["expirationTime"]})))
        if self.create_mode == "lost_response":
            raise RuntimeError()
        return {"id": "w"}

    def delete(self, ident, pid):
        self.deleted.append((ident, pid))
        self.items[ident] = [p for p in self.items[ident] if p["id"] != pid]


class DriveGrant(unittest.TestCase):
    def test_closed_and_grant_close(self):
        api = Fake()
        self.assertIsNone(audit(api, CFG))
        grant(api, CFG, CUTOFF, NOW, lambda: NOW)
        self.assertEqual(api.created, 1)
        self.assertEqual(audit(api, CFG, CUTOFF, NOW), "w")
        close(api, CFG)
        close(api, CFG)
        self.assertEqual(api.deleted, [(BOOK, "w")])

    def test_extra_editor_public_inheritance_or_resharing_refused(self):
        for setting in ("editor", "domain", "parent", "share", "wrong_owner"):
            api = Fake()
            if setting == "editor":
                api.items[BOOK].append(perm("other@example.test", "writer", "extra"))
            elif setting == "domain":
                api.items[BOOK].append({"id": "extra", "type": "domain", "role": "reader"})
            elif setting == "parent":
                api.items["folder"].append(perm(WRITER, "writer", "extra"))
            elif setting == "share":
                api.share = True
            else:
                api.actor = "other@example.test"
            with self.assertRaises(ValueError):
                grant(api, CFG, CUTOFF, NOW, lambda: NOW)
            self.assertEqual(api.created, 0)

    def test_lost_response_or_missing_expiry_closes_without_retry(self):
        for mode in ("no_expiry", "lost_response"):
            api = Fake()
            api.create_mode = mode
            with self.assertRaisesRegex(ValueError, "DRIVE_GRANT_FAILED_RECHECK_CLOSURE_REQUIRED"):
                grant(api, CFG, CUTOFF, NOW, lambda: NOW)
            self.assertEqual(api.created, 1)
            self.assertEqual(api.deleted, [(BOOK, "w")])
            self.assertIsNone(audit(api, CFG))

    def test_expired_excessive_or_wrong_digest_refused(self):
        for cutoff in ("2026-01-01T11:59:00Z", "2026-01-01T12:01:00Z", "2026-01-01T12:21:00Z"):
            with self.assertRaises(ValueError):
                grant_body(cutoff, NOW)
        with self.assertRaises(ValueError):
            config({**CFG, "workbookSha256": "0"*64})

    def test_close_removes_only_writer_even_with_unrelated_drift(self):
        api = Fake()
        grant(api, CFG, CUTOFF, NOW, lambda: NOW)
        api.items[BOOK].append(perm("other@example.test", "reader", "extra"))
        with self.assertRaises(ValueError):
            close(api, CFG)
        self.assertEqual(api.deleted, [(BOOK, "w")])
        self.assertTrue(any(p["id"] == "extra" for p in api.items[BOOK]))


if __name__ == "__main__":
    unittest.main()
