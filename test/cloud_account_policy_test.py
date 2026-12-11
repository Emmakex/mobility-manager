# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import copy,pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from cloud_account_policy import plan,verify,restore
ID={"issuer":"https://mobility-issuer.kairoseth.com/realms/mobility-workload","audience":"mobility-google-wif-writer","clientId":"mobility-writer-workload","subject":"12345678-1234-1234-1234-123456789abc","jwks":{"keys":[]}}
NUMBER="123456789"
CUTOFF="2026-12-09T18:45:00Z"
class PolicyTest(unittest.TestCase):
    def test_exact_grant_and_current_etag_restore(self):
        p=plan({"etag":"before","bindings":[]},ID,NUMBER,CUTOFF)
        self.assertEqual(p["etag"],"before")
        self.assertEqual(p["version"],3)
        self.assertEqual(p["bindings"],[{"role":"roles/iam.workloadIdentityUser","members":["principal://iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/mobility-writer/subject/12345678-1234-1234-1234-123456789abc"],"condition":{"title":"mobility_writer_account_probe","expression":'request.time < timestamp("2026-12-09T18:45:00Z")'}}])
        p["etag"]="after"
        verify(p,ID,NUMBER,CUTOFF)
        self.assertEqual(restore(p,ID,NUMBER),{"etag":"after","version":3,"bindings":[]})
        self.assertIsNone(restore({"etag":"closed"},ID,NUMBER))
    def test_refuse_nonempty_policy_or_missing_etag(self):
        for p in ({},{"etag":"x","bindings":[{}]},{"etag":"x","auditConfigs":[{}]}):
            with self.assertRaises(ValueError):plan(p,ID,NUMBER,CUTOFF)
    def test_refuse_drift_not_overwrite(self):
        p=plan({"etag":"x"},ID,NUMBER,CUTOFF)
        variants=[]
        for key,value in (("role","roles/iam.serviceAccountTokenCreator"),("members",["allUsers"]),("condition",{"title":"other","expression":"true"})):
            q=copy.deepcopy(p);q["bindings"][0][key]=value;variants.append(q)
        q=copy.deepcopy(p);q["bindings"].append({"role":"roles/viewer","members":["allUsers"]});variants.append(q)
        for q in variants:
            with self.assertRaises(ValueError):restore(q,ID,NUMBER)
        with self.assertRaises(ValueError):verify(p,ID,NUMBER,"2026-12-09T18:46:00Z")
if __name__=="__main__":unittest.main()
