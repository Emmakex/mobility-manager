"""Offline contract test; fake gcloud only, no Google credentials or network."""
import base64,json,os,pathlib,subprocess,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
SCRIPT=ROOT/"scripts/google-writer-wif-provision.sh"
ISSUER="https://mobility-issuer.kairoseth.com/realms/mobility-workload"
READER="f0000000-0000-4000-8000-000000000001"
WRITER="f0000000-0000-4000-8000-000000000002"
FAKE=r'''#!/usr/bin/env python3
import json,os,sys
a=sys.argv[1:]
with open(os.environ["FAKE_LOG"],"a") as f: f.write(json.dumps(a)+"\n")
def arg(k): return next(x.split("=",1)[1] for x in a if x.startswith(k+"="))
def out(x): print(json.dumps(x))
issuer="https://mobility-issuer.kairoseth.com/realms/mobility-workload"
reader="f0000000-0000-4000-8000-000000000001"
writer="f0000000-0000-4000-8000-000000000002"
sa="mobility-crm-writer@synthetic-project.iam.gserviceaccount.com"
def provider(w):
    sub=writer if w else reader
    client="mobility-writer-workload" if w else "mobility-workload"
    aud="mobility-google-wif-writer" if w else "mobility-google-wif"
    return dict(state="ACTIVE",disabled=w,oidc=dict(issuerUri=issuer,allowedAudiences=[aud]),attributeMapping={"google.subject":"assertion.sub"},attributeCondition=f"assertion.sub == '{sub}' && assertion.azp == '{client}' && assertion.iss == '{issuer}'")
if a[:2]==["projects","describe"]: print("123456789")
elif a[:2]==["projects","get-iam-policy"]: out({"bindings":[]})
elif a[:4]==["iam","workload-identity-pools","providers","describe"]: out(provider(arg("--workload-identity-pool")=="mobility-writer"))
elif a[:3]==["iam","service-accounts","list"]: out([{"email":sa}] if os.environ.get("FAKE_EXISTING")=="1" else [])
elif a[:3]==["iam","workload-identity-pools","list"]: out([])
elif a[:3]==["iam","service-accounts","describe"]: out({"email":sa,"disabled":True})
elif a[:3]==["iam","service-accounts","get-iam-policy"]: out({"bindings":[]})
elif a[:3]==["iam","service-accounts","create"]: assert a[3]=="mobility-crm-writer"
elif a[:3]==["iam","service-accounts","disable"]: assert a[3]==sa
elif a[:3]==["iam","workload-identity-pools","create"]: assert a[3]=="mobility-writer"
elif a[:4]==["iam","workload-identity-pools","providers","create-oidc"]:
    assert "--disabled" in a and arg("--workload-identity-pool")=="mobility-writer"
    assert arg("--attribute-condition")==provider(True)["attributeCondition"]
else: raise SystemExit("UNEXPECTED_COMMAND")
'''
class WriterCloudTest(unittest.TestCase):
    def invoke(self,mode,subject=WRITER,existing=False):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d); fake=root/"gcloud";fake.write_text(FAKE);fake.chmod(0o700)
            log=root/"calls";identity=root/"identity.json"
            n=base64.urlsafe_b64encode(bytes([128])+bytes(254)+bytes([1])).decode().rstrip("=")
            identity.write_text(json.dumps(dict(issuer=ISSUER,audience="mobility-google-wif-writer",clientId="mobility-writer-workload",subject=subject,jwks={"keys":[dict(kty="RSA",use="sig",alg="RS256",kid="fixture",n=n,e="AQAB")]})))
            env={**os.environ,"PATH":str(root)+os.pathsep+os.environ["PATH"],"MOBILITY_GOOGLE_PROJECT":"synthetic-project","FAKE_LOG":str(log),"FAKE_EXISTING":"1" if existing else "0"}
            p=subprocess.run(["bash",str(SCRIPT),mode,str(identity)],env=env,capture_output=True,text=True,timeout=30)
            calls=[json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
            writes=[a for a in calls if a[:3] in [["iam","service-accounts","create"],["iam","service-accounts","disable"],["iam","workload-identity-pools","create"]] or a[:4]==["iam","workload-identity-pools","providers","create-oidc"]]
            return p,writes
    def test_plan_is_read_only(self):
        p,w=self.invoke("plan");self.assertEqual(p.returncode,0,p.stderr);self.assertEqual(w,[]);self.assertIn("NO_CLOUD_CHANGES",p.stdout)
    def test_apply_only_creates_disabled_unbound_resources(self):
        p,w=self.invoke("apply");self.assertEqual(p.returncode,0,p.stderr);self.assertEqual(len(w),4);self.assertIn("NO_WRITER_IAM_BINDINGS",p.stdout)
    def test_reader_subject_rejected(self):
        p,w=self.invoke("apply",subject=READER);self.assertNotEqual(p.returncode,0);self.assertEqual(w,[])
    def test_existing_account_rejected(self):
        p,w=self.invoke("apply",existing=True);self.assertNotEqual(p.returncode,0);self.assertEqual(w,[])
if __name__=="__main__": unittest.main()
