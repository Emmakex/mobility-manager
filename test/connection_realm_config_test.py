import pathlib, sys, tempfile, unittest, os
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from connection_realm_config import build_config,write_package,FIXTURE_CALLBACK,PUBLIC_ORIGIN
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
        for client in r["clients"]:
            self.assertFalse(client["serviceAccountsEnabled"])
            self.assertFalse(client["directAccessGrantsEnabled"])
            self.assertFalse(client["implicitFlowEnabled"])
    def test_reject_unsafe_callback(self):
        for cb in (FIXTURE_CALLBACK,"https://chatgpt.com.evil.test/connector/oauth/test","https://chatgpt.com/connector/oauth/*","http://chatgpt.com/connector/oauth/test","https://chatgpt.com/connector/oauth/test?other=1"):
            with self.assertRaises(ValueError):build_config(cb)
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
