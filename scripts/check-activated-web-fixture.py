# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# Exercise actual inherited fd 3, not only Node-created path sockets.
import pathlib,socket,stat,subprocess,tempfile,time
ROOT=pathlib.Path(__file__).resolve().parents[1]
def main():
    with tempfile.TemporaryDirectory(prefix="mobility-activated-") as tmp:
        for mode,route,expected in (("web","/app/users",401),("proxy","/admin",404)):
            path=pathlib.Path(tmp)/(mode+".sock")
            proc=subprocess.Popen(["systemd-socket-activate","-l",str(path),"node","--experimental-strip-types",str(ROOT/"scripts/activated-web-fixture.ts"),mode],cwd=ROOT)
            try:
                for _ in range(50):
                    assert proc.poll() is None
                    if path.exists():break
                    time.sleep(.1)
                assert stat.S_ISSOCK(path.stat().st_mode)
                path.chmod(0o600)
                with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
                    client.settimeout(8);client.connect(str(path))
                    client.sendall(("GET "+route+" HTTP/1.1\r\nHost: mobility.kairoseth.com\r\nConnection: close\r\n\r\n").encode())
                    result=b""
                    while True:
                        b=client.recv(4096)
                        if not b:break
                        result+=b;assert len(result)<=65536
                assert result.startswith(("HTTP/1.1 "+str(expected)+" ").encode()),mode
                print("MOBILITY_INHERITED_"+mode.upper()+"_FD_OK")
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    try:proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
if __name__=="__main__":main()
