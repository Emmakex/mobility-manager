# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Root-owned OVH local window wrapper candidate, not authorized for live opening."""
import fcntl
import grp
import hashlib
import json
import os
import pathlib
import pwd
import re
import socket
import stat
import subprocess
import sys
import time
import uuid

from live_client_window import Handoff, open_local, valid_uuid, require
from close_live_client_window import GUARD, WRITER_DIR, SEAL, ENABLE, UNITS, SOCKETS

TIMER = "mobility-writer-pilot-rollback.timer"
CLOSE = "mobility-writer-pilot-rollback.service"
WINDOW = WRITER_DIR / "window.json"
LOCK = "/run/lock/mobility-writer-install.lock"
PY = "/usr/bin/python3"
BUNDLE = ("run_live_client_window.py", "live_client_window.py",
          "close_live_client_window.py", "local-writer-pilot-control.py",
          "writer_client_config.py", "REVISION", *UNITS)


def now():
    return int(time.time())


def read_regular(path, uid, gid, mode, limit=32768):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        s = os.fstat(fd)
        require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1)
        require((s.st_uid, s.st_gid, stat.S_IMODE(s.st_mode)) == (uid, gid, mode))
        require(0 < s.st_size <= limit)
        with os.fdopen(os.dup(fd), "rb") as f:
            data = f.read(limit + 1)
        after = os.fstat(fd)
        require(len(data) == s.st_size == after.st_size and
                s.st_mtime_ns == after.st_mtime_ns and s.st_ctime_ns == after.st_ctime_ns)
        return data
    finally:
        os.close(fd)


def directory(path, uid, gid, mode):
    s = pathlib.Path(path).lstat()
    require(stat.S_ISDIR(s.st_mode))
    require((s.st_uid, s.st_gid, stat.S_IMODE(s.st_mode)) == (uid, gid, mode))


def parse_binding(env_text, web_text, digest):
    require(isinstance(digest, str) and re.fullmatch(r"[a-f0-9]{64}", digest))
    keys = ("MOBILITY_CRM_WORKBOOK_ID", "MOBILITY_CRM_FEDERATION_AUDIENCE",
            "MOBILITY_CRM_FEDERATION_SERVICE_ACCOUNT", "MOBILITY_CRM_ISSUER_DIR")
    env = {}
    for line in env_text.splitlines():
        if not line or line.startswith("#"):
            continue
        key, sep, value = line.partition("=")
        require(sep and re.fullmatch(r"[A-Z0-9_]+", key) and key not in env)
        env[key] = value
    require(all(key in env for key in keys))
    require(not any(env.get(k) for k in ("MOBILITY_CRM_TOKEN_FILE",
                "MOBILITY_CRM_SERVICE_ACCOUNT_FILE", "MOBILITY_CRM_FEDERATION_SUBJECT_FILE")))
    book = env[keys[0]]
    require(re.fullmatch(r"[A-Za-z0-9_-]{20,150}", book))
    require(hashlib.sha256(book.encode()).hexdigest() == digest)
    audience = re.fullmatch(
        r"//iam\.googleapis\.com/projects/([0-9]{6,20})/locations/global/workloadIdentityPools/mobility-ovh/providers/private-oidc",
        env[keys[1]])
    require(audience is not None)
    require(env[keys[2]] == "mobility-crm-reader@kairoseth-mobility-manager.iam.gserviceaccount.com")
    require(env[keys[3]] == "/etc/mobility-runtime/credentials")
    web = json.loads(web_text)
    require(set(web) == {"clientSecret", "membership"})
    require(re.fullmatch(r"[a-f0-9]{64}", web["clientSecret"]))
    membership = web["membership"]
    require(set(membership) == {"workspaceId", "ownerSubject", "members"})
    require(membership["workspaceId"] == "mobility-owner")
    owner = membership["ownerSubject"]
    require(valid_uuid(owner))
    members = membership["members"]
    require(isinstance(members, list) and 1 <= len(members) <= 100)
    seen = set()
    for member in members:
        require(set(member) == {"subject", "role", "enabled"})
        require(valid_uuid(member["subject"]) and member["subject"] not in seen)
        require(type(member["enabled"]) is bool)
        require(member["role"] in ("owner", "admin", "commercial", "operator", "driver", "accounting", "reader"))
        require((member["role"] == "owner") == (member["subject"] == owner))
        seen.add(member["subject"])
    require(any(m["subject"] == owner and m["enabled"] is True for m in members))
    return owner, book, audience.group(1)


