# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-operated Drive grant candidate. No writer token or IAM change.
Only a reviewed, separately approved coordinated live window may use grant.
"""
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import stat
import sys
import urllib.error
import urllib.parse
import urllib.request

WRITER = "mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com"
READER = "mobility-crm-reader@kairoseth-mobility-manager.iam.gserviceaccount.com"
BASE = "https://www.googleapis.com/drive/v3/"
SHEET = "application/vnd.google-apps.spreadsheet"
FOLDER = "application/vnd.google-apps.folder"
FIELDS = "id,mimeType,parents,driveId,trashed,ownedByMe,writersCanShare,capabilities(canShare)"
PERMISSIONS = "nextPageToken,permissions(id,type,role,emailAddress,deleted,expirationTime,view,pendingOwner)"
ID = re.compile(r"[A-Za-z0-9_-]{1,200}")
EMAIL = re.compile(r"[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
UTC = dt.timezone.utc


def require(condition, code):
    if not condition:
        raise ValueError(code)


def config(raw):
    require(isinstance(raw, dict) and set(raw) == {"workbookId", "workbookSha256", "ownerEmail"}, "DRIVE_CONFIG_INVALID")
    workbook, digest, owner = raw["workbookId"], raw["workbookSha256"], raw["ownerEmail"]
    require(isinstance(workbook, str) and ID.fullmatch(workbook) and len(workbook) >= 20, "DRIVE_WORKBOOK_INVALID")
    require(isinstance(digest, str) and hashlib.sha256(workbook.encode()).hexdigest() == digest, "DRIVE_WORKBOOK_DIGEST_MISMATCH")
    require(isinstance(owner, str) and EMAIL.fullmatch(owner) and owner not in (READER, WRITER), "DRIVE_OWNER_INVALID")
    return raw


def expiry(value):
    require(isinstance(value, str) and re.fullmatch(r"20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z", value), "DRIVE_EXPIRY_INVALID")
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00"))


def grant_body(cutoff, now):
    remaining = (expiry(cutoff) - now).total_seconds()
    require(120 <= remaining <= 1200, "DRIVE_EXPIRY_OUTSIDE_WINDOW")
    return {"type": "user", "role": "writer", "emailAddress": WRITER, "expirationTime": cutoff}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Drive:
    def __init__(self, token):
        require(bool(re.fullmatch(r"[A-Za-z0-9._~+/-]{20,8192}={0,2}", token)), "DRIVE_TOKEN_INVALID")
        self.token = token
        self.opener = urllib.request.build_opener(NoRedirect())

    def call(self, path, query=None, method="GET", body=None):
        require(re.fullmatch(r"(?:about|files/[A-Za-z0-9_-]+(?:/permissions(?:/[A-Za-z0-9_-]+)?)?)", path), "DRIVE_PATH_INVALID")
        url = BASE + path + ("?" + urllib.parse.urlencode(query) if query else "")
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(url, data=data, method=method, headers={
            "Authorization": "Bearer " + self.token, "Accept": "application/json",
            "Content-Type": "application/json"})
        try:
            with self.opener.open(request, timeout=15) as response:
                raw = response.read(1048577)
                require(len(raw) <= 1048576, "DRIVE_RESPONSE_LIMIT")
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            status = error.code
            error.close()
            raise ValueError("DRIVE_HTTP_" + str(status)) from None

    def owner(self):
        return self.call("about", {"fields": "user(emailAddress)"})["user"]["emailAddress"]

    def file(self, file_id):
        return self.call("files/" + file_id, {"fields": FIELDS, "supportsAllDrives": "true"})

    def permissions(self, file_id):
        result, seen, token = [], set(), None
        for _ in range(20):
            query = {"fields": PERMISSIONS, "pageSize": 100, "supportsAllDrives": "true",
                     "includePermissionsForView": "published"}
            if token:
                query["pageToken"] = token
            page = self.call("files/" + file_id + "/permissions", query)
            require(isinstance(page, dict) and isinstance(page.get("permissions"), list), "DRIVE_PERMISSION_PAGE_INVALID")
            result.extend(page["permissions"])
            token = page.get("nextPageToken")
            if not token:
                return result
            require(isinstance(token, str) and token not in seen, "DRIVE_PERMISSION_PAGINATION_INVALID")
            seen.add(token)
        raise ValueError("DRIVE_PERMISSION_PAGE_LIMIT")

    def create(self, file_id, body):
        return self.call("files/" + file_id + "/permissions",
                         {"fields": "id,type,role,emailAddress,expirationTime", "sendNotificationEmail": "false",
                          "supportsAllDrives": "true"}, "POST", body)

    def delete(self, file_id, permission_id):
        return self.call("files/" + file_id + "/permissions/" + permission_id,
                         {"supportsAllDrives": "true"}, "DELETE")


def check_file(api, file_id, kind):
    item = api.file(file_id)
    require(isinstance(item, dict) and item.get("id") == file_id and item.get("mimeType") == kind
            and item.get("ownedByMe") is True and not item.get("driveId")
            and item.get("trashed") is False
            and (kind != SHEET or item.get("capabilities", {}).get("canShare") is True),
            "DRIVE_FILE_OWNERSHIP_OR_TYPE")
    return item


def permission_map(api, file_id):
    items = api.permissions(file_id)
    require(isinstance(items, list) and 1 <= len(items) <= 2000, "DRIVE_PERMISSION_LIST_INVALID")
    ids = set()
    for p in items:
        require(isinstance(p, dict) and isinstance(p.get("id"), str) and ID.fullmatch(p["id"])
                and p["id"] not in ids, "DRIVE_PERMISSION_ID_INVALID")
        ids.add(p["id"])
    return items


def audit(api, cfg, cutoff=None, now=None):
    owner, workbook = cfg["ownerEmail"], cfg["workbookId"]
    require(api.owner() == owner, "DRIVE_OPERATOR_NOT_OWNER")
    root_id = api.file("root").get("id")
    require(isinstance(root_id, str) and ID.fullmatch(root_id), "DRIVE_ROOT_INVALID")
    seen, current, writer_id = set(), workbook, None
    for _ in range(16):
        require(current not in seen, "DRIVE_ANCESTRY_CYCLE")
        seen.add(current)
        is_workbook = current == workbook
        item = check_file(api, current, SHEET if is_workbook else FOLDER)
        if is_workbook:
            require(item.get("writersCanShare") is False, "DRIVE_WRITERS_CAN_SHARE")
        expected = {owner: "owner"}
        if is_workbook:
            expected[READER] = "reader"
            if cutoff:
                expected[WRITER] = "writer"
        for p in permission_map(api, current):
            email = p.get("emailAddress")
            require(p.get("type") == "user" and isinstance(email, str)
                    and email in expected and p.get("role") == expected[email]
                    and not p.get("deleted") and not p.get("pendingOwner") and not p.get("view"),
                    "DRIVE_UNEXPECTED_PERMISSION")
            del expected[email]
            if email == WRITER:
                observed = expiry(p.get("expirationTime"))
                require(now is not None and now < observed <= expiry(cutoff)
                        and observed == expiry(cutoff), "DRIVE_WRITER_EXPIRY_MISMATCH")
                writer_id = p["id"]
            else:
                require(not p.get("expirationTime"), "DRIVE_BASELINE_EXPIRING_PERMISSION")
        require(not expected, "DRIVE_EXPECTED_PERMISSION_MISSING")
        parents = item.get("parents", [])
        if current == root_id:
            require(parents == [], "DRIVE_ROOT_PARENT_UNEXPECTED")
            return writer_id
        require(isinstance(parents, list) and len(parents) == 1
                and isinstance(parents[0], str) and ID.fullmatch(parents[0]), "DRIVE_ANCESTRY_INVALID")
        current = parents[0]
    raise ValueError("DRIVE_ANCESTRY_LIMIT")


def close(api, cfg):
    # Closure does not require the unchanged sharing baseline BEFORE revocation.
    # It never revokes an unrelated identity or changes parent-folder sharing.
    workbook = cfg["workbookId"]
    require(api.owner() == cfg["ownerEmail"], "DRIVE_OPERATOR_NOT_OWNER")
    check_file(api, workbook, SHEET)
    matches = [p for p in permission_map(api, workbook)
               if p.get("type") == "user" and p.get("emailAddress") == WRITER]
    require(len(matches) <= 1, "DRIVE_WRITER_PERMISSION_AMBIGUOUS")
    if matches:
        p = matches[0]
        require(p.get("role") in ("reader", "commenter", "writer") and not p.get("deleted")
                and not p.get("pendingOwner") and not p.get("view"), "DRIVE_WRITER_PERMISSION_REVIEW")
        api.delete(workbook, p["id"])
    audit(api, cfg)


def grant(api, cfg, cutoff, now, clock):
    body = grant_body(cutoff, now)
    audit(api, cfg)
    # No automatic retry. Even an ambiguous response enters closure; absence on
    # readback is not proof that a late/in-flight create cannot take effect.
    try:
        grant_body(cutoff, clock())
        result = api.create(cfg["workbookId"], body)
        require(isinstance(result, dict) and isinstance(result.get("id"), str), "DRIVE_CREATE_RESPONSE_INVALID")
        observed = audit(api, cfg, cutoff, clock())
        require(observed == result["id"], "DRIVE_GRANT_READBACK_MISMATCH")
    except Exception:
        try:
            close(api, cfg)
        except Exception:
            raise ValueError("DRIVE_GRANT_UNCERTAIN_MANUAL_CLOSE_REQUIRED") from None
        raise ValueError("DRIVE_GRANT_FAILED_RECHECK_CLOSURE_REQUIRED") from None


def read_private(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as f:
        s = os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid == os.getuid()
                and stat.S_IMODE(s.st_mode) == 0o600 and s.st_nlink == 1
                and 0 < s.st_size <= 8192, "DRIVE_PRIVATE_CONFIG_METADATA")
        raw = f.read(8193)
        require(len(raw) == s.st_size, "DRIVE_PRIVATE_CONFIG_SIZE")
        return config(json.loads(raw))


def main():
    require(len(sys.argv) in (3, 5), "DRIVE_ARGUMENTS_INVALID")
    mode = sys.argv[1]
    require((mode in ("plan", "close") and len(sys.argv) == 3)
            or (mode == "--authorize-expiring-grant" and len(sys.argv) == 5), "DRIVE_ARGUMENTS_INVALID")
    cfg = read_private(sys.argv[2])
    if mode == "--authorize-expiring-grant":
        cutoff, receipt = sys.argv[3:5]
        grant_body(cutoff, dt.datetime.now(UTC))
        # Approval comes from an interactive owner terminal, not the token pipe.
        require(os.environ.get("GITHUB_ACTIONS") != "true", "DRIVE_GRANT_CI_FORBIDDEN")
        with open("/dev/tty", "w", encoding="utf-8") as prompt:
            prompt.write("Grant the dedicated writer temporary Editor access to this entire workbook. Type AUTHORIZE EXPIRING DRIVE GRANT: ")
            prompt.flush()
        with open("/dev/tty", "r", encoding="utf-8") as tty:
            require(tty.readline().strip() == "AUTHORIZE EXPIRING DRIVE GRANT", "DRIVE_GRANT_NOT_AUTHORIZED")
    raw = sys.stdin.buffer.read(8195)
    require(len(raw) <= 8194, "DRIVE_TOKEN_INPUT_LIMIT")
    api = Drive(raw.decode("ascii").strip())
    if mode == "plan":
        audit(api, cfg)
        print("MOBILITY_DRIVE_CLOSED_BASELINE_OK")
        print("NO_DRIVE_CHANGES")
    elif mode == "close":
        close(api, cfg)
        print("MOBILITY_DRIVE_WRITER_GRANT_ABSENT")
    else:
        audit(api, cfg)
        # Durable non-secret receipt BEFORE create. Never overwrite or reuse.
        fd = os.open(receipt, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"workbookSha256": cfg["workbookSha256"], "expirationTime": cutoff,
                       "kind": "expiring-drive-writer-grant-intent"}, f)
            f.flush()
            os.fsync(f.fileno())
        parent = os.open(str(pathlib.Path(receipt).parent), os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(parent)
        finally:
            os.close(parent)
        grant(api, cfg, cutoff, dt.datetime.now(UTC), lambda: dt.datetime.now(UTC))
        print("MOBILITY_DRIVE_EXPIRING_GRANT_VERIFIED")
        print("DRIVE_EXPIRATION_UTC=" + cutoff)
        print("CLOUD_AND_LOCAL_WINDOW_STILL_SEPARATE")
    print("NO_IAM_CHANGES")
    print("NO_CRM_WRITES")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        code = str(error)
        print(code if re.fullmatch(r"DRIVE_[A-Z_0-9]+", code) else "DRIVE_CONTROL_FAILED", file=sys.stderr)
        sys.exit(1)
