"""Serve only the release page on loopback. Horizon requests come from the browser."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

PAGE = Path(__file__).with_name('index.html').read_bytes()

class Demo(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.headers.get("Host") not in {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}:
            self.send_error(403)
            return
        if urlsplit(self.path).path not in ('/', '/index.html'):
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(PAGE)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        self.wfile.write(PAGE)

if __name__ == '__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('--port', type=int, default=8765)
    with ThreadingHTTPServer(('127.0.0.1',args.parse_args().port),Demo) as server:
        print(f'Exit Lens: http://127.0.0.1:{server.server_port}/  (Ctrl+C to stop)',flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
