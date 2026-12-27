"""PlanSure native reader service: an authenticated, single-purpose HTTP wrapper around plansure_convert.py.

One endpoint reads one .pp or .mpp file per request and returns strict normalised JSON. It keeps nothing: each file lives in a private
temporary directory for the length of one request and is deleted afterwards, whatever happens. Logs carry a request number, format,
size, duration and outcome code only; never a file name, file content, token or caller detail.

Environment:
  PLANSURE_PARSER_TOKEN   required, at least 32 characters; requests must send it as a bearer token
  PLANSURE_NETWORK        "namespace" (default): each read runs in its own empty network namespace, and the service refuses to read
                          if that cannot be created. "platform": the operator confirms the host blocks all outbound traffic instead.
  PORT                    default 8080
"""
import hmac
import json
import os
import pathlib
import resource
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from plansure_convert import ADAPTER_VERSION, MAX_BYTES, SCHEMA, mpxj_version  # noqa: E402

FORMATS = ("pp", "mpp")
WALL_SECONDS, CPU_SECONDS, MAX_CONCURRENT, MAX_OUTPUT = 60, 90, 2, 96 * 1024 * 1024
TOKEN = os.environ.get("PLANSURE_PARSER_TOKEN", "")
NETWORK = os.environ.get("PLANSURE_NETWORK", "namespace")
slots = threading.BoundedSemaphore(MAX_CONCURRENT)
counter = iter(range(1, 1 << 62))
lock = threading.Lock()


def _isolate():
    """Runs in the child before the reader starts: no network, bounded CPU, files and processes."""
    if NETWORK == "namespace":
        os.unshare(os.CLONE_NEWUSER | os.CLONE_NEWNET)  # raises if unavailable, which fails the read
    resource.setrlimit(resource.RLIMIT_CPU, (CPU_SECONDS, CPU_SECONDS))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_OUTPUT, MAX_OUTPUT))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.setsid()


def namespace_available() -> bool:
    if NETWORK != "namespace":
        return False
    try:
        r = subprocess.run([sys.executable, "-c", "import os;os.unshare(os.CLONE_NEWUSER|os.CLONE_NEWNET)"], capture_output=True, timeout=10)
        return r.returncode == 0
    except Exception:
        return False


NAMESPACE_OK = namespace_available()
ISOLATION = "namespace" if NAMESPACE_OK else "platform" if NETWORK == "platform" else "none"


def read_file(data: bytes, fmt: str) -> dict:
    job = pathlib.Path(tempfile.mkdtemp(prefix="plansure-"))
    try:
        os.chmod(job, 0o700)
        src, out = job / f"input.{fmt}", job / "result.json"
        src.write_bytes(data)
        env = {"PATH": os.environ.get("PATH", ""), "JAVA_HOME": os.environ.get("JAVA_HOME", ""), "HOME": str(job), "TMPDIR": str(job), "LANG": "C.UTF-8"}
        if os.environ.get("PLANSURE_SQLITE_LIB_DIR"):
            env["PLANSURE_SQLITE_LIB_DIR"] = os.environ["PLANSURE_SQLITE_LIB_DIR"]
        if os.environ.get("LD_LIBRARY_PATH"):
            env["LD_LIBRARY_PATH"] = os.environ["LD_LIBRARY_PATH"]
        try:
            proc = subprocess.Popen([sys.executable, str(HERE / "plansure_convert.py"), "--format", fmt, "--tmp", str(job), "--out", str(out), str(src)],
                                    cwd=job, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=_isolate)
        except Exception:
            return {"ok": False, "code": "isolation_unavailable"}
        try:
            proc.wait(timeout=WALL_SECONDS)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, 9)
            except ProcessLookupError:
                pass
            proc.wait()
            return {"ok": False, "code": "timeout"}
        if not out.is_file() or out.stat().st_size > MAX_OUTPUT:
            return {"ok": False, "code": "failed"}
        try:
            return json.loads(out.read_text(encoding="utf-8"))
        except ValueError:
            return {"ok": False, "code": "failed"}
    finally:
        shutil.rmtree(job, ignore_errors=True)


STATUS = {"too_large": 413, "timeout": 504, "failed": 500, "isolation_unavailable": 503}


class Handler(BaseHTTPRequestHandler):
    server_version = "PlanSureReader"
    sys_version = ""
    timeout = 120

    def log_message(self, *args):  # default access log would include the client address
        pass

    def _send(self, status: int, body: dict):
        raw = json.dumps(body, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(raw)

    def _authorised(self) -> bool:
        given = self.headers.get("Authorization", "")
        return len(TOKEN) >= 32 and hmac.compare_digest(given.encode(), f"Bearer {TOKEN}".encode())

    def do_GET(self):
        if not self._authorised():
            return self._send(401, {"ok": False, "code": "unauthorised"})
        if self.path != "/v1/health":
            return self._send(404, {"ok": False, "code": "not_found"})
        self._send(200, {"ok": True, "service": "plansure-native-reader", "schema": SCHEMA, "adapter": ADAPTER_VERSION, "mpxj": mpxj_version(), "formats": list(FORMATS),
                         "maxBytes": MAX_BYTES, "networkIsolation": ISOLATION, "storesFiles": False})

    def do_POST(self):
        with lock:
            n = next(counter)
        started, fmt, size, code = time.monotonic(), "-", 0, "refused"
        try:
            if not self._authorised():
                code = "unauthorised"
                return self._send(401, {"ok": False, "code": code})
            if self.path != "/v1/read":
                code = "not_found"
                return self._send(404, {"ok": False, "code": code})
            fmt = self.headers.get("X-PlanSure-Format", "")
            if fmt not in FORMATS:
                fmt, code = "-", "bad_format"
                return self._send(400, {"ok": False, "code": code})
            try:
                size = int(self.headers.get("Content-Length", ""))
            except ValueError:
                code = "length_required"
                return self._send(411, {"ok": False, "code": code})
            if size <= 0 or size > MAX_BYTES:
                code = "too_large" if size > 0 else "empty"
                return self._send(413 if size > 0 else 400, {"ok": False, "code": code})
            if ISOLATION == "none":
                code = "isolation_unavailable"
                return self._send(503, {"ok": False, "code": code})
            if not slots.acquire(blocking=False):
                code = "busy"
                return self._send(429, {"ok": False, "code": code})
            try:
                data = self.rfile.read(size)
                if len(data) != size:
                    code = "truncated"
                    return self._send(400, {"ok": False, "code": code})
                result = read_file(data, fmt)
            finally:
                slots.release()
            code = "ok" if result.get("ok") else str(result.get("code", "failed"))
            self._send(200 if result.get("ok") else STATUS.get(code, 422), result)
        except Exception:
            code = "failed"
            try:
                self._send(500, {"ok": False, "code": code})
            except Exception:
                pass
        finally:
            print(json.dumps({"request": n, "format": fmt, "bytes": size, "ms": int((time.monotonic() - started) * 1000), "outcome": code}), flush=True)


def main():
    if len(TOKEN) < 32:
        sys.exit("PLANSURE_PARSER_TOKEN must be set to at least 32 characters. The service will not start without it.")
    if NETWORK not in ("namespace", "platform"):
        sys.exit("PLANSURE_NETWORK must be 'namespace' or 'platform'.")
    server = ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Handler)
    server.daemon_threads = True
    print(json.dumps({"service": "plansure-native-reader", "adapter": ADAPTER_VERSION, "networkIsolation": ISOLATION}), flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
