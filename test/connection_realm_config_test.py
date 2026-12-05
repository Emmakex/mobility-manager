import pathlib, sys, tempfile, unittest, os, json
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from connection_realm_config import build_config,write_package,FIXTURE_CALLBACK,PUBLIC_ORIGIN,STABLE_CALLBACK,load_production_package
class ConfigTests(unittest.TestCase):
    def test_exact_callback_and_independent_secrets(self):
        cb="https://chatgpt.com/connector/oauth/test-only"
        c,r=build_config(cb)
        self.assertEqual(c["issuer"],PUBLIC_ORIGIN+"/realms/mobility-connection")
        self.assertEqual(c["resource"],PUBLIC_ORIGIN+"/mcp")
        self.assertEqual(r["attributes"]["frontendUrl"],PUBLIC_ORIGIN)
        self.assertEqual(r["clients"][0]["redirectUris"],[cb])
        self.assertEqual(r["clients"][0]["attributes"]["pkce.code.challenge.method"],"S256")
        self.assertNotEqual(c["rpSecret"],c["clientSecret"])
        self.assertNotEqual(c["password"],c["rpSecret"])
        self.assertFalse(r["users"][0]["emailVerified"])
        self.assertFalse(r["users"][0]["enabled"])
        self.assertTrue(r["users"][0]["credentials"][0]["temporary"])
        self.assertEqual(r["users"][0]["requiredActions"],["UPDATE_PASSWORD","CONFIGURE_TOTP"])
        self.assertTrue(r["bruteForceProtected"])
        for client in r["clients"]:
            self.assertFalse(client["serviceAccountsEnabled"])
            self.assertFalse(client["directAccessGrantsEnabled"])
            self.assertFalse(client["implicitFlowEnabled"])
    def test_stable_callback_exact_only(self):
        _,r=build_config(STABLE_CALLBACK)
        self.assertEqual(r["clients"][0]["redirectUris"],[STABLE_CALLBACK])
        _,f=build_config(STABLE_CALLBACK,fixture=True)
        self.assertTrue(f["users"][0]["enabled"])
        for cb in (STABLE_CALLBACK+"/",STABLE_CALLBACK+"?x=1",STABLE_CALLBACK+"#x","https://chatgpt.com/connector/oauth/"):
            with self.assertRaises(ValueError):build_config(cb)
    def test_reject_unsafe_callback(self):
        for cb in (FIXTURE_CALLBACK,"https://chatgpt.com.evil.test/connector/oauth/test","https://chatgpt.com/connector/oauth/*","http://chatgpt.com/connector/oauth/test","https://chatgpt.com/connector/oauth/test?other=1"):
            with self.assertRaises(ValueError):build_config(cb)
    def test_production_package_rejects_modified_realm_and_fixture(self):
        with tempfile.TemporaryDirectory() as d:
            data=write_package(d,STABLE_CALLBACK)
            self.assertEqual(load_production_package(d),data)
            p=pathlib.Path(d)/"realm.json"
            realm=json.loads(p.read_text())
            realm["users"][0]["enabled"]=True
            p.write_text(json.dumps(realm))
            with self.assertRaises(ValueError):load_production_package(d)
        with tempfile.TemporaryDirectory() as d:
            write_package(d,FIXTURE_CALLBACK,fixture=True)
            with self.assertRaises(ValueError):load_production_package(d)
    def test_package_exclusive_private_files(self):
        with tempfile.TemporaryDirectory() as d:
            old=os.umask(0o077)
            try:
                write_package(d,FIXTURE_CALLBACK,fixture=True)
                for name in ("realm.json","private.json"):
                    self.assertEqual((pathlib.Path(d)/name).stat().st_mode&0o777,0o600)
                with self.assertRaises(FileExistsError):write_package(d,FIXTURE_CALLBACK,fixture=True)
            finally:os.umask(old)
if __name__=="__main__":unittest.main()
