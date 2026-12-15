# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
"""Offline staged-window orchestration test: fake gcloud and sleep, real policy helpers.
No credentials, cloud network, real wait or real identity changes.
"""
import json,os,pathlib,pty,select,shutil,subprocess,tempfile,time,unittest,errno,re
ROOT=pathlib.Path(__file__).resolve().parents[1]
IDENTITY={"issuer":"https://mobility-issuer.kairoseth.com/realms/mobility-workload","audience":"mobility-google-wif-writer","clientId":"mobility-writer-workload","subject":"12345678-1234-1234-1234-123456789abc","jwks":{"keys":[]}}
MOCK='''#!/usr/bin/env python3
import json,os,pathlib,sys
p=pathlib.Path(os.environ["MOCK_STATE"])
s=json.loads(p.read_text())
a=sys.argv[1:]
def save(event):
    s["events"].append(event)
    p.write_text(json.dumps(s))
def emit(x): print(json.dumps(x))
if pathlib.Path(sys.argv[0]).name=="sleep":
    if a==["5"]:
        assert s["provider"]["disabled"] and not s["accountDisabled"]
        sys.exit(0)
    assert a==["480"] and s["accountDisabled"] and s["provider"]["disabled"] and len(s["policy"]["bindings"])==1
    save("wait")
    sys.exit(1 if os.environ.get("MOCK_ABORT_WAIT")=="1" else 0)
if a[:2]==["auth","print-access-token"]: print("synthetic_fixture_token")
elif a[:2]==["projects","describe"]: print("123456789")
elif a[:3]==["iam","service-accounts","get-iam-policy"]: emit(s["policy"])
elif a[:3]==["iam","service-accounts","set-iam-policy"]:
    s["policy"]=json.loads(pathlib.Path(a[4]).read_text())
    save("grant" if s["policy"]["bindings"] else "revoke")
elif a[:3]==["iam","service-accounts","describe"]:
    mode=os.environ.get("MOCK_READBACK","normal")
    if not s["accountDisabled"]:
        s["readbacks"]=s.get("readbacks",0)+1
        p.write_text(json.dumps(s))
        if mode=="invalid": emit({"email":a[3],"disabled":"false"});sys.exit(0)
        if mode=="stale-always" or (mode=="stale-once" and s["readbacks"]==1):
            emit({"email":a[3],"disabled":True});sys.exit(0)
    emit({"email":a[3],"disabled":s["accountDisabled"]})
elif a[:3]==["iam","service-accounts","enable"]:
    assert s["events"][-1]=="wait" and s["provider"]["disabled"]
    s["accountDisabled"]=False
    save("enable-account")
elif a[:3]==["iam","service-accounts","disable"]:
    s["accountDisabled"]=True
    save("disable-account")
elif a[:4]==["iam","workload-identity-pools","providers","describe"]: emit(s["provider"])
elif a[:4]==["iam","workload-identity-pools","providers","update-oidc"]:
    s["provider"]["disabled"]="--disabled" in a
    for v in a:
        if v.startswith("--attribute-condition="): s["provider"]["attributeCondition"]=v.split("=",1)[1]
    save("disable-provider" if s["provider"]["disabled"] else "enable-provider")
else: sys.exit("UNEXPECTED_MOCK_COMMAND")
'''
DRIVE_MOCK = '''import json,os,pathlib,sys
trace=pathlib.Path(os.environ["DRIVE_TRACE"])
mode=sys.argv[1]
assert sys.stdin.read().strip()=="synthetic_fixture_token"
with trace.open("a") as out: out.write(mode+"\\n")
if mode=="plan":
    print("MOBILITY_OWNER_DRIVE_PLAN_OK")
elif mode=="coordinated-grant":
    s=json.loads(pathlib.Path(os.environ["MOCK_STATE"]).read_text())
    assert s["accountDisabled"] and s["provider"]["disabled"] and s["events"][-1]=="wait"
    assert "--coordinator-approved" in sys.argv and "--expires-at" in sys.argv
    if os.environ.get("DRIVE_FAILURE")=="grant": sys.exit(1)
    print("MOBILITY_COORDINATED_DRIVE_GRANT_VERIFIED")
elif mode=="coordinated-close":
    assert "--coordinator-approved" in sys.argv
    if os.environ.get("DRIVE_FAILURE")=="close": sys.exit(1)
    print("MOBILITY_COORDINATED_DRIVE_REMOVAL_OBSERVED")
else: sys.exit(2)
'''
class StagedWindow(unittest.TestCase):
    def exercise(self,abort,readback="normal",queued_input=False,live=False,ready=True,coordinated=False,drive_failure=""):
        live=live or coordinated
        with tempfile.TemporaryDirectory() as td:
            root=pathlib.Path(td)
            scripts=root/"scripts"; scripts.mkdir()
            script_name="cloud-live-client-window.sh" if live else "cloud-account-window.sh"
            consent=b"LIVE-CLOUD-AND-DRIVE-STAGED" if coordinated else b"LIVE-CLOUD-STAGED" if live else b"ACCOUNT-ONLY-STAGED"
            opened_marker=b"LIVE_CLOUD_WINDOW_OPEN" if live else b"CLOUD_ACCOUNT_WINDOW_OPEN"
            for name in (script_name,"cloud_account_policy.py","cloud_sts_condition.py"):
                shutil.copyfile(ROOT/"scripts"/name,scripts/name)
            # Other baseline/close helpers have their own tests. Here the exact
            # account policy and provider checks use the real offline modules.
            for name in ("google-writer-wif-verify.sh","cloud-sts-window.sh"):
                (scripts/name).write_text("#!/bin/bash\nexit 0\n")
            identity=root/"identity.json"; identity.write_text(json.dumps(IDENTITY))
            provider={"name":"projects/123456789/locations/global/workloadIdentityPools/mobility-writer/providers/private-oidc","state":"ACTIVE","disabled":True,"attributeMapping":{"google.subject":"assertion.sub"},"attributeCondition":"assertion.sub == '12345678-1234-1234-1234-123456789abc' && assertion.azp == 'mobility-writer-workload' && assertion.iss == 'https://mobility-issuer.kairoseth.com/realms/mobility-workload'","oidc":{"issuerUri":IDENTITY["issuer"],"allowedAudiences":[IDENTITY["audience"]],"jwksJson":json.dumps(IDENTITY["jwks"])}}
            state=root/"state.json"; state.write_text(json.dumps({"events":[],"accountDisabled":True,"provider":provider,"policy":{"etag":"fixture","bindings":[]}}))
            bin_dir=root/"bin"; bin_dir.mkdir()
            for name in ("gcloud","sleep"):
                p=bin_dir/name;p.write_text(MOCK);p.chmod(0o755)
            env=dict(os.environ,HOME=td,PATH=str(bin_dir)+":"+os.environ["PATH"],MOCK_STATE=str(state),MOCK_ABORT_WAIT="1" if abort else "0",MOCK_READBACK=readback,MOBILITY_GOOGLE_PROJECT="kairoseth-mobility-manager")
            trace=root/"drive-trace"
            config=root/"drive.json"; config.write_text("{}")
            (scripts/"owner_drive_window.py").write_text(DRIVE_MOCK)
            env.update(DRIVE_TRACE=str(trace),DRIVE_FAILURE=drive_failure)
            mode="--authorize-coordinated-window" if coordinated else "--authorize-live-cloud-window" if live else "--authorize-staged-account-only"
            args=[str(config),"owner@example.test"] if coordinated else []
            master,slave=pty.openpty()
            proc=subprocess.Popen(["bash",str(scripts/script_name),mode,str(identity),*args],env=env,stdin=slave,stdout=slave,stderr=slave)
            os.close(slave)
            output=b""; confirmed=False; closed=False; readiness_sent=False
            try:
                deadline=time.monotonic()+20
                while time.monotonic()<deadline:
                    if select.select([master],[],[],0.1)[0]:
                        try: chunk=os.read(master,65536)
                        except OSError as e:
                            if e.errno==errno.EIO: break
                            raise
                        if not chunk: break
                        output+=chunk
                        if not confirmed and b"Type "+consent in output:
                            os.write(master,consent+b"\n"+(b"\n" if queued_input else b""));confirmed=True
                        if live and not coordinated and not readiness_sent and b"Type DRIVE-AND-LOCAL-READY" in output:
                            os.write(master,b"DRIVE-AND-LOCAL-READY\n" if ready else b"ABORT\n");readiness_sent=True
                        if not closed and opened_marker in output:
                            if not queued_input: os.write(master,b"\n")
                            closed=True
                    if proc.poll() is not None: break
                rc=proc.wait(timeout=2)
            finally:
                if proc.poll() is None: proc.kill();proc.wait()
                os.close(master)
            result=json.loads(state.read_text())
            self.assertTrue(confirmed,output.decode(errors="replace"))
            self.assertTrue(result["accountDisabled"])
            self.assertTrue(result["provider"]["disabled"])
            self.assertEqual(result["policy"]["bindings"],[])
            events=result["events"]
            if coordinated:
                calls=trace.read_text().splitlines()
                self.assertNotIn(b"Type DRIVE-AND-LOCAL-READY",output)
                self.assertEqual(calls,["plan"] if abort or queued_input else ["plan","plan","coordinated-grant","coordinated-close"])
                if queued_input:
                    self.assertNotEqual(rc,0)
                    self.assertNotIn(opened_marker,output)
                    self.assertIn(b"COORDINATED_OPERATOR_INPUT_ABORT",output)
                    self.assertEqual(events,["grant","wait","disable-provider","disable-account","revoke"])
                    return
                if drive_failure=="grant":
                    self.assertNotEqual(rc,0)
                    self.assertNotIn(opened_marker,output)
                    self.assertEqual(events,["grant","wait","disable-provider","disable-account","revoke"])
                    return
                if drive_failure=="close":
                    self.assertNotEqual(rc,0)
                    self.assertIn(b"COORDINATED_DRIVE_MANUAL_CLOSE_REQUIRED",output)
                    self.assertIn(b"CLOUD_ACCOUNT_WINDOW_CLOSED",output)
                    self.assertNotIn(b"COORDINATED_CLOUD_DRIVE_CLOSE_OBSERVED",output)
                    return
            if abort or (live and not ready):
                self.assertNotEqual(rc,0)
                self.assertEqual(events,["grant","wait","disable-provider","disable-account","revoke"])
                self.assertNotIn(opened_marker,output)
            elif readback in ("stale-always","invalid"):
                self.assertNotEqual(rc,0)
                self.assertEqual(events,["grant","wait","enable-account","disable-provider","disable-account","revoke"])
                self.assertNotIn(opened_marker,output)
                self.assertIn(b"ACCOUNT_ENABLE_NOT_CONFIRMED" if readback=="stale-always" else b"ACCOUNT_ENABLE_READBACK_INVALID",output)
                self.assertEqual(result["readbacks"],3 if readback=="stale-always" else 1)
            else:
                self.assertEqual(rc,0,output.decode(errors="replace"))
                self.assertEqual(events,["grant","wait","enable-account","enable-provider","disable-provider","disable-account","revoke"])
                self.assertTrue(closed)
                self.assertIn(b"ACCOUNT_OPERATOR_WAITING_FOR_CLOSE",output)
                handoff=re.search(rb"LIVE_CLOUD_HANDOFF=123456789 ([0-9]+) ([0-9]+)" if live else rb"COPY_TO_OVH: bash scripts/run-local-writer-pilot.sh --authorize-account-only 123456789 ([0-9]+) ([0-9]+)",output)
                self.assertIsNotNone(handoff)
                opened,deadline=map(int,handoff.groups())
                self.assertGreaterEqual(deadline-opened,210 if live else 120)
                self.assertLessEqual(deadline-opened,360 if live else 180)
                if live:
                    cutoff=re.search(rb"IAM_ISSUANCE_CUTOFF_EPOCH=([0-9]+)",output)
                    self.assertIsNotNone(cutoff)
                    self.assertLessEqual(deadline+300,int(cutoff.group(1)))
                    self.assertNotIn(b"COPY_TO_OVH:",output)
                self.assertIn(b"CLOUD_ACCOUNT_WINDOW_CLOSED_BY_INPUT",output)
                self.assertIn(b"ACCOUNT_OPERATOR_WAIT_ELAPSED_SECONDS=",output)
                self.assertIn(b"CLOUD_ACCOUNT_NORMAL_CLOSE_STARTED",output)
                self.assertIn(b"CLOUD_ACCOUNT_NORMAL_CLOSE_VERIFIED",output)
                self.assertEqual(output.count(b"CLOUD_ACCOUNT_WINDOW_CLOSED\r\n"),1)
                self.assertEqual(result["readbacks"],2 if readback=="stale-once" else 1)
    def test_local_rejects_stale_future_or_excessive_handoff_before_host_preflight(self):
        now=int(time.time())
        for opened,deadline in ((now-300,now-130),(now+10,now+180),(now-1,now+300),(now-60,now+60)):
            result=subprocess.run(["bash",str(ROOT/"scripts/run-local-writer-pilot.sh"),"--authorize-account-only","123456789",str(opened),str(deadline)],capture_output=True,timeout=5)
            self.assertNotEqual(result.returncode,0)
            self.assertIn(b"ACCOUNT_WINDOW_TIMING_REJECTED",result.stderr)
        result=subprocess.run(["bash",str(ROOT/"scripts/run-local-writer-pilot.sh"),"--authorize-account-only","123456789"],capture_output=True,timeout=5)
        self.assertNotEqual(result.returncode,0)
        self.assertNotIn(b"MOBILITY_WRITER_ROLLBACK_ARMED",result.stdout)
    def test_wait_precedes_activation_and_close(self): self.exercise(False)
    def test_queued_input_closes_without_extending_window(self): self.exercise(False,queued_input=True)
    def test_failed_wait_never_activates_and_revokes(self): self.exercise(True)
    def test_stale_readback_recovers_without_second_enable(self): self.exercise(False,"stale-once")
    def test_unconfirmed_enable_closes_without_provider_open(self): self.exercise(False,"stale-always")
    def test_invalid_readback_closes_immediately(self): self.exercise(False,"invalid")
    def test_live_window_has_second_checkpoint_and_bounded_handoff(self): self.exercise(False,live=True)
    def test_live_window_rejected_readiness_never_activates(self): self.exercise(False,live=True,ready=False)
    def test_live_window_failed_wait_closes(self): self.exercise(True,live=True)
    def test_live_window_unconfirmed_account_never_opens_provider(self): self.exercise(False,"stale-always",live=True)
    def test_coordinated_window_needs_no_timed_readiness_input(self): self.exercise(False,coordinated=True)
    def test_coordinated_failed_grant_closes_cloud_and_drive(self): self.exercise(False,coordinated=True,drive_failure="grant")
    def test_coordinated_failed_drive_close_still_closes_cloud(self): self.exercise(False,coordinated=True,drive_failure="close")
    def test_coordinated_failed_cloud_enable_still_closes_drive(self): self.exercise(False,"stale-always",coordinated=True)
    def test_coordinated_failed_wait_never_grants_drive(self): self.exercise(True,coordinated=True)
    def test_coordinated_queued_input_aborts_before_drive_grant(self): self.exercise(False,coordinated=True,queued_input=True)
if __name__=="__main__":unittest.main()
