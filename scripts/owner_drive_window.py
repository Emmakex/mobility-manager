# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-local Drive window; no CRM data access, token persistence or automatic retry.
Use only an independently authorized owner OAuth access token on stdin.
No login, OAuth scope expansion or cloud/OVH activation performed by this script.
"""
import argparse
import json
import os
import select
import signal
import stat
import sys
import time

from drive_writer_permission import DriveAPI, WriterPermission, MAX_EXPIRY, iso, require

MIN_WINDOW = 390
CLOSE_MARGIN = 30


def read_config(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        s = os.fstat(fd)
        require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and
                s.st_uid == os.getuid() and stat.S_IMODE(s.st_mode) == 0o600)
        require(0 < s.st_size <= 4096)
        with os.fdopen(os.dup(fd), "rb") as f:
            data = f.read(4097)
        after = os.fstat(fd)
        require(len(data) == s.st_size == after.st_size and s.st_mtime_ns == after.st_mtime_ns)
        config = json.loads(data)
        require(isinstance(config, dict) and
                set(config) == {"fileId", "workbookSha256", "ownerEmail"})
        return config
    finally:
        os.close(fd)


def deadline(expiry, now):
    require(type(expiry) is int and type(now) is int)
    require(MIN_WINDOW <= expiry - now <= MAX_EXPIRY)
    return expiry - CLOSE_MARGIN


def hold_window(guard, expiry, *, now, confirm, wait, emit, interrupted=lambda: False):
    """One bounded permission attempt. A failed cleanup remains uncertain."""
    guard.inspect()
    end = deadline(expiry, now())
    require(confirm("AUTHORIZE DRIVE WINDOW " + str(expiry)) is True)
    end = deadline(expiry, now())
    require(not interrupted())
    # grant() already performs independent cleanup on an ambiguous create.
    # Do not retry create or silently treat an ambiguous grant as closed.
    guard.grant(expiry, approved=True)
    try:
        if interrupted():
            raise InterruptedError("OWNER_WINDOW_INTERRUPTED")
        emit("MOBILITY_DRIVE_WINDOW_OPEN")
        emit("DRIVE_EXPIRY_EPOCH=" + str(expiry))
        emit("DRIVE_CLOSE_DEADLINE_EPOCH=" + str(end))
        emit("DRIVE_READBACK_VERIFIED")
        if now() >= end:
            raise RuntimeError("DRIVE_WINDOW_ALREADY_ELAPSED")
        wait(end)
        if interrupted():
            raise InterruptedError("OWNER_WINDOW_INTERRUPTED")
    finally:
        guard.close(approved=True)
        emit("MOBILITY_DRIVE_PERMISSION_REMOVAL_OBSERVED")
        emit("RECHECK_CLOUD_LOCAL_TOKEN_EXPIRY_AND_JOURNAL")
    # Observed control-plane closure only, not a proof of effective propagation.


def coordinated_step(guard, mode, expiry, *, now, approved, emit):
    """Owner coordinator port. Outer shell owns consent, deadline and cleanup."""
    require(approved is True)
    if mode == "coordinated-grant":
        deadline(expiry, now())
        guard.grant(expiry, approved=True)
        require(expiry - now() >= MIN_WINDOW)
        emit("MOBILITY_COORDINATED_DRIVE_GRANT_VERIFIED")
    else:
        require(mode == "coordinated-close" and expiry is None)
        guard.close(approved=True)
        emit("MOBILITY_COORDINATED_DRIVE_REMOVAL_OBSERVED")


def main():
    parser = argparse.ArgumentParser(description="Owner-operated exact workbook permission boundary")
    parser.add_argument("mode", choices=("plan", "window", "close", "coordinated-grant", "coordinated-close"))
    parser.add_argument("--config", required=True)
    parser.add_argument("--expires-at", type=int)
    parser.add_argument("--coordinator-approved", action="store_true")
    args = parser.parse_args()
    require(os.getuid() != 0 and not os.environ.get("GITHUB_ACTIONS"))
    coordinated = args.mode in ("coordinated-grant", "coordinated-close")
    require(args.coordinator_approved == coordinated)
    require((args.expires_at is not None) == (args.mode in ("window", "coordinated-grant")))
    if args.mode == "coordinated-grant":
        require(sys.stdout.isatty())
    config = read_config(args.config)
    # Token via an approved local process pipe only, not argv, env, file or logs.
    require(not sys.stdin.isatty())
    raw = sys.stdin.buffer.read(8195)
    require(20 <= len(raw) <= 8194)
    token = raw.decode("ascii").strip()
    del raw
    guard = WriterPermission(DriveAPI(token), config["fileId"],
                             config["workbookSha256"], config["ownerEmail"],
                             lambda: int(time.time()))
    del token
    if coordinated:
        coordinated_step(guard, args.mode, args.expires_at,
                         now=lambda: int(time.time()), approved=args.coordinator_approved,
                         emit=lambda msg: print(msg, flush=True))
        return
    if args.mode == "plan":
        guard.inspect()
        print("MOBILITY_OWNER_DRIVE_PLAN_OK")
        print("NO_PERMISSION_CHANGES")
        print("NO_CRM_WRITES")
        return
    # Positive modes require a separate explicit confirmation in the local TTY.
    with open("/dev/tty", "r") as tty_in, open("/dev/tty", "w", buffering=1) as tty_out:
        require(tty_in.isatty() and tty_out.isatty())

        def confirm(phrase):
            tty_out.write("Confirm exact workbook and dedicated writer. No manual edits until full closure and reconciliation.\n")
            tty_out.write("Type " + phrase + ": ")
            tty_out.flush()
            return tty_in.readline().rstrip("\r\n") == phrase

        if args.mode == "close":
            require(confirm("CLOSE DRIVE WRITER"))
            guard.close(approved=True)
            print("MOBILITY_DRIVE_PERMISSION_REMOVAL_OBSERVED")
            print("RECHECK_CLOUD_LOCAL_TOKEN_EXPIRY_AND_JOURNAL")
            return

        print("PROPOSED_DRIVE_EXPIRY_UTC=" + iso(args.expires_at), flush=True)

        # Defer asynchronous termination to explicit safe points. In particular,
        # a signal between grant return and finally entry must not skip cleanup,
        # and a second signal must not interrupt the revoke/readback.
        stopping = False

        def request_stop(signum, frame):
            nonlocal stopping
            stopping = True

        def wait(end):
            # Also use monotonic elapsed time to prevent wall-clock rollback
            # from extending this terminal's local hold.
            budget = max(0, end - int(time.time()))
            monotonic_end = time.monotonic() + budget
            tty_out.write("Press Enter to close now; automatic local close starts before expiry.\n")
            tty_out.flush()
            while not stopping:
                remaining = min(end - time.time(), monotonic_end - time.monotonic())
                if remaining <= 0:
                    return
                ready, _, _ = select.select([tty_in], [], [], min(remaining, 1))
                if ready:
                    tty_in.readline()
                    return

        for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
            signal.signal(sig, request_stop)
        hold_window(guard, args.expires_at, now=lambda: int(time.time()),
                    confirm=confirm, wait=wait, emit=lambda x: print(x, flush=True),
                    interrupted=lambda: stopping)


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        print("MOBILITY_OWNER_DRIVE_CHECK_OR_CLOSURE_REQUIRED", file=sys.stderr)
        sys.exit(1)
