# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import copy
import pathlib
import sys
import unittest
from importlib.machinery import SourceFileLoader
m=SourceFileLoader("edge_logging",str(pathlib.Path(__file__).resolve().parents[1]/"scripts/check-mobility-edge-logging.py")).load_module()
def fixture(skip=True):
    branch={"match":[{"path":sorted(m.PATHS)}],"handle":[{"handler":"subroute","routes":[{"handle":[{"handler":"vars","log_skip":skip}]},{"handle":[{"handler":"reverse_proxy","upstreams":[{"dial":"unix//etc/caddy/sites/.mobility-gateway.sock"}]}]}]}]}
    return {"apps":{"http":{"servers":{"srv":{"logs":{"logger_names":{"other.example":["log0"]}},"routes":[{"match":[{"host":[m.HOST]}],"handle":[{"handler":"subroute","routes":[{"handle":[{"handler":"subroute","routes":[branch]}]}]}]},{"match":[{"host":["other.example"]}],"handle":[{"handler":"static_response","body":"fixture"}]}]}}}}}
class Scope(unittest.TestCase):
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
