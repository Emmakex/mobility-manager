# Copyright (c) 2026 Eduardo Yauri. All rights reserved.
# Disposable local transport test; no credentials, Caddy, system units or live services.
import http.server, pathlib, socket, stat, subprocess, tempfile, threading, time

def require(value):
    if not value: raise ValueError('CHECK_FAILED')

class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        if self.path!='/fixture' or self.headers.get('Host')!='mobility.kairoseth.com':
            self.send_error(404);return
        self.send_response(200);self.send_header('Content-Length','2');self.end_headers();self.wfile.write(b'OK')

def main():
    # Fail if the candidate port is already in use; never contact an existing service.
    server=http.server.HTTPServer(('127.0.0.1',18086),Handler)
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    try:
        with tempfile.TemporaryDirectory(prefix='mobility-bridge-') as tmp:
            path=pathlib.Path(tmp)/'bridge.sock'
            require(pathlib.Path(tmp).stat().st_mode&0o777==0o700)
            with subprocess.Popen(['systemd-socket-activate','-l',str(path),'/usr/lib/systemd/systemd-socket-proxyd','--connections-max=32','127.0.0.1:18086'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as bridge:
                try:
                    for _ in range(50):
                        require(bridge.poll() is None)
                        if path.exists():break
                        time.sleep(.1)
                    require(stat.S_ISSOCK(path.stat().st_mode))
                    path.chmod(0o600)
                    require(path.stat().st_mode&0o777==0o600)
                    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
                        client.settimeout(5);client.connect(str(path));client.sendall(b'GET /fixture HTTP/1.1\r\nHost: mobility.kairoseth.com\r\nConnection: close\r\n\r\n')
                        result=b''
                        while True:
                            data=client.recv(4096)
                            if not data:break
                            result+=data;require(len(result)<=16384)
                    require(result.startswith(b'HTTP/1.0 200 ') and result.endswith(b'\r\n\r\nOK'))
                    print('MOBILITY_DISPOSABLE_UNIX_BRIDGE_OK')
                finally:
                    if bridge.poll() is None:
                        bridge.terminate()
                        try:bridge.wait(timeout=5)
                        except subprocess.TimeoutExpired:bridge.kill();bridge.wait(timeout=5)
    finally:server.shutdown();server.server_close();thread.join(timeout=5)
if __name__=='__main__':main()
