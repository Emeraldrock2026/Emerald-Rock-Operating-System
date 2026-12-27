"""Runs the PlanSure reader service locally against genuine files and hostile input. Nothing leaves this machine.

    PLANSURE_PYTHON=/path/to/venv/bin/python JAVA_HOME=/path/to/jdk python3 tests/run.py

The Microsoft Project fixtures are committed (see fixtures/PROVENANCE.md). The Asta fixture has no stated licence, so it is not
committed: pass its path as PLANSURE_PP_FIXTURE (its SHA-256 is checked) or the Asta checks are reported as NOT RUN, never as passed.
"""
import hashlib
import json
import os
import pathlib
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent.parent
FX = HERE / "fixtures"
PY = os.environ.get("PLANSURE_PYTHON", sys.executable)
# PLANSURE_HOSTED=1 runs the same expectations against the deployed reader named by PLANSURE_READER_URL and PLANSURE_READER_TOKEN
# (https only, certificate checked, token never printed). Checks that need the host's own disk, log or process are then NOT RUN.
HOSTED = os.environ.get("PLANSURE_HOSTED") == "1"
BASE = os.environ.get("PLANSURE_READER_URL", "").rstrip("/") if HOSTED else None
if HOSTED and not BASE.startswith("https://"):
    sys.exit("hosted run needs an https PLANSURE_READER_URL")
TOKEN = os.environ["PLANSURE_READER_TOKEN"] if HOSTED else "local-test-token-" + "x" * 32
PP = os.environ.get("PLANSURE_PP_FIXTURE")
PP_SHA = "02d889fda54cbd9ef8e5a9686e1098d39cc31d0e1e4875e694c4e755a4ff0dde"
passed = failed = 0
not_run = []


