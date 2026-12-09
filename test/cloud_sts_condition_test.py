# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
import copy,json,pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from cloud_sts_condition import base_condition,bounded_condition,restore_action,verify_open
ID={"issuer":"https://mobility-issuer.kairoseth.com/realms/mobility-workload","audience":"mobility-google-wif-writer","clientId":"mobility-writer-workload","subject":"12345678-1234-1234-1234-123456789abc","jwks":{"keys":[{"kid":"fixture"}]}}
NUMBER="123456789"
CUTOFF="1796839000"
def provider(disabled=True):
    return {"name":f"projects/{NUMBER}/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc","state":"ACTIVE","disabled":disabled,"attributeMapping":{"google.subject":"assertion.sub"},"attributeCondition":bounded_condition(ID,CUTOFF),"oidc":{"issuerUri":ID["issuer"],"allowedAudiences":[ID["audience"]],"jwksJson":json.dumps(ID["jwks"])}}
class TestCondition(unittest.TestCase):
    def test_exact_bound(self):
        self.assertEqual(bounded_condition(ID,CUTOFF),base_condition(ID)+" && int(assertion.exp) <= "+CUTOFF)
        verify_open(provider(False),ID,CUTOFF,NUMBER)
    def test_restore_only_disabled_known_condition(self):
        self.assertEqual(restore_action(provider(),ID,NUMBER),"RESTORE_BASE_CONDITION")
        p=provider();p["attributeCondition"]=base_condition(ID)
        self.assertEqual(restore_action(p,ID,NUMBER),"BASE_CONDITION_PRESENT")
        for p in (provider(False),dict(provider(),attributeCondition="true"),dict(provider(),actorProviders=["unexpected"]),dict(provider(),name="projects/999999999/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc")):
            with self.assertRaises(ValueError):restore_action(p,ID,NUMBER)
    def test_drift_and_invalid_cutoff(self):
        for cutoff in ("1","1796839000 || true","1796839001"):
            with self.assertRaises(ValueError):verify_open(provider(False),ID,cutoff,NUMBER)
        p=copy.deepcopy(provider(False));p["oidc"]["jwksJson"]='{"keys":[{"kid":"other"}]}'
        with self.assertRaises(ValueError):verify_open(p,ID,CUTOFF,NUMBER)
if __name__=="__main__":unittest.main()
