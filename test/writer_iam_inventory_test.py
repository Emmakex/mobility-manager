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
if __name__=="__main__":unittest.main()