def check(name, ok, detail=""):
    global passed, failed
    if ok:
        passed += 1
        print("PASS", name)
    else:
        failed += 1
        print("FAIL", name, detail)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def start(extra=None):
    if HOSTED:
        return None, None, None, []
    port = free_port()
    tmp = tempfile.mkdtemp(prefix="plansure-test-")
    env = {"PATH": os.environ["PATH"], "JAVA_HOME": os.environ.get("JAVA_HOME", ""), "PLANSURE_PARSER_TOKEN": TOKEN, "PORT": str(port), "TMPDIR": tmp, **({"LD_LIBRARY_PATH": os.environ["LD_LIBRARY_PATH"]} if os.environ.get("LD_LIBRARY_PATH") else {}), **(extra or {})}
    proc = subprocess.Popen([PY, str(HERE / "plansure_service.py")], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    lines = []
    threading.Thread(target=lambda: [lines.append(l) for l in proc.stdout], daemon=True).start()
    for _ in range(100):
        try:
            socket.create_connection(("127.0.0.1", port), 0.2).close()
            break
        except OSError:
            time.sleep(0.1)
    return proc, port, tmp, lines


def call(port, method, path, body=None, headers=None, token=TOKEN):
    h = dict(headers or {})
    if token is not None:
        h["Authorization"] = f"Bearer {token}"
    if HOSTED:
        return hosted_call(method, path, body, h)
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=body, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def hosted_call(method, path, body, h):
    """Certificate-checked https. A refusal can arrive while the body is still being sent, so a broken send still reads the answer."""
    import http.client
    import ssl
    import urllib.parse
    c = http.client.HTTPSConnection(urllib.parse.urlsplit(BASE).hostname, 443, timeout=120, context=ssl.create_default_context())
    try:
        try:
            c.request(method, path, body=body, headers=h)
        except (BrokenPipeError, ConnectionResetError, ssl.SSLError):
            pass
        try:
            r = c.getresponse()
            raw = r.read()
        except Exception as e:
            return -1, {"code": "connection_closed_without_answer", "error": type(e).__name__}
        try:
            return r.status, json.loads(raw or b"{}")
        except ValueError:
            return r.status, {"code": "not_json"}
    finally:
        c.close()


def read(port, data, fmt, **kw):
    return call(port, "POST", "/v1/read", data, {"X-PlanSure-Format": fmt, "Content-Type": "application/octet-stream"}, **kw)


def acts(r):
    return {a["uid"]: a for a in r["result"]["programme"]["activities"]}


proc, port, tmp, lines = start()
try:
    st, h = call(port, "GET", "/v1/health")
    check("health reports the pinned reader, both formats, the size limit and that nothing is stored", st == 200 and h["mpxj"] == "16.10.0" and h["formats"] == ["pp", "mpp"] and h["maxBytes"] == 20 * 1024 * 1024 and h["storesFiles"] is False and h["schema"] == "plansure-native-1", h)
    if HOSTED:
        check("the host reports its reads are cut off from the network by the platform (its own statement, not observable from outside)", h.get("networkIsolation") == "platform", h)
    else:
        check("each read runs in its own empty network namespace", h.get("networkIsolation") == "namespace", h)
    check("health without the token is refused", call(port, "GET", "/v1/health", token=None)[0] == 401)
    check("a wrong token is refused", call(port, "GET", "/v1/health", token="x" * 48)[0] == 401)
    rel14 = (FX / "mpp14relations.mpp").read_bytes()
    check("a read without the token is refused before the file is touched", read(port, rel14, "mpp", token=None)[0] == 401)

    # Microsoft Project: one file per stored layout (Project 2000-2003, 2007, 2010+). Expected values are those MPXJ's own
    # relationship tests assert for these files: five tasks linked FS, SS + 1 day, FF, SF.
    for name, version in (("mpp9relations", "9"), ("mpp12relations", "12"), ("mpp14relations", "14")):
        data = (FX / f"{name}.mpp").read_bytes()
        st, r = read(port, data, "mpp")
        ok = st == 200 and r["ok"]
        check(f"{name}: genuine Microsoft Project bytes are read", ok, r)
        if not ok:
            continue
        res, p = r["result"], r["result"]["programme"]
        check(f"{name}: fingerprint, size, format and application version come from the file", res["source"] == {"format": "mpp", "sha256": hashlib.sha256(data).hexdigest(), "sizeBytes": len(data), "application": "Microsoft", "applicationVersion": version}, res["source"])
        check(f"{name}: one project summary and five tasks", res["inventory"]["read"]["byKind"] == {"summary": 1, "task": 5} and len(p["activities"]) == 6)
        check(f"{name}: the four link types and the one-day lag in working hours", p["relationships"] == [{"from": "1", "to": "2", "type": "FS", "lagHours": 0.0}, {"from": "2", "to": "3", "type": "SS", "lagHours": 8.0}, {"from": "3", "to": "4", "type": "FF", "lagHours": 0.0}, {"from": "4", "to": "5", "type": "SF", "lagHours": 0.0}], p["relationships"])
        a = acts(r)
        check(f"{name}: dates, one-day durations and stored float are carried unchanged", a["2"]["start"] == "2006-09-22T08:00" and a["2"]["finish"] == "2006-09-22T17:00" and all(a[k]["durationHours"] == 8.0 for k in "12345") and a["5"]["totalFloatHours"] == 8.0 and a["1"]["totalFloatHours"] == 0.0 and a["5"]["critical"] is False and a["1"]["critical"] is True)
        check(f"{name}: no status date in the file stays empty, never today's date", p["dataDate"] is None)
        check(f"{name}: calendars listed and every activity names one of them", len(p["calendarIds"]) >= 1 and all(x["calendarId"] in p["calendarIds"] for x in p["activities"]))

    st, r = read(port, (FX / "mpp14duration.mpp").read_bytes(), "mpp")
    a = acts(r)
    check("working units become hours from the file's settings: minute, hour, day, week, month", [a[k]["durationHours"] for k in "12345"] == [1 / 60, 1.0, 8.0, 40.0, 160.0], [a[k]["durationHours"] for k in "12345"])
    check("elapsed durations are left unknown, never converted or zeroed", all(a[k]["durationHours"] is None and a[k]["totalFloatHours"] is None and "critical" not in a[k] for k in ("6", "7", "8", "9", "10")))
    check("elapsed values are counted and explained", r["result"]["inventory"]["unsupported"] == {"durations": 5, "remainingDurations": 5, "floats": 5} and any("elapsed" in w for w in r["result"]["programme"]["warnings"]), r["result"]["inventory"])

    st, r = read(port, (FX / "mpp14task.mpp").read_bytes(), "mpp")
    a = acts(r)
    check("milestone flag, Must Start On as a hard constraint and 45% progress as in progress", a["1"]["kind"] == "milestone" and a["1"]["constraint"] == "MUST_START_ON" and a["1"]["hardConstraint"] is True and a["1"]["status"] == "inProgress" and a["1"]["actualStart"] is not None and a["1"]["actualFinish"] is None, a["1"])

    st, r = read(port, (FX / "mpp14nulltasks.mpp").read_bytes(), "mpp")
    check("blank rows are left out and counted; summaries stay summaries", r["result"]["inventory"]["read"]["byKind"] == {"summary": 3, "task": 3} and r["result"]["inventory"]["unsupported"] == {"blankRows": 3}, r["result"]["inventory"])
    a = acts(r)
    check("a 7.5-hour-day file gives ten days as 75 hours", a["3"]["durationHours"] == 75.0 and a["3"]["wbs"] == "1.1")

    st, r = read(port, (FX / "mpp14subproject.mpp").read_bytes(), "mpp")
    check("inserted projects are flagged as not read, not silently merged or dropped", r["result"]["inventory"]["unsupported"] == {"insertedProjects": 2} and any("inserted or linked projects" in w for w in r["result"]["programme"]["warnings"]))

    # Refusals
    st, r = read(port, (FX / "readpassword9.mpp").read_bytes(), "mpp")
    check("a password-protected Microsoft Project file is refused", st == 422 and r == {"ok": False, "code": "encrypted"}, (st, r))
    st, r = read(port, rel14, "pp")
    check("a Microsoft Project file sent as Asta is refused as a mismatch", st == 422 and r["code"] == "mismatch", (st, r))
    st, r = read(port, rel14[:40000], "mpp")
    check("a truncated Microsoft Project file is refused", st == 422 and r["code"] == "damaged", (st, r))
    xxe = b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Project xmlns="http://schemas.microsoft.com/project"><Name>&e;</Name></Project>'
    for fmt in ("mpp", "pp"):
        st, r = read(port, xxe, fmt)
        check(f"XML with an external entity sent as .{fmt} never reaches an XML reader", st == 422 and r["code"] in ("unrecognised", "unrecognised_pp") and "root:" not in json.dumps(r), (st, r))
    st, r = read(port, b"PK\x03\x04" + b"\0" * 2000, "mpp")
    check("a zip archive sent as .mpp is refused unopened", st == 422 and r["code"] == "unrecognised", (st, r))
    st, r = read(port, bytes.fromhex("d0cf11e0a1b11ae1") + os.urandom(5000), "mpp")
    check("random bytes behind a Microsoft Project signature are refused", st == 422 and r["code"] == "damaged", (st, r))
    st, r = read(port, b"SQLite format 3\x00" + os.urandom(5000), "pp")
    check("random bytes behind an Asta signature are refused", st == 422 and r["code"] in ("damaged", "not_asta"), (st, r))
    import sqlite3
    db = pathlib.Path(tmp or tempfile.mkdtemp()) / "other.db"
    c = sqlite3.connect(db); c.execute("create table notes(x)"); c.commit(); c.close()
    st, r = read(port, db.read_bytes(), "pp")
    check("a database that is not an Asta programme is refused", st == 422 and r["code"] == "not_asta", (st, r))
    db.unlink()
    check("an unknown format is refused", read(port, rel14, "xml")[0] == 400)
    st, r = call(port, "POST", "/v1/read", b"", {"X-PlanSure-Format": "mpp"})
    check("an empty body is refused", st == 400 and r["code"] == "empty", (st, r))
    if HOSTED:
        st = hosted_call("POST", "/v1/read", bytes(20 * 1024 * 1024 + 1), {"Authorization": f"Bearer {TOKEN}", "X-PlanSure-Format": "mpp"})[0]
    else:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/read", data=b"x", method="POST", headers={"Authorization": f"Bearer {TOKEN}", "X-PlanSure-Format": "mpp", "Content-Length": str(20 * 1024 * 1024 + 1)})
        try:
            urllib.request.urlopen(req, timeout=10); st = 200
        except urllib.error.HTTPError as e:
            st = e.code
        except Exception:
            st = -1
    check("a file over 20 MB is refused from its declared size, before it is received", st == 413, st)
    check("other paths do not exist", call(port, "POST", "/v1/other", b"x", {"X-PlanSure-Format": "mpp"})[0] == 404 and call(port, "GET", "/")[0] == 404)

    # Asta
    if PP and pathlib.Path(PP).is_file() and hashlib.sha256(pathlib.Path(PP).read_bytes()).hexdigest() == PP_SHA:
        data = pathlib.Path(PP).read_bytes()
        st, r = read(port, data, "pp")
        ok = st == 200 and r["ok"]
        check("Asta: genuine Powerproject bytes are read", ok, r)
        if ok:
            res, p, a = r["result"], r["result"]["programme"], acts(r)
            check("Asta: fingerprint and application come from the file", res["source"]["sha256"] == PP_SHA and res["source"]["format"] == "pp" and res["source"]["application"] == "Asta")
            check("Asta: main chart read as two summaries and six tasks, matching the file's own rows for that chart", res["inventory"]["read"]["byKind"] == {"summary": 2, "task": 6})
            check("Asta: the file's own totals are counted independently", res["inventory"]["file"] == {"tasks": 26, "milestones": 2, "summaries": 10, "hammocks": 0, "links": 18, "calendars": 16})
            check("Asta: activities outside the main chart are reported, not hidden", any(w.startswith("Not everything in this file was read. The file holds 28 tasks and milestones and 18 links") and "6 tasks and milestones and 3 links were read" in w for w in p["warnings"]), p["warnings"])
            check("Asta: three finish-to-start links with no lag, as stored", p["relationships"] == [{"from": "16104", "to": "16838", "type": "FS", "lagHours": 0.0}, {"from": "16838", "to": "16123", "type": "FS", "lagHours": 0.0}, {"from": "16123", "to": "16842", "type": "FS", "lagHours": 0.0}])
            check("Asta: stored durations in working hours (104 h, 24 h, 72 h, 4 h, 16 h)", [a[k]["durationHours"] for k in ("16104", "16838", "16123", "16842", "16363")] == [104.0, 24.0, 72.0, 4.0, 16.0])
            check("Asta: activity IDs, dates and calendars as stored", a["16104"]["code"] == "1200" and a["16104"]["start"] == "2025-12-08T08:00" and a["16104"]["finish"] == "2025-12-20T17:00" and a["16104"]["calendarId"] in p["calendarIds"] and len(p["calendarIds"]) == 16)
            check("Asta: 100% complete is complete with its actual dates; untouched work is not started", a["16361"]["status"] == "complete" and a["16361"]["actualFinish"] == "2026-06-25T17:00" and a["16363"]["status"] == "notStarted" and a["16363"]["actualStart"] is None)
            check("Asta: Must Start On is hard; as soon as possible is not", a["16842"]["hardConstraint"] is True and a["16104"]["hardConstraint"] is False)
            check("Asta: float is not in the reader's output, so it is unknown and no critical flag is invented", all(x["totalFloatHours"] is None and "critical" not in x for x in p["activities"]) and any("no total float" in w for w in p["warnings"]))
            check("Asta: progress date read from the file", p["dataDate"] == "2026-06-17T00:00")
        st, r = read(port, data[:100000], "pp")
        check("Asta: a truncated file is refused", st == 422 and r["code"] in ("damaged", "not_asta"), (st, r))
        st, r = read(port, data, "mpp")
        check("Asta: sent as Microsoft Project is refused as a mismatch", st == 422 and r["code"] == "mismatch", (st, r))
    else:
        not_run.append("Asta Powerproject checks (14): set PLANSURE_PP_FIXTURE to the sample named in fixtures/PROVENANCE.md")

    # Concurrency: more simultaneous reads than slots are turned away, never queued without bound.
    results = []
    ts = [threading.Thread(target=lambda: results.append(read(port, rel14, "mpp")[0])) for _ in range(6)]
    [t.start() for t in ts]; [t.join() for t in ts]
    check("more simultaneous reads than the reader's slots are told to try again, never queued", results.count(200) >= 1 and results.count(429) >= 1 and set(results) <= {200, 429}, results)

    time.sleep(0.3)
    if HOSTED:
        not_run.append("no temporary files left on the host; host log holds outcome codes only (need the host's own disk and log)")
        raise SystemExit
    check("no temporary files remain after reads, refusals and failures", os.listdir(tmp) == [], os.listdir(tmp))
    log = "".join(lines)
    check("the log holds outcome codes only: no file content, names or token", TOKEN not in log and "Task 1" not in log and "mpp14relations" not in log and "Weld plates" not in log and '"outcome": "ok"' in log and '"outcome": "encrypted"' in log, log[-400:])
except SystemExit:
    pass
finally:
    if proc:
        proc.terminate()
if HOSTED:
    not_run.append("network isolation probe, forced time limit, refusal to start with a short token (local process checks)")
    print(f"\nplansure reader (hosted): {passed} passed, {failed} failed; NOT RUN: " + "; ".join(not_run))
    sys.exit(1 if failed else 0)

# The isolation step itself: a child started the way reads are started cannot open a network connection.
probe = "import socket,sys\ntry:\n socket.create_connection(('1.1.1.1',53),2);print('reachable')\nexcept OSError:\n print('blocked')"
iso = "import os,sys,subprocess;sys.path.insert(0,sys.argv[1]);os.environ['PLANSURE_PARSER_TOKEN']='x'*40;import plansure_service as s;print(subprocess.run([sys.executable,'-c',sys.argv[2]],capture_output=True,text=True,preexec_fn=s._isolate).stdout.strip())"
check("the reading process has no network", subprocess.run([PY, "-c", iso, str(HERE), probe], capture_output=True, text=True).stdout.strip() == "blocked")

# Time limit: the same code path with a limit no JVM start can meet.
code = "import os,sys,json;sys.path.insert(0,sys.argv[1]);os.environ['PLANSURE_PARSER_TOKEN']='x'*40;import plansure_service as s;s.WALL_SECONDS=0.05;print(json.dumps(s.read_file(open(sys.argv[2],'rb').read(),'mpp')));print(json.dumps(os.listdir(os.environ['TMPDIR'])))"
t2 = tempfile.mkdtemp()
out = subprocess.run([PY, "-c", code, str(HERE), str(FX / "mpp14relations.mpp")], capture_output=True, text=True, env={**os.environ, "TMPDIR": t2}).stdout.strip().splitlines()
check("a read that overruns its time limit is killed, reported as a timeout and leaves nothing behind", out[:2] == ['{"ok": false, "code": "timeout"}', "[]"], out)

# The hardened container's /tmp is no-execute. Asta reading must still work there once the driver's library sits at a fixed path,
# exactly as the image arranges it; without that path it must fail closed rather than half-read.
if PP and pathlib.Path(PP).is_file() and os.geteuid() == 0 and subprocess.run(["unshare", "-m", "true"], capture_output=True).returncode == 0:
    import glob
    import platform
    import zipfile
    jar = glob.glob(str(pathlib.Path(os.path.abspath(PY)).parent.parent / "lib" / "python3*" / "site-packages" / "mpxj" / "lib" / "sqlite-jdbc-*.jar"))
    libdir = tempfile.mkdtemp()
    (pathlib.Path(libdir) / "libsqlitejdbc.so").write_bytes(zipfile.ZipFile(jar[0]).read(f"org/sqlite/native/Linux/{platform.machine()}/libsqlitejdbc.so"))
    nx = tempfile.mkdtemp()
    sh = 'mount -t tmpfs -o noexec,nosuid,nodev,size=64m tmpfs "$1" && cp "$2" "$1/in.pp" && "$3" "$4" --format pp --tmp "$1" --out "$1/out.json" "$1/in.pp" >/dev/null 2>&1; head -c 60 "$1/out.json"'
    def noexec(extra):
        env = {"PATH": os.environ["PATH"], "JAVA_HOME": os.environ.get("JAVA_HOME", ""), **({"LD_LIBRARY_PATH": os.environ["LD_LIBRARY_PATH"]} if os.environ.get("LD_LIBRARY_PATH") else {}), **extra}
        return subprocess.run(["unshare", "-m", "sh", "-c", sh, "sh", nx, PP, PY, str(HERE / "plansure_convert.py")], capture_output=True, text=True, env=env).stdout
    check("Asta: read from a no-execute temporary folder when the driver's library is at its fixed path", noexec({"PLANSURE_SQLITE_LIB_DIR": libdir}).startswith('{"ok": true'))
    check("Asta: without that path a no-execute temporary folder is a refusal, never a partial read", noexec({}).startswith('{"ok": false'))
else:
    not_run.append("Asta read from a no-execute temporary folder (needs the Asta sample, root and unshare)")

r = subprocess.run([PY, str(HERE / "plansure_service.py")], env={"PATH": os.environ["PATH"], "PLANSURE_PARSER_TOKEN": "short"}, capture_output=True, text=True)
check("the service will not start without a long token", r.returncode != 0 and "PLANSURE_PARSER_TOKEN" in r.stderr)

print(f"\nplansure reader: {passed} passed, {failed} failed" + ("" if not not_run else "; NOT RUN: " + "; ".join(not_run)))
sys.exit(1 if failed else 0)
