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
WRITER_DIR = pathlib.Path("/etc/mobility-writer")
SEAL = "live-window-closing"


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


def seal_closure(directory, uid=0, gid=0):
    """Persistently block a late opener; never remove this marker on failure."""
    dfd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        s = os.fstat(dfd)
        if (s.st_uid, s.st_gid, stat.S_IMODE(s.st_mode)) != (uid, gid, 0o700):
            raise ValueError("SEAL_DIRECTORY")
        try:
            fd = os.open(SEAL, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                         0o600, dir_fd=dfd)
            try:
                os.write(fd, b"closing\n")
                os.fsync(fd)
            finally:
                os.close(fd)
        except FileExistsError:
            s = os.stat(SEAL, dir_fd=dfd, follow_symlinks=False)
            if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1 or (s.st_uid, s.st_gid, stat.S_IMODE(s.st_mode)) != (uid, gid, 0o600):
                raise ValueError("SEAL_FILE")
        os.fsync(dfd)
    finally:
        os.close(dfd)


def main():
    if len(sys.argv) != 1 or os.getuid() != 0 or socket.gethostname().split(".")[0] != "kairoseth-devops-01":
        print("LOCAL_LIVE_WINDOW_CLOSE_CONTEXT_INVALID", file=sys.stderr)
        return 1
    errors = []
    try:
        seal_closure(WRITER_DIR)
    except Exception:
        errors.append("SEAL_CLOSURE")
    errors.extend(close_local(command, lambda: disable_issuer(command), os.path.lexists))
    if errors:
        for error in errors:
            print("LOCAL_CLOSE_UNCERTAIN=" + error, file=sys.stderr)
        print("MOBILITY_LOCAL_MANUAL_CLOSE_REQUIRED", file=sys.stderr)
        return 1
    print("MOBILITY_LOCAL_LIVE_WINDOW_CLOSED")
    print("JOURNAL_AND_WINDOW_RETAINED")
    print("CLOSURE_SEAL_RETAINED")
    print("CLOUD_AND_DRIVE_CLOSURE_STILL_REQUIRED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
