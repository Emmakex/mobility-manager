import json,os,pathlib,subprocess,sys,tempfile,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"scripts"))
from connection_realm_config import write_package,STABLE_CALLBACK
from prepare_connection_resource import project

class ProjectionTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=pathlib.Path(self.temp.name)
        self.package=self.root/"package";self.identity=self.root/"identity";self.out=self.root/"output"
        for p in (self.package,self.identity,self.out):p.mkdir(mode=0o700)
        self.c=write_package(self.package,STABLE_CALLBACK)
        self.public=self.package/"public-identity.json"
        self.public.write_text(json.dumps(dict(subject=self.c["subject"],issuer=self.c["issuer"])))
        self.public.chmod(0o600)
        subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=fixture","-addext","subjectAltName=IP:127.0.0.1","-keyout",str(self.identity/"tls.key"),"-out",str(self.identity/"tls.crt")],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
        (self.identity/"tls.crt").chmod(0o644)
    def test_exact_projection(self):
        cfg=project(self.package,self.identity,self.out)
        self.assertEqual(set(cfg),{"resource","issuer","clientId","clientSecret","ownerSubject","workspaceId","profile"})
        self.assertEqual(cfg["clientSecret"],self.c["clientSecret"])
        self.assertEqual(cfg["ownerSubject"],self.c["subject"])
        self.assertEqual(cfg["profile"],"status")
        self.assertEqual(set(p.name for p in self.out.iterdir()),{"resource.json","issuer-trust.pem"})
        for p in self.out.iterdir():self.assertEqual(p.stat().st_mode&0o777,0o600)
        self.assertEqual((self.out/"issuer-trust.pem").read_bytes(),(self.identity/"tls.crt").read_bytes())
        self.assertNotIn(self.c["rpSecret"],(self.out/"resource.json").read_text())
        self.assertNotIn(self.c["password"],(self.out/"resource.json").read_text())
        with self.assertRaises(ValueError):project(self.package,self.identity,self.out)
    def test_reject_subject_mismatch(self):
        self.public.write_text(json.dumps(dict(subject="unmapped",issuer=self.c["issuer"])))
        with self.assertRaises(ValueError):project(self.package,self.identity,self.out)
        self.assertFalse(any(self.out.iterdir()))
    def test_reject_private_key_or_symlink(self):
        cert=self.identity/"tls.crt"
        cert.unlink();cert.symlink_to(self.identity/"tls.key")
        with self.assertRaises(OSError):project(self.package,self.identity,self.out)
        cert.unlink();cert.write_bytes((self.identity/"tls.key").read_bytes());cert.chmod(0o600)
        with self.assertRaises(ValueError):project(self.package,self.identity,self.out)
        self.assertFalse(any(self.out.iterdir()))
if __name__=="__main__":unittest.main()
