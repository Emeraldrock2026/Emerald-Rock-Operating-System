"""A private, throwaway PostgreSQL for database checks. Nothing here can reach the app's real database.

It starts PostgreSQL 17 from nix under /tmp/pgt on a unix socket only (no network port), replays drizzle/migrations in order onto
a small stand-in for the hosted auth/storage schemas, and keeps the result as the template database `erc_tpl`. Each check file
then works in its own copy. The hosted connection variables (PGHOST and friends) are removed from every command it runs.
"""
import os, pathlib, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parents[3]
HOME = pathlib.Path("/tmp/pgt")
PORT = "55432"
BASE_LAST = 115
ENV = {k: v for k, v in os.environ.items() if not k.startswith("PG")}

def _bin() -> str:
    cached = HOME / "bin_path"
    if cached.exists() and pathlib.Path(cached.read_text().strip(), "psql").exists(): return cached.read_text().strip()
    out = subprocess.run(["nix", "shell", "nixpkgs#postgresql_17", "-c", "bash", "-c", "dirname $(which initdb)"], capture_output=True, text=True, env=ENV, check=True).stdout.strip()
    HOME.mkdir(exist_ok=True); cached.write_text(out); return out

def psql(db: str, sql: str | None = None, file: str | None = None, one: bool = False) -> subprocess.CompletedProcess:
    cmd = [f"{_bin()}/psql", "-h", str(HOME / "run"), "-p", PORT, "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-q", "-At"]
    if one: cmd.append("-1")
    cmd += ["-f", file] if file else ["-c", sql or ""]
    return subprocess.run(cmd, capture_output=True, text=True, env=ENV)

def must(db: str, sql: str | None = None, file: str | None = None, one: bool = False) -> str:
    r = psql(db, sql, file, one)
    if r.returncode: sys.exit(f"database set-up failed: {(r.stderr or r.stdout).strip()[-600:]}")
    return r.stdout.strip()

def running() -> bool:
    return (HOME / "run" / f".s.PGSQL.{PORT}").exists() and psql("postgres", "select 1").returncode == 0

def ensure_template() -> None:
    """Starts the server and builds erc_tpl from drizzle/migrations when it is missing."""
    if not running():
        b = _bin(); (HOME / "run").mkdir(parents=True, exist_ok=True)
        as_nobody = ["setpriv", "--reuid=65534", "--regid=65534", "--clear-groups"]
        if not (HOME / "data" / "PG_VERSION").exists():
            (HOME / "data").mkdir(exist_ok=True)
            subprocess.run(["chown", "-R", "nobody", str(HOME / "data"), str(HOME / "run")], check=True); os.chmod(HOME, 0o755)
            subprocess.run(as_nobody + [f"{b}/initdb", "-D", str(HOME / "data"), "-U", "postgres", "-A", "trust"], capture_output=True, env=ENV, check=True)
        subprocess.run(["chown", "nobody", str(HOME)], check=True)
        subprocess.run(as_nobody + [f"{b}/pg_ctl", "-D", str(HOME / "data"), "-o", f"-k {HOME}/run -p {PORT} -c listen_addresses='' -c fsync=off", "-l", str(HOME / "log"), "-w", "start"], capture_output=True, env=ENV, check=True)
    if must("postgres", "select count(*) from pg_database where datname='erc_tpl'") == "1": return
    must("postgres", "drop database if exists erc_build"); must("postgres", "create database erc_build")
    must("erc_build", file=str(ROOT / "tests/db/local/supabase_shim.sql"))
    # The template is the schema as it was before the leave and River changes (0116 onwards), so each check file applies those itself
    # and can still compare old with new and exercise the rollback files.
    for f in sorted((ROOT / "drizzle/migrations").glob("*.sql")):
        if int(f.name[:4]) <= BASE_LAST: must("erc_build", file=str(f))
    must("postgres", "alter database erc_build rename to erc_tpl")

def fresh(name: str, *files: str) -> str:
    """A new copy of the app's schema as it is today, then each proposed file applied in one transaction."""
    ensure_template()
    must("postgres", f"drop database if exists {name} with (force)"); must("postgres", f"create database {name} template erc_tpl")
    for f in files: must(name, file=str(ROOT / f), one=True)
    return name

class Checks:
    """Runs statements as a signed-in person (or privileged when user is '') and records what was expected."""
    def __init__(self, db: str): self.db, self.passed, self.failed = db, 0, []
    def run(self, user: str, sql: str) -> str:
        pre = "" if not user else ("set role anon;" if user == "anon" else f"set role authenticated; select set_config('request.jwt.claim.sub','{user}',false) \\gset ignore_\n")
        r = subprocess.run([f"{_bin()}/psql", "-h", str(HOME / "run"), "-p", PORT, "-U", "postgres", "-d", self.db, "-v", "ON_ERROR_STOP=1", "-q", "-At"], input=pre + sql, capture_output=True, text=True, env=ENV)
        return f"err:{r.stderr.strip()}" if r.returncode else r.stdout.strip()
    def check(self, label: str, user: str, sql: str, want: str) -> None:
        got = self.run(user, sql)
        ok = (want.startswith("err:") and got.startswith("err:") and want[4:] in got) or (not want.startswith("err:") and not got.startswith("err:") and (want == "ok" or got == want))
        if ok: self.passed += 1
        else: self.failed.append(f"{label}: wanted {want!r}, got {got[:300]!r}")
    def done(self, name: str) -> None:
        for f in self.failed: print("FAIL", f)
        print(f"{name}: {self.passed} passed, {len(self.failed)} failed (private local database; nothing reached the app's database)")
        sys.exit(1 if self.failed else 0)
