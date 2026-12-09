"""Offline writer representation checks; no Keycloak or Google requests."""
import pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from writer_client_config import writer_client,CLIENT,AUDIENCE
class WriterConfigTest(unittest.TestCase):
    def test_disabled_confidential_service_account(self):
        c=writer_client("a"*64)
        self.assertEqual(c["clientId"],CLIENT)
        self.assertTrue(c["serviceAccountsEnabled"])
        for k in ("enabled","publicClient","standardFlowEnabled","directAccessGrantsEnabled","implicitFlowEnabled","fullScopeAllowed"):
            self.assertIs(c[k],False)
        for k in ("redirectUris","webOrigins","defaultClientScopes","optionalClientScopes"):
            self.assertEqual(c[k],[])
    def test_writer_audience_only(self):
        c=writer_client("b"*64)
        self.assertEqual({m["protocolMapper"] for m in c["protocolMappers"]},{"oidc-sub-mapper","oidc-audience-mapper"})
        self.assertEqual(c["protocolMappers"][1]["config"]["included.custom.audience"],AUDIENCE)
        self.assertNotEqual(AUDIENCE,"mobility-google-wif")
    def test_invalid_secret(self):
        for v in ("short","z"*64,None):
            with self.assertRaises(ValueError):writer_client(v)
if __name__=="__main__":unittest.main()
