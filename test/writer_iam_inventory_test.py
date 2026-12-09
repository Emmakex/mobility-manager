# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from writer_iam_inventory import inspect_policy
NUMBER="123456789"
ACCOUNT="mobility-crm-writer@kairoseth-mobility-manager.iam.gserviceaccount.com"
POOL=f"iam.googleapis.com/projects/{NUMBER}/locations/global/workloadIdentityPools/mobility-writer"
class InventoryTest(unittest.TestCase):
    def test_writer_and_broad_members(self):
        members=["serviceAccount:"+ACCOUNT,"principal://"+POOL+"/subject/fixture","principalSet://"+POOL+"/*","allAuthenticatedUsers","group:fixture@example.test","user:owner@example.test"]
        self.assertEqual(inspect_policy({"bindings":[{"role":"roles/viewer","members":members}]},NUMBER,ACCOUNT),{"writer":3,"broad":1,"group":1})
    def test_empty_and_malformed(self):
        self.assertEqual(inspect_policy({"bindings":[]},NUMBER,ACCOUNT),{"writer":0,"broad":0,"group":0})
        with self.assertRaises(ValueError):inspect_policy({"bindings":[{"members":[]}]},NUMBER,ACCOUNT)
class AncestryTest(unittest.TestCase):
    def test_exact_project_id_and_number(self):
        from writer_iam_ancestors import parse_ancestors
        project="kairoseth-mobility-manager"
        parents=[{"type":"folder","id":"123"},{"type":"organization","id":"456"}]
        for ident in (project,NUMBER,int(NUMBER)):
            self.assertEqual(parse_ancestors([{"type":"project","id":ident}]+parents,project,NUMBER),[("folder","123"),("organization","456")])
        self.assertEqual(parse_ancestors([{"type":"project","id":project}],project,NUMBER),[])
    def test_reject_foreign_project_and_invalid_parents(self):
        from writer_iam_ancestors import parse_ancestors
        project="kairoseth-mobility-manager"
        base={"type":"project","id":project}
        for data in ([{"type":"project","id":"wrong"}],[base,{"type":"project","id":NUMBER}],[base,{"type":"folder","id":"bad"}],[base,{"type":"organization","id":"12"},{"type":"folder","id":"34"}],[base,{"type":"folder","id":"12"},{"type":"folder","id":"12"}]):
            with self.assertRaises(ValueError):parse_ancestors(data,project,NUMBER)
if __name__=="__main__":unittest.main()
