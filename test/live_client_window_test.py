# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from live_client_window import Handoff, make_window, open_local

NOW = 1800000000
OWNER = "12345678-1234-4234-8234-123456789abc"
WINDOW = "98765432-4321-4321-8321-cba987654321"
BOOK = "fixture_workbook_123456789"
HANDOFF = Handoff("123456789", NOW - 5, NOW + 390)


class LocalWindow(unittest.TestCase):
    def exercise(self, failure=None, confirmed=True, handoff=HANDOFF, delays=None):
        events = []
        clock = [NOW]
        delays = delays or {}

        def step(name):
            def run(*args):
                events.append(name)
                clock[0] += delays.get(name, 0)
                if name == "publish":
                    self.assertEqual(args[0]["ownerSubject"], OWNER)
                    self.assertEqual(args[0]["workbookId"], BOOK)
                if name == failure:
                    raise RuntimeError(name)
            return run

        try:
            end = open_local(handoff=handoff, owner_subject=OWNER,
                             workbook_id=BOOK, window_id=WINDOW,
                             now=lambda: clock[0],
                             exclusive_confirmed=confirmed,
                             preflight=step("preflight"), arm_close=step("arm"),
                             verify_guard=step("guard"), publish_window=step("publish"),
                             enable_issuer=step("enable"), start_sockets=step("start"),
                             verify_ready=step("ready"), close_local=step("close"))
        except (ValueError, RuntimeError):
            return events, None
        return events, end

    def test_exact_manifest_and_budget(self):
        w = make_window(HANDOFF, NOW, OWNER, BOOK, WINDOW)
        self.assertEqual(w["expiresAt"], (NOW + 300) * 1000)
        self.assertEqual(w["openedAt"], NOW * 1000)
        self.assertIs(w["exclusiveEditorConfirmed"], True)
        h = Handoff("123456789", NOW - 5, NOW + 220)
        self.assertEqual(make_window(h, NOW, OWNER, BOOK, WINDOW)["expiresAt"],
                         (NOW + 190) * 1000)

    def test_open_order_and_no_implicit_consent(self):
        events, end = self.exercise()
        self.assertEqual(events, ["preflight", "arm", "guard", "publish", "guard",
                                  "enable", "guard", "start", "guard", "ready"])
        self.assertEqual(end, NOW + 300)
        self.assertEqual(self.exercise(confirmed=False), ([], None))

    def test_reject_stale_future_short_or_excessive_handoff(self):
        for h in (Handoff("123456789", NOW+1, NOW+400),
                  Handoff("123456789", NOW-400, NOW-1),
                  Handoff("123456789", NOW-1, NOW+180),
                  Handoff("123456789", NOW-1, NOW+700)):
            self.assertEqual(self.exercise(handoff=h), (["preflight"], None))

    def test_partial_failure_closes_once_and_never_retries(self):
        for failure in ("arm", "guard", "publish", "enable", "start", "ready"):
            events, end = self.exercise(failure=failure)
            self.assertIsNone(end)
            self.assertEqual(events[-1], "close")
            self.assertEqual(events.count("close"), 1)
            self.assertLessEqual(events.count("enable"), 1)
            self.assertLessEqual(events.count("start"), 1)

    def test_slow_enable_or_ready_fails_closed(self):
        events, end = self.exercise(delays={"enable": 181})
        self.assertIsNone(end)
        self.assertNotIn("start", events)
        self.assertEqual(events[-1], "close")
        events, end = self.exercise(delays={"ready": 181})
        self.assertIsNone(end)
        self.assertEqual(events[-1], "close")


if __name__ == "__main__":
    unittest.main()