def binding(digest):
    web = pwd.getpwnam("mobility-web")
    directory("/etc/mobility-web", 0, web.pw_gid, 0o710)
    env = read_regular("/etc/mobility-runtime/runtime.env", 0, 0, 0o600).decode()
    config = read_regular("/etc/mobility-web/web.json", web.pw_uid, web.pw_gid, 0o400).decode()
    return parse_binding(env, config, digest)


def run(args, timeout=15):
    result = subprocess.run(args, check=True, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, timeout=timeout,
                            env={"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LC_ALL": "C"})
    return result.stdout.strip()


def state(unit, field, execute=run):
    return execute(["systemctl", "show", unit, "-p", field, "--value"], 10)


def verify_bundle():
    require(os.getuid() == 0 and socket.gethostname().split(".")[0] == "kairoseth-devops-01")
    require(pathlib.Path(__file__).absolute().parent == GUARD)
    directory(GUARD, 0, 0, 0o755)
    for name in BUNDLE:
        read_regular(GUARD / name, 0, 0, 0o644, 131072)
    require(re.fullmatch(r"[a-f0-9]{40}\n?", (GUARD / "REVISION").read_text()))


def check_closed():
    for unit in UNITS:
        require(state(unit, "ActiveState") == "inactive")
        require(state(unit, "UnitFileState") == "static")
    for unit in (TIMER, CLOSE, ENABLE):
        require(state(unit, "LoadState") == "not-found")
    require(not any(os.path.lexists(p) for p in (*SOCKETS, WINDOW, WRITER_DIR / SEAL)))


def verify_layout():
    for unit in UNITS:
        installed = pathlib.Path("/etc/systemd/system") / unit
        candidate = read_regular(GUARD / unit, 0, 0, 0o644)
        base = read_regular(installed, 0, 0, 0o644)
        require(state(unit, "FragmentPath") == str(installed))
        require(state(unit, "NeedDaemonReload") == "no")
        if unit.endswith(".service"):
            require(base == candidate.replace(b" --no-network-family-autoselection", b""))
            start = [line for line in candidate.splitlines() if line.startswith(b"ExecStart=")]
            require(len(start) == 1)
            drop = installed.with_name(unit + ".d") / "96-ipv4.conf"
            require(read_regular(drop, 0, 0, 0o644) ==
                    b"[Service]\nExecStart=\n" + start[0] + b"\n")
            require(state(unit, "DropInPaths") == str(drop))
            require("argv[]=" + start[0].decode().split("=", 1)[1] + " ;" in state(unit, "ExecStart"))
        else:
            require(base == candidate and not state(unit, "DropInPaths"))


def check_socket(path, group):
    s = pathlib.Path(path).lstat()
    require(stat.S_ISSOCK(s.st_mode) and s.st_uid == 0 and
            s.st_gid == grp.getgrnam(group).gr_gid and stat.S_IMODE(s.st_mode) == 0o660)


def issuer(mode):
    result = run(["runuser", "-u", "ubuntu", "--", "env", "-i",
                  "HOME=/home/ubuntu", "PATH=/usr/bin:/bin", PY, "-E", "-s", "-B",
                  str(GUARD / "local-writer-pilot-control.py"), mode], 60)
    if mode == "plan":
        require("WRITER_DISABLED" in result.splitlines() and
                "MOBILITY_LOCAL_WRITER_PILOT_PLAN_OK" in result.splitlines())
    else:
        require("WRITER_TEMPORARILY_ENABLED" in result.splitlines() and
                "READER_CLIENT_UNCHANGED" in result.splitlines())


