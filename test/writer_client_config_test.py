"""Offline writer representation checks; no Keycloak or Google requests."""
import pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from writer_client_config import writer_client,CLIENT,AUDIENCE,verify_writer_config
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
    def test_inert_keycloak_normalization_only(self):
        c=writer_client("a"*64)
        c["protocolMappers"][1]["config"]["lightweight.claim"]="false"
        verify_writer_config(c)
        c["protocolMappers"][1]["config"]["lightweight.claim"]="true"
        with self.assertRaises(ValueError):verify_writer_config(c)
    def test_effective_keycloak_userinfo_false(self):
        c=writer_client("a"*64)
        c["protocolMappers"][1]["config"]["userinfo.token.claim"]="false"
        verify_writer_config(c)
    def test_unexpected_claims_rejected(self):
        for k,v in (("included.client.audience","other"),("included.client.audience",""),("userinfo.token.claim","true"),("unknown.claim","false")):
            c=writer_client("a"*64);c["protocolMappers"][1]["config"][k]=v
            with self.assertRaises(ValueError):verify_writer_config(c)
    def test_default_scopes_only_allowed_before_cleanup(self):
        c=writer_client("a"*64);c["defaultClientScopes"]=["profile"]
        verify_writer_config(c,allow_default_scopes=True)
        with self.assertRaises(ValueError):verify_writer_config(c)
        c["enabled"]=True
        with self.assertRaises(ValueError):verify_writer_config(c,allow_default_scopes=True)
if __name__=="__main__":unittest.main()
