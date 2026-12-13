# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import copy
import json
import subprocess
import pathlib
import sys
import unittest
from importlib.machinery import SourceFileLoader
m=SourceFileLoader("edge_logging",str(pathlib.Path(__file__).resolve().parents[1]/"scripts/check-mobility-edge-logging.py")).load_module()
def fixture(skip=True):
    branch={"match":[{"path":sorted(m.PATHS)}],"handle":[{"handler":"subroute","routes":[{"handle":[{"handler":"vars","log_skip":skip}]},{"handle":[{"handler":"reverse_proxy","upstreams":[{"dial":"unix//etc/caddy/sites/.mobility-gateway.sock"}]}]}]}]}
    return {"apps":{"http":{"servers":{"srv":{"logs":{"logger_names":{"other.example":["log0"]}},"routes":[{"match":[{"host":[m.HOST]}],"handle":[{"handler":"subroute","routes":[{"handle":[{"handler":"subroute","routes":[branch]}]}]}]},{"match":[{"host":["other.example"]}],"handle":[{"handler":"static_response","body":"fixture"}]}]}}}}}
def review_fixture():
    x = fixture()
    routes = x["apps"]["http"]["servers"]["srv"]["routes"][0]["handle"][0]["routes"][0]["handle"][0]["routes"]
    general = routes[0]
    general["handle"][0]["routes"][1]["handle"][0]["transport"] = {"protocol":"http", "dial_timeout":3_000_000_000, "response_header_timeout":30_000_000_000}
    review = copy.deepcopy(general)
    review["match"] = [{"path":["/app/clients"],"method":["POST"]}]
    review["handle"][0]["routes"][1]["handle"][0]["transport"]["response_header_timeout"] = 190_000_000_000
    routes.insert(0, review)
    return x, routes
