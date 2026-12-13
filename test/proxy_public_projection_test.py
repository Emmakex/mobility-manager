import json,os,pathlib,sys,tempfile,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from connection_realm_config import write_package,STABLE_CALLBACK
from prepare_proxy_public_config import project

class PublicProjectionTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root=pathlib.Path(self.temp.name)
        self.package=root/"package";self.out=root/"out"
        self.package.mkdir(mode=0o700);self.out.mkdir(mode=0o700)
        self.source=write_package(self.package,STABLE_CALLBACK)
    def test_exact_public_projection(self):
        expected={"profile":"status","callback":STABLE_CALLBACK}
        self.assertEqual(project(self.package,self.out),expected)
        self.assertEqual([x.name for x in self.out.iterdir()],["proxy-callback.json"])
        p=self.out/"proxy-callback.json"
        self.assertEqual(json.loads(p.read_text()),expected)
        self.assertEqual(p.stat().st_mode&0o777,0o600)
        for name in ("password","rpSecret","clientSecret","subject"):
            self.assertNotIn(self.source[name],p.read_text())
        with self.assertRaises(ValueError):project(self.package,self.out)
    def test_active_web_projection_matches_installer(self):
        expected={"profile":"status-web","callback":STABLE_CALLBACK}
        self.assertEqual(project(self.package,self.out,"status-web"),expected)
        p=self.out/"proxy-callback.json"
        self.assertEqual(p.read_bytes(),(json.dumps(expected,separators=(",",":"))+"\n").encode())
        self.assertEqual(p.stat().st_mode&0o777,0o600)
        for name in ("password","rpSecret","clientSecret","subject"):
            self.assertNotIn(self.source[name],p.read_text())
    def test_invalid_profile_refused(self):
        with self.assertRaises(ValueError):project(self.package,self.out,"anything")
        self.assertFalse(any(self.out.iterdir()))
    def test_refuse_nonprivate_destination(self):
        self.out.chmod(0o755)
        with self.assertRaises(ValueError):project(self.package,self.out)
        self.assertFalse(any(self.out.iterdir()))
if __name__=="__main__":unittest.main()