def preflight():
    check_closed()
    verify_layout()
    directory(WRITER_DIR, 0, 0, 0o700)
    writer = pwd.getpwnam("mobility-writer")
    journal = pathlib.Path("/var/lib/mobility-client-journal")
    directory(journal, writer.pw_uid, writer.pw_gid, 0o700)
    require(not any(journal.iterdir()))
    oldstate = pathlib.Path("/var/lib/mobility-writer-window")
    if os.path.lexists(oldstate):
        directory(oldstate, writer.pw_uid, writer.pw_gid, 0o700)
        require(not any(oldstate.iterdir()))
    key = (WRITER_DIR / "journal-aes256.key").lstat()
    require(stat.S_ISREG(key.st_mode) and key.st_nlink == 1 and
            (key.st_uid, key.st_gid, stat.S_IMODE(key.st_mode), key.st_size) == (0, 0, 0o600, 32))
    ubuntu = pwd.getpwnam("ubuntu")
    stage = pathlib.Path("/home/ubuntu/.mobility-writer-staging")
    directory(stage, ubuntu.pw_uid, ubuntu.pw_gid, 0o700)
    for name in ("client.json", "public-identity.json"):
        require(read_regular(WRITER_DIR / name, 0, 0, 0o600) ==
                read_regular(stage / name, ubuntu.pw_uid, ubuntu.pw_gid, 0o600))
    ca = pathlib.Path("/home/ubuntu/.mobility-identity-staging/tls.crt")
    c = ca.lstat()
    require(c.st_uid == ubuntu.pw_uid and not (stat.S_IMODE(c.st_mode) & 0o022))
    require(read_regular(WRITER_DIR / "tls.crt", 0, 0, 0o600) ==
            read_regular(ca, c.st_uid, c.st_gid, stat.S_IMODE(c.st_mode)))
    for unit in ("mobility-private-web.service", "mobility-connection-proxy.service",
                 "mobility-connection-gateway.service", "mobility-crm-health.service",
                 "mobility-crm-dashboard.socket", "mobility-owner-session.socket"):
        require(state(unit, "ActiveState") == "active")
    check_socket("/run/mobility-owner-session.sock", "mobility-writer")
    issuer("plan")
    check_closed()


def guard_args(deadline, current):
    # Both absolute and monotonic deadline; start closing five seconds early.
    stop = deadline - 5
    require(type(deadline) is int and 0 < stop - current <= 300)
    return ["systemd-run", "--quiet", "--unit=" + CLOSE.removesuffix(".service"),
            "--on-active=" + str(stop - current) + "s", "--on-calendar=@" + str(stop),
            "--timer-property=AccuracySec=1s", "--timer-property=RandomizedDelaySec=0",
            "--property=Type=oneshot", "--property=RemainAfterExit=yes",
            "--property=TimeoutStartSec=300s", "--property=UMask=0077",
            PY, "-E", "-s", "-B", str(GUARD / "close_live_client_window.py")]


def verify_guard(deadline, execute=run, clock=now, exists=os.path.lexists):
    require(not exists(WRITER_DIR / SEAL) and clock() < deadline - 5)
    require(state(TIMER, "ActiveState", execute) == "active")
    require(state(TIMER, "SubState", execute) == "waiting")
    require(state(TIMER, "Unit", execute) == CLOSE)
    expected = PY + " -E -s -B " + str(GUARD / "close_live_client_window.py")
    require("argv[]=" + expected + " ;" in state(CLOSE, "ExecStart", execute))
    require(state(CLOSE, "ActiveState", execute) == "inactive")
    require(not exists(WRITER_DIR / SEAL))


def arm_close(deadline):
    require(not os.path.lexists(WRITER_DIR / SEAL))
    run(guard_args(deadline, now()), 15)


