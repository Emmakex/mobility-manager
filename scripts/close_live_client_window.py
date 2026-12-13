# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Local closure candidate. No cloud calls, opening, journal mutation or token export."""
import os
import pathlib
import socket
import stat
import subprocess
import sys

UNITS = ("mobility-client-review.socket", "mobility-client-grid.socket",
         "mobility-client-review.service", "mobility-client-grid.service")
ENABLE = "mobility-writer-pilot-enable.service"
SOCKETS = ("/run/mobility-client-review.sock", "/run/mobility-client-grid.sock")
GUARD = pathlib.Path("/opt/mobility-writer-pilot-guard")


def command(args, timeout):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True, timeout=timeout,
                          env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin"}).stdout.strip()


def disable_issuer(run):
    meta = GUARD.lstat()
    if not stat.S_ISDIR(meta.st_mode) or (meta.st_uid, meta.st_gid, stat.S_IMODE(meta.st_mode)) != (0, 0, 0o755):
        raise ValueError("GUARD_DIRECTORY")
    for name in ("local-writer-pilot-control.py", "writer_client_config.py"):
        meta = (GUARD / name).lstat()
        if not stat.S_ISREG(meta.st_mode) or (meta.st_uid, meta.st_gid, stat.S_IMODE(meta.st_mode)) != (0, 0, 0o644):
            raise ValueError("GUARD_FILE")
    result = run(["runuser", "-u", "ubuntu", "--", "env", "-i",
                  "HOME=/home/ubuntu", "PATH=/usr/bin:/bin",
                  "/usr/bin/python3", "-E", "-s", "-B",
                  str(GUARD / "local-writer-pilot-control.py"), "disable"], 60)
    if result.splitlines() != ["WRITER_CLIENT_DISABLED_CONFIRMED"]:
        raise ValueError("ISSUER_DISABLE_UNCONFIRMED")


def close_local(run, disable, exists):
    errors = []

    def step(label, action):
        try:
            action()
        except Exception:
            errors.append(label)

    def state(unit, field):
        return run(["systemctl", "show", unit, "-p", field, "--value"], 10)

    def stop_enable():
        loaded = state(ENABLE, "LoadState")
        if loaded == "not-found":
            return
        if loaded != "loaded":
            raise ValueError("ENABLE_LOAD_STATE")
        run(["systemctl", "stop", ENABLE], 20)

    def verify_unit(unit):
        if state(unit, "ActiveState") != "inactive":
            raise ValueError("UNIT_NOT_INACTIVE")

    def verify_enable():
        if state(ENABLE, "LoadState") != "not-found":
            verify_unit(ENABLE)

    def verify_sockets():
        if any(exists(path) for path in SOCKETS):
            raise ValueError("SOCKET_PRESENT")

    # Cancel the bounded opening job before closing sockets, preventing a
    # concurrent opener from starting them again after the stop request.
    # A failed stop never skips independent issuer disable.
    step("STOP_ENABLE", stop_enable)
    step("STOP_REVIEW_GRID", lambda: run(["systemctl", "stop", *UNITS], 110))
    step("DISABLE_ISSUER", disable)
    for unit in UNITS:
        step("VERIFY_" + unit, lambda unit=unit: verify_unit(unit))
    step("VERIFY_ENABLE", verify_enable)
    step("VERIFY_SOCKET_PATHS", verify_sockets)
    return errors


def main():
    if len(sys.argv) != 1 or os.getuid() != 0 or socket.gethostname().split(".")[0] != "kairoseth-devops-01":
        print("LOCAL_LIVE_WINDOW_CLOSE_CONTEXT_INVALID", file=sys.stderr)
        return 1
    errors = close_local(command, lambda: disable_issuer(command), os.path.lexists)
    if errors:
        for error in errors:
            print("LOCAL_CLOSE_UNCERTAIN=" + error, file=sys.stderr)
        print("MOBILITY_LOCAL_MANUAL_CLOSE_REQUIRED", file=sys.stderr)
        return 1
    print("MOBILITY_LOCAL_LIVE_WINDOW_CLOSED")
    print("JOURNAL_AND_WINDOW_RETAINED")
    print("CLOUD_AND_DRIVE_CLOSURE_STILL_REQUIRED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
