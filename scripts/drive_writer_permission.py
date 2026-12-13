# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Owner-operated Drive v3 permission adapter; no CLI or credential discovery.

The trusted caller must hold exclusive sharing/editing custody, supply a fresh
owner token in memory and pin the production workbook against a local receipt.
Never use a writer token for this adapter. No Sheets API or record access.
"""
from datetime import datetime, timezone
import hashlib
import json
import re
import urllib.error
import urllib.parse
import urllib.request

READER = "mobility-crm-reader@kairoseth-mobility-manager.iam.gserviceaccount.com"
WRITER = "mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com"
FILE = re.compile(r"[A-Za-z0-9_-]{10,150}")
EMAIL = re.compile(r"[^\s@]+@[^\s@]+")
FIELDS = "nextPageToken,permissions(id,type,role,emailAddress,deleted,expirationTime,pendingOwner,permissionDetails)"
MAX_BODY = 262144
MAX_EXPIRY = 900
QUOTA_PROJECT = "kairoseth-mobility-manager"


def require(ok):
    if not ok:
        raise ValueError("DRIVE_WRITER_BOUNDARY_INVALID")


def epoch(value):
    require(isinstance(value, str))
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(dt.tzinfo is not None)
    return dt.timestamp()


def iso(value):
    return datetime.fromtimestamp(value, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class DriveAPI:
    """Fixed host, bounded responses, no redirects, token in memory only."""
    def __init__(self, token):
        require(isinstance(token, str) and re.fullmatch(r"[A-Za-z0-9._~+/-]{20,8192}={0,2}", token))
        self._token = token
        self._opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def request(self, method, path, query, body=None):
        require(method in ("GET", "POST", "DELETE"))
        url = "https://www.googleapis.com/drive/v3/" + path
        if query:
            url += "?" + urllib.parse.urlencode(query)
        headers = {"Authorization": "Bearer " + self._token, "Accept": "application/json",
                   "X-Goog-User-Project": QUOTA_PROJECT}
        payload = None
        if body is not None:
            payload = json.dumps(body, separators=(",", ":")).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=payload, headers=headers, method=method)
        try:
            with self._opener.open(request, timeout=15) as result:
                data = result.read(MAX_BODY + 1)
                require(len(data) <= MAX_BODY)
                if method == "DELETE":
                    require(result.status == 204 and not data)
                    return None
                require(result.status in (200, 201))
                value = json.loads(data)
                require(isinstance(value, dict))
                return value
        except Exception:
            # No provider bodies, request URL, token or account identifiers in errors.
            raise RuntimeError("DRIVE_API_REQUEST_FAILED") from None

    def owner(self):
        return self.request("GET", "about", {"fields": "user(emailAddress)"})["user"]["emailAddress"]

    def metadata(self, file_id):
        require(FILE.fullmatch(file_id))
        return self.request("GET", "files/" + file_id, {
            "fields": "id,mimeType,parents,driveId,trashed,capabilities(canShare)",
            "supportsAllDrives": "true"})

    def permissions(self, file_id):
        require(FILE.fullmatch(file_id))
        values, seen, token = [], set(), None
        for _ in range(10):
            query = {"fields": FIELDS, "pageSize": 100, "supportsAllDrives": "true"}
            if token:
                query["pageToken"] = token
            data = self.request("GET", "files/" + file_id + "/permissions", query)
            items = data.get("permissions")
            require(isinstance(items, list))
            values.extend(items)
            token = data.get("nextPageToken")
            if not token:
                return values
            require(isinstance(token, str) and token not in seen)
            seen.add(token)
        raise ValueError("DRIVE_PERMISSION_PAGINATION_LIMIT")

    def create(self, file_id, expiry):
        require(FILE.fullmatch(file_id))
        return self.request("POST", "files/" + file_id + "/permissions", {
            "fields": "id,type,role,emailAddress,expirationTime",
            "sendNotificationEmail": "false", "supportsAllDrives": "true"
        }, {"type": "user", "role": "writer", "emailAddress": WRITER,
            "expirationTime": iso(expiry)})

    def delete(self, file_id, permission_id):
        require(FILE.fullmatch(file_id))
        require(isinstance(permission_id, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,256}", permission_id))
        self.request("DELETE", "files/" + file_id + "/permissions/" + permission_id,
                     {"supportsAllDrives": "true"})


class WriterPermission:
    def __init__(self, api, file_id, expected_sha256, owner, now):
        require(isinstance(file_id, str) and FILE.fullmatch(file_id))
        require(isinstance(expected_sha256, str) and re.fullmatch(r"[a-f0-9]{64}", expected_sha256))
        require(hashlib.sha256(file_id.encode()).hexdigest() == expected_sha256)
        require(isinstance(owner, str) and EMAIL.fullmatch(owner) and owner not in (READER, WRITER))
        self.api, self.file_id, self.owner, self.now = api, file_id, owner, now

    def _identity(self):
        require(self.api.owner() == self.owner)

    def _permissions(self, file_id):
        items = self.api.permissions(file_id)
        require(isinstance(items, list))
        by_id = {}
        for p in items:
            require(isinstance(p, dict) and isinstance(p.get("id"), str))
            require(re.fullmatch(r"[A-Za-z0-9_-]{1,256}", p["id"]))
            require(p["id"] not in by_id)
            by_id[p["id"]] = p
        return list(by_id.values())

    def _file_metadata(self, file_id, expected_type):
        data = self.api.metadata(file_id)
        require(data.get("id") == file_id and data.get("mimeType") == expected_type)
        require(not data.get("driveId") and data.get("trashed") is False)
        require(data.get("capabilities", {}).get("canShare") is True)
        parents = data.get("parents", [])
        require(isinstance(parents, list) and len(parents) <= 1)
        require(all(isinstance(x, str) and FILE.fullmatch(x) for x in parents))
        return parents

    def _checked(self, items, expected):
        actual = {}
        for p in items:
            require(p.get("type") == "user" and not p.get("deleted") and not p.get("pendingOwner"))
            email = p.get("emailAddress")
            require(isinstance(email, str) and email not in actual)
            require(p.get("role") == expected.get(email))
            if email != WRITER:
                require(not p.get("expirationTime"))
            actual[email] = p
        require(set(actual) == set(expected))
        return actual

    def inspect(self, expiry=None):
        self._identity()
        parents = self._file_metadata(self.file_id, "application/vnd.google-apps.spreadsheet")
        # Require the observed private owner-only ancestor chain, not shared drives.
        visited = {self.file_id}
        while parents:
            parent = parents[0]
            require(parent not in visited and len(visited) <= 32)
            visited.add(parent)
            parents = self._file_metadata(parent, "application/vnd.google-apps.folder")
            self._checked(self._permissions(parent), {self.owner: "owner"})
        roles = {self.owner: "owner", READER: "reader"}
        if expiry is not None:
            roles[WRITER] = "writer"
        observed = self._checked(self._permissions(self.file_id), roles)
        if expiry is not None:
            require(epoch(observed[WRITER].get("expirationTime")) == expiry)
            require(expiry > self.now())
        return observed

    def grant(self, expiry, *, approved):
        require(approved is True and type(expiry) is int)
        require(0 < expiry - self.now() <= MAX_EXPIRY)
        self.inspect()
        require(0 < expiry - self.now() <= MAX_EXPIRY)
        # One create only. An ambiguous response is never retried.
        try:
            created = self.api.create(self.file_id, expiry)
            observed = self.inspect(expiry)[WRITER]
            require(created.get("id") == observed["id"])
            return observed["id"]
        except BaseException:
            # Attempt independent exact-principal cleanup even after timeout.
            # If no reliable closure can be observed, surface uncertainty.
            try:
                self.close(approved=True)
            except Exception:
                raise RuntimeError("DRIVE_WRITER_MANUAL_CLOSE_REQUIRED") from None
            # A timed-out POST could still arrive after the negative readback.
            # Do not claim closure from one observation or open again.
            raise RuntimeError("DRIVE_GRANT_UNCERTAIN_RECHECK_REQUIRED") from None

    def close(self, *, approved):
        require(approved is True)
        self._identity()
        self._file_metadata(self.file_id, "application/vnd.google-apps.spreadsheet")
        # Only the dedicated writer's exact direct file permission is removable.
        # Do not let unrelated drift skip a safe exact-principal revoke.
        matches = [p for p in self._permissions(self.file_id)
                   if p.get("emailAddress") == WRITER]
        require(len(matches) <= 1)
        if matches:
            p = matches[0]
            require(p.get("type") == "user" and p.get("role") in ("writer", "reader", "commenter"))
            require(not p.get("deleted") and not p.get("pendingOwner"))
            require(not any(d.get("inherited") for d in p.get("permissionDetails", [])))
            self.api.delete(self.file_id, p["id"])
        self.inspect()
        # This is observed control-plane closure, not token expiry or guaranteed
        # effective propagation. Re-observe before lifting the editing freeze.
