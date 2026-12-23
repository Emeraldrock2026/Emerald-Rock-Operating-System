"""Static check of the database acceptance files named on the command line (default: the proposal, register, commission and signing checks).

Every UPDATE and DELETE, including ones built as text and ones expected to be refused, must name the made-up business (tenant_id) and an exact key;
no count may read a whole table; nothing may truncate or drop; each file must stop on an id collision before its first write and end by raising.
Reads the files only; it never connects to a database.  python3 tests/db/check_scoped.py
"""
import re, sys, pathlib
HERE = pathlib.Path(__file__).parent
DEFAULT = ["proposals_acceptance.sql", "registers_acceptance.sql", "commission_pricing_acceptance.sql", "commission_workflow_acceptance.sql", "signing_acceptance.sql", "proposal_placeholder_acceptance.sql"]
TENANT = re.compile(r"tenant_id\s*(=\s*(t2?\b|'\|\|tq)|in\s*\(t(,t2)?\))")
KEY = re.compile(r"\b(id|opportunity_id|project_id|record_id|module_id|version|stage)\s*(=|in\b)")
def problems(name: str) -> list[str]:
    text = (HERE / name).read_text()
    out = []
    code = "\n".join(l for l in text.splitlines() if not l.lstrip().startswith("--"))
    for m in re.finditer(r"\b(update\s+[a-z_.]+\s+set|delete\s+from\s+[a-z_.]+)\b", code, re.I):
        end = code.find(";", m.start())
        stmt = code[m.start(): end if end != -1 else len(code)].split("\n")[0]
        line = code.count("\n", 0, m.start()) + 1
        where = stmt.lower().find(" where ")
        tail = stmt[where:] if where != -1 else ""
        if not tail: out.append(f"{name}:{line} no WHERE: {stmt[:90]}")
        elif not TENANT.search(tail): out.append(f"{name}:{line} no made-up business in WHERE: {stmt[:110]}")
        elif not KEY.search(tail): out.append(f"{name}:{line} no exact key in WHERE: {stmt[:110]}")
    for m in re.finditer(r"from\s+[a-z_.]+\s*\)", code, re.I):
        out.append(f"{name}:{code.count(chr(10), 0, m.start()) + 1} read of a whole table: {m.group(0)}")
    for m in re.finditer(r"\b(truncate|drop\s+(table|schema|function|policy)|alter\s+table|grant\s|revoke\s)", code, re.I):
        out.append(f"{name}:{code.count(chr(10), 0, m.start()) + 1} not allowed in a check: {m.group(0)}")
    writes = [m.start() for m in re.finditer(r"\b(insert\s+into|update\s+[a-z_.]+\s+set|delete\s+from)\b", code, re.I)]
    if writes:
        g = code.find("FIXTURE_COLLISION")
        if g == -1 or g > writes[0]: out.append(f"{name}: no id collision stop before the first write")
    if not re.search(r"raise exception 'RESULT passes=%[^\n]*\n\s*end \$\$;\s*$", code): out.append(f"{name}: does not end by raising, so it would not roll back")
    for m in re.finditer(r"'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'", code):
        if not re.fullmatch(r"[0-9a-f]0000000-0000-0000-0000-00000000[0-9a-f]{4}", m.group(1)): out.append(f"{name}: an id that is not a made-up fixture id: {m.group(1)}")
    return out
if __name__ == "__main__":
    bad = [p for n in (sys.argv[1:] or DEFAULT) for p in problems(n)]
    print("\n".join(bad) if bad else "scoped: every change names a made-up business and an exact key")
    sys.exit(1 if bad else 0)
