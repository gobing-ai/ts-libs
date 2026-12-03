"""Minimal stand-in for `python -m kev.serve` (task 0128 E2E).

Serves GET /v1/models, spawns a long-lived grandchild, and reaps it on SIGTERM — the shape the
containment assertion needs. Writes the pid and the grandchild pid to pids.txt so the test can
assert nothing survives dispose.
"""

import http.server
import os
import signal
import subprocess
import sys
import threading

PORT = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8008
HERE = os.path.dirname(os.path.abspath(__file__))
GRANDCHILD = subprocess.Popen(["sleep", "300"])


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 — stdlib naming
        if self.path == "/v1/models":
            body = b'{"data": [{"id": "kev-latest"}]}'
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *_args):
        pass


def write_pids():
    with open(os.path.join(HERE, "pids.txt"), "w", encoding="utf-8") as handle:
        handle.write(f"{os.getpid()} {GRANDCHILD.pid}\n")


def shutdown(_signum, _frame):
    GRANDCHILD.terminate()
    GRANDCHILD.wait(timeout=5)
    sys.exit(0)


signal.signal(signal.SIGTERM, shutdown)
write_pids()
threading.Thread(target=GRANDCHILD.wait, daemon=True).start()
http.server.HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