class Scope(unittest.TestCase):
    def test_review_digest_and_legacy_mode(self):
        x, _ = review_fixture()
        self.assertEqual(m.inspect(fixture(),True),m.inspect(copy.deepcopy(x),True,True))
        with self.assertRaises(ValueError): m.inspect(x,True)
    def test_review_rejects_bad_match_logging_target_and_timeout(self):
        for fault in ("method","path","skip","target","review_timeout","general_timeout","order"):
            x, routes = review_fixture()
            branch = routes[0]
            proxy = branch["handle"][0]["routes"][1]["handle"][0]
            if fault == "method": branch["match"][0]["method"] = ["GET","POST"]
            if fault == "path": branch["match"][0]["path"] = ["/app/*"]
            if fault == "skip": branch["handle"][0]["routes"][0]["handle"][0]["log_skip"] = False
            if fault == "target": proxy["upstreams"][0]["dial"] = "127.0.0.1:8080"
            if fault == "review_timeout": proxy["transport"]["response_header_timeout"] = 30_000_000_000
            if fault == "general_timeout": routes[1]["handle"][0]["routes"][1]["handle"][0]["transport"]["response_header_timeout"] = 190_000_000_000
            if fault == "order": routes.reverse()
            with self.subTest(fault=fault), self.assertRaises(ValueError): m.inspect(x,True,True)
    def test_actual_caddy_review_adapter(self):
        root = pathlib.Path(__file__).resolve().parents[1]
        def adapt(name):
            source = (root / "deploy/edge" / name).read_text()
            result = subprocess.run(["docker","run","--rm","-i","--network","none","--entrypoint","caddy","caddy:2.11.7","adapt","--config","-","--adapter","caddyfile"], input=source, text=True, capture_output=True, check=True, timeout=120)
            return json.loads(result.stdout)
        before = adapt("mobility-private-only.caddy")
        after = adapt("mobility-private-review.caddy")
        self.assertEqual(m.inspect(before,True),m.inspect(after,True,True))
        staff = adapt("mobility-private-staff.caddy")
        with self.assertRaises(ValueError): m.inspect(copy.deepcopy(staff),True,True)
        self.assertEqual(m.inspect(adapt("mobility-private-only.caddy"),True),m.inspect(staff,True,True,staff=True))

    def test_generated_group_equivalence_is_opt_in(self):
        def grouped(labels):
            x = fixture()
            other = x["apps"]["http"]["servers"]["srv"]["routes"][1]
            other["handle"] = [{"handler":"subroute","routes":[
                {"group": label, "match":[{"path":[f"/{i}"]}],
                 "handle":[{"handler":"static_response","body":str(i)}]}
                for i, label in enumerate(labels)]}]
            return x
        a = grouped(["group8","group8","group9"])
        b = grouped(["group18","group18","group19"])
        raw = lambda x: m.inspect(copy.deepcopy(x),True)
        canonical = lambda x: m.inspect(copy.deepcopy(x),True,normalize_groups=True)
        self.assertNotEqual(raw(a),raw(b))
        self.assertEqual(canonical(a),canonical(b))
        for labels in (["group18","group19","group19"],
                       ["group18","group18","group18"],
                       ["group18","group19","group20"],
                       ["group18","group18","custom"]):
            with self.subTest(labels=labels):
                self.assertNotEqual(canonical(a),canonical(grouped(labels)))
        for mutation in ("body", "order", "logger", "group_removed", "handler_group"):
            x = copy.deepcopy(b)
            server = x["apps"]["http"]["servers"]["srv"]
            routes = server["routes"][1]["handle"][0]["routes"]
            if mutation == "body": routes[0]["handle"][0]["body"] = "changed"
            if mutation == "order": routes.reverse()
            if mutation == "logger": server["logs"] = {}
            if mutation == "group_removed": del routes[0]["group"]
            if mutation == "handler_group": routes[0]["handle"][0]["group"] = "group18"
            with self.subTest(mutation=mutation):
                self.assertNotEqual(canonical(a),canonical(x))

    def test_group_mapping_preserves_cross_subroute_partition(self):
        def build(labels):
            x = fixture()
            other = x["apps"]["http"]["servers"]["srv"]["routes"][1]
            other["handle"] = [
                {"handler":"subroute","routes":[{"group": label,
                 "handle":[{"handler":"static_response","body":str(i)}]}]}
                for i, label in enumerate(labels)]
            return x
        digest = lambda labels: m.inspect(build(labels),True,normalize_groups=True)
        self.assertEqual(digest(["group7","group7"]),digest(["group99","group99"]))
        self.assertNotEqual(digest(["group7","group7"]),digest(["group99","group100"]))

    def test_actual_multisite_adapter_group_equivalence(self):
        root = pathlib.Path(__file__).resolve().parents[1]
        other = """
z-other.example {
    route {
        handle /a {
            respond "a"
        }
        handle /b {
            respond "b"
        }
        handle {
            respond "fallback"
        }
    }
}
"""
        def adapt(name, suffix=other):
            source = (root / "deploy/edge" / name).read_text() + suffix
            result = subprocess.run(["docker","run","--rm","-i","--network","none","--entrypoint","caddy","caddy:2.11.7","adapt","--config","-","--adapter","caddyfile"], input=source, text=True, capture_output=True, check=True, timeout=120)
            return json.loads(result.stdout)
        before = adapt("mobility-private-only.caddy")
        after = adapt("mobility-private-review.caddy")
        self.assertEqual(m.inspect(before,True,normalize_groups=True),
                         m.inspect(after,True,True,normalize_groups=True))
        before = adapt("mobility-private-only.caddy")
        changed = adapt("mobility-private-review.caddy",other.replace('respond "a"','respond "changed"'))
        self.assertNotEqual(m.inspect(before,True,normalize_groups=True),
                            m.inspect(changed,True,True,normalize_groups=True))

    def test_digest_ignores_only_mobility(self):
        before=fixture(False);after=fixture(True)
        self.assertEqual(m.inspect(before,False),m.inspect(after,True))
    def test_rejects_missing_skip(self):
        with self.assertRaises(ValueError):m.inspect(fixture(False),True)
    def test_other_logger_change_detected(self):
        before=fixture(True);after=copy.deepcopy(before)
        after["apps"]["http"]["servers"]["srv"]["logs"]={}
        self.assertNotEqual(m.inspect(before,False),m.inspect(after,True))
    def test_other_host_change_detected(self):
        before=fixture(True);after=copy.deepcopy(before)
        after["apps"]["http"]["servers"]["srv"]["routes"][1]["handle"][0]["body"]="changed"
        self.assertNotEqual(m.inspect(before,False),m.inspect(after,True))
    def test_missing_host_rejected(self):
        x=fixture();x["apps"]["http"]["servers"]["srv"]["routes"].pop(0)
        with self.assertRaises(ValueError):m.inspect(x,True)
if __name__=="__main__":unittest.main()