def publish_window(window, directory_path=WRITER_DIR):
    dfd = os.open(directory_path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        require(not os.path.lexists(directory_path / SEAL))
        fd = os.open("window.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=dfd)
        with os.fdopen(fd, "wb") as file:
            file.write(json.dumps(window, separators=(",", ":"), ensure_ascii=True).encode())
            file.flush()
            os.fsync(file.fileno())
        os.fsync(dfd)
    finally:
        os.close(dfd)


def active_job():
    require(state(ENABLE, "MainPID") == str(os.getpid()))
    require(state(ENABLE, "ActiveState") in ("active", "activating"))


def activate_job():
    # Entire opening runs in one cancelable systemd service.
    active_job()
    window = json.loads(read_regular(WINDOW, 0, 0, 0o600))
    deadline = window["expiresAt"] // 1000
    require(window["kind"] == "supervised-client-write-window" and
            window["exclusiveEditorConfirmed"] is True and
            180000 <= window["expiresAt"] - window["openedAt"] <= 300000)
    require(window["openedAt"] <= now() * 1000 and deadline - now() >= 150)
    verify_guard(deadline)
    issuer("enable")
    active_job()
    verify_guard(deadline)
    require(deadline - now() >= 120)
    run(["systemctl", "start", "mobility-client-grid.socket",
         "mobility-client-review.socket", "mobility-client-grid.service",
         "mobility-client-review.service"], 25)
    verify_guard(deadline)
    print("MOBILITY_LIVE_LOCAL_ACTIVATION_JOB_OK")


def activate():
    result = run(["systemd-run", "--quiet", "--wait", "--pipe", "--collect",
                  "--unit=" + ENABLE.removesuffix(".service"), "--property=Type=exec",
                  "--property=RuntimeMaxSec=90s", "--property=TimeoutStopSec=5s",
                  "--property=KillMode=control-group", "--property=UMask=0077",
                  "--property=LimitCORE=0", "--property=IPAddressDeny=any",
                  "--property=IPAddressAllow=127.0.0.1/32",
                  PY, "-E", "-s", "-B", str(GUARD / "run_live_client_window.py"), "_activate"], 100)
    require(result.splitlines() == ["MOBILITY_LIVE_LOCAL_ACTIVATION_JOB_OK"])


def verify_ready():
    for unit in UNITS:
        require(state(unit, "ActiveState") == "active")
    check_socket(SOCKETS[0], "mobility-web")
    check_socket(SOCKETS[1], "mobility-writer")
    for unit, marker in (("mobility-client-grid.service", "MOBILITY_CLIENT_GRID_READY"),
                         ("mobility-client-review.service", "MOBILITY_CLIENT_REVIEW_WINDOW_READY")):
        invocation = state(unit, "InvocationID")
        require(re.fullmatch(r"[a-f0-9]{32}", invocation))
        found = False
        for _ in range(5):
            output = run(["journalctl", "_SYSTEMD_INVOCATION_ID=" + invocation,
                          "--no-pager", "-o", "cat", "-n", "30"], 10)
            if marker in output.splitlines():
                found = True
                break
            time.sleep(1)
        require(found)
        require(state(unit, "InvocationID") == invocation and state(unit, "ActiveState") == "active")


def close():
    # Never retire guard or journal here.
    result = run([PY, "-E", "-s", "-B", str(GUARD / "close_live_client_window.py")], 310)
    require("MOBILITY_LOCAL_LIVE_WINDOW_CLOSED" in result.splitlines())
    print("MOBILITY_LOCAL_LIVE_WINDOW_CLOSED")
    print("JOURNAL_WINDOW_AND_SEAL_RETAINED")
    print("CLOUD_AND_DRIVE_CLOSURE_REQUIRED")


def main():
    verify_bundle()
    args = sys.argv[1:]
    if args == ["_activate"]:
        activate_job()
        return
    if args == ["close"]:
        close()
        return
    require((len(args) == 2 and args[0] == "plan") or
            (len(args) == 5 and args[0] == "--authorize-live-local-window"))
    fd = os.open(LOCK, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        s = os.fstat(fd)
        require(stat.S_ISREG(s.st_mode) and s.st_uid == 0 and s.st_nlink == 1)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        owner, book, project = binding(args[1])
        if args[0] == "plan":
            preflight()
            print("MOBILITY_LIVE_LOCAL_PLAN_OK")
            print("NO_WRITER_ACTIVATION")
            print("NO_IAM_CHANGES")
            print("NO_CRM_WRITES")
            return
        require(sys.stdin.isatty() and sys.stdout.isatty())
        require(args[2] == project and all(re.fullmatch(r"[0-9]{10}", x) for x in args[3:]))
        handoff = Handoff(project, int(args[3]), int(args[4]))
        handoff.deadline(now())
        consent = input("Confirm exact owner operation, fresh cloud/Drive readiness and no manual edits until closure: type AUTHORIZE LIVE CLIENT WINDOW: ")
        require(consent == "AUTHORIZE LIVE CLIENT WINDOW")
        deadline = open_local(handoff=handoff, owner_subject=owner, workbook_id=book,
                     window_id=str(uuid.uuid4()), now=now, exclusive_confirmed=True,
                     preflight=preflight, arm_close=arm_close, verify_guard=verify_guard,
                     publish_window=publish_window, activate=activate,
                     verify_ready=verify_ready, close_local=close)
        print("MOBILITY_LIVE_LOCAL_WINDOW_READY")
        print("LOCAL_WINDOW_DEADLINE_EPOCH=" + str(deadline))
        print("OWNER_BROWSER_PREVIEW_AND_CONFIRM_REQUIRED")
        print("CLOUD_AND_DRIVE_CLOSURE_REQUIRED")
    finally:
        os.close(fd)


if __name__ == "__main__":
    try:
        main()
    except BaseException:
        print("MOBILITY_LIVE_LOCAL_FAILED_REVIEW_CLOSURE", file=sys.stderr)
        sys.exit(1)
