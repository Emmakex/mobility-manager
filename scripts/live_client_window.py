# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Local supervised window controller, offline-testable.
No cloud/Drive calls. Not a complete deployment or authorization.
Only the future root-owned orchestration wrapper may invoke these ports.
"""
from dataclasses import dataclass
import re
import uuid

# Deliberately separate from the 180s identity-only pilot.
# Maximum local review duration, cloud close margin, and minimum opening budget.
LOCAL_MAX = 300
CLOUD_MARGIN = 30
MIN_LOCAL = 180
MAX_CLOUD = 600


def require(value):
    if not value:
        raise ValueError("LIVE_WINDOW_INVALID")


def valid_uuid(value):
    return isinstance(value, str) and str(uuid.UUID(value)) == value


@dataclass(frozen=True)
class Handoff:
    project_number: str
    opened_epoch: int
    deadline_epoch: int

    def deadline(self, now):
        require(isinstance(self.project_number, str) and
                re.fullmatch(r"[0-9]{6,20}", self.project_number))
        require(all(type(x) is int for x in
                    (now, self.opened_epoch, self.deadline_epoch)))
        require(0 < self.opened_epoch <= now < self.deadline_epoch)
        require(0 < self.deadline_epoch - self.opened_epoch <= MAX_CLOUD)
        end = min(now + LOCAL_MAX, self.deadline_epoch - CLOUD_MARGIN)
        require(end - now >= MIN_LOCAL)
        return end


def make_window(handoff, now, owner_subject, workbook_id, window_id):
    require(valid_uuid(owner_subject) and valid_uuid(window_id))
    require(isinstance(workbook_id, str) and
            re.fullmatch(r"[A-Za-z0-9_-]{20,150}", workbook_id))
    end = handoff.deadline(now)
    return {
        "version": 1,
        "kind": "supervised-client-write-window",
        "windowId": window_id,
        "ownerSubject": owner_subject,
        "workbookId": workbook_id,
        "projectNumber": handoff.project_number,
        "openedAt": now * 1000,
        "expiresAt": end * 1000,
        "exclusiveEditorConfirmed": True,
    }


def open_local(*, handoff, owner_subject, workbook_id, window_id, now,
               exclusive_confirmed, preflight, arm_close, verify_guard,
               publish_window, enable_issuer, start_sockets, verify_ready,
               close_local):
    """Fail closed on any opening error; never retry or remove evidence.
    The wrapper must obtain owner/workbook from trusted local config,
    hold the installation lock, enforce explicit operator consent, and
    run enable/start in a single cancelable systemd opening job.
    arm_close must schedule an independent root-owned deadline and
    verify_guard must check the same timer, including remaining time.
    No port is supplied by a browser or MCP caller.
    """
    require(exclusive_confirmed is True)
    preflight()
    window = make_window(handoff, now(), owner_subject, workbook_id, window_id)
    deadline = window["expiresAt"] // 1000
    # Treat a failed/ambiguous arm as potentially armed. Always close.
    try:
        arm_close(deadline)
        verify_guard(deadline)
        require(deadline - now() >= MIN_LOCAL)
        publish_window(window)  # root-only O_EXCL and fsync; no overwrite
        verify_guard(deadline)
        require(deadline - now() >= 150)
        enable_issuer()
        verify_guard(deadline)
        require(deadline - now() >= 120)
        start_sockets()
        verify_guard(deadline)
        require(deadline - now() >= 120)
        verify_ready()
        require(deadline - now() >= 120)
    except BaseException:
        # Closure failure must be surfaced, not silently reported as closed.
        close_local()
        raise
    return deadline
