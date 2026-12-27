"""PlanSure native reader: Asta Powerproject .pp and Microsoft Project .mpp -> strict normalised JSON.

Runs as a short-lived child process of plansure_service.py (one file per process), or from the command line for validation:
    python plansure_convert.py --format pp|mpp <file>
The format is established from the file's own bytes, then read with the format-specific MPXJ reader (never the universal reader, so a
mislabelled file cannot be routed to an XML or archive reader). Nothing is fetched, nothing is written beside the given file, and the
file's name and contents are never logged. Values MPXJ cannot supply are emitted as null (the engine reports "Not assessed"), never zero.
"""
import argparse
import hashlib
import json
import os
import pathlib
import sqlite3
import sys

ADAPTER_VERSION = "plansure-mpxj-adapter-1.0.1"
SCHEMA = "plansure-native-1"
MAX_BYTES = 20 * 1024 * 1024
MAX_ACTIVITIES, MAX_RELATIONSHIPS, MAX_TEXT = 100_000, 500_000, 1000
OLE2 = bytes.fromhex("d0cf11e0a1b11ae1")
SQLITE = b"SQLite format 3\x00"
# Working-time units that MPXJ converts with the file's own hours-per-day/week and days-per-month settings.
WORKING_UNITS = {"MINUTES", "HOURS", "DAYS", "WEEKS", "MONTHS", "YEARS"}
REL = {"FINISH_START": "FS", "START_START": "SS", "FINISH_FINISH": "FF", "START_FINISH": "SF"}
# Same hard/soft split as the engine's P6 reader: only mandatory dates count as hard; anything unmapped stays unknown.
HARD = {"MUST_START_ON", "MUST_FINISH_ON", "MANDATORY_START", "MANDATORY_FINISH"}
SOFT = {"AS_SOON_AS_POSSIBLE", "AS_LATE_AS_POSSIBLE", "START_NO_EARLIER_THAN", "START_NO_LATER_THAN", "FINISH_NO_EARLIER_THAN", "FINISH_NO_LATER_THAN", "START_ON", "FINISH_ON"}


class Refused(Exception):
    """A refusal with a stable code; the message never contains file content."""
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def identify(head: bytes) -> str:
    if head.startswith(OLE2):
        return "mpp"
    if head.startswith(SQLITE):
        return "pp"
    return "unknown"


def asta_inventory(path: pathlib.Path):
    """Independent row counts straight from an Asta SQLite file, so the read can be reconciled against what the file holds."""
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)
    except sqlite3.Error:
        raise Refused("damaged")
    try:
        con.execute("PRAGMA trusted_schema=OFF")
        con.execute("PRAGMA query_only=ON")
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {"PROJECT_SUMMARY", "BAR", "TASK"} <= tables:
            raise Refused("not_asta")
        def count(name):
            return int(con.execute(f'SELECT count(*) FROM "{name}"').fetchone()[0]) if name in tables else 0
        return {"tasks": count("TASK"), "milestones": count("MILESTONE"), "summaries": count("EXPANDED_TASK"), "hammocks": count("HAMMOCK_TASK"), "links": count("LINK"), "calendars": count("CALENDAR")}
    except sqlite3.Error:
        raise Refused("damaged")
    finally:
        con.close()


def convert(path: pathlib.Path, declared: str, tmp: pathlib.Path) -> dict:
    size = path.stat().st_size
    if size == 0:
        raise Refused("empty")
    if size > MAX_BYTES:
        raise Refused("too_large")
    digest = hashlib.sha256()
    with path.open("rb") as f:
        head = f.read(16)
        digest.update(head)
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    actual = identify(head)
    if actual == "unknown":
        # Older text-layout Powerproject files and encrypted files land here: neither has been validated, so neither is read.
        raise Refused("unrecognised_pp" if declared == "pp" else "unrecognised")
    if actual != declared:
        raise Refused("mismatch")
    file_counts = asta_inventory(path) if actual == "pp" else None

    import jpype
    import mpxj  # noqa: F401  (adds the pinned jars to the class path)
    if not jpype.isJVMStarted():
        # Asta files are SQLite databases. The SQLite driver normally unpacks its native library into the temporary folder and loads it
        # from there, which a no-execute temporary folder (the hardened container's /tmp) refuses. The image therefore ships the
        # library at a fixed read-only path named by PLANSURE_SQLITE_LIB_DIR, so nothing is ever executed from the temporary folder.
        lib = os.environ.get("PLANSURE_SQLITE_LIB_DIR")
        native = [f"-Dorg.sqlite.lib.path={lib}", "-Dorg.sqlite.lib.name=libsqlitejdbc.so"] if lib and (pathlib.Path(lib) / "libsqlitejdbc.so").is_file() else []
        jpype.startJVM("-Xmx512m", "-Xss2m", "-XX:+ExitOnOutOfMemoryError", "-Djava.awt.headless=true", f"-Djava.io.tmpdir={tmp}", f"-Dorg.sqlite.tmpdir={tmp}", *native,
                       "-Djavax.xml.accessExternalDTD=", "-Djavax.xml.accessExternalSchema=", "-Djdk.xml.entityExpansionLimit=1", "-Djava.net.useSystemProxies=false")
    from org.mpxj import TimeUnit
    from java.io import File
    if actual == "mpp":
        from org.mpxj.mpp import MPPReader
        reader = MPPReader()
    else:
        from org.mpxj.asta import AstaFileReader
        reader = AstaFileReader()
    try:
        projects = list(reader.readAll(File(str(path))))
    except Exception as e:  # MPXJ/POI/SQLite failures: classify without echoing their text
        text = str(e).lower()
        raise Refused("encrypted" if "password" in text or "encrypt" in text else "damaged")
    if not projects or any(p is None for p in projects):
        raise Refused("encrypted_or_unsupported")
    if len(projects) > 1:
        raise Refused("multiple_projects")
    project = projects[0]
    if list(project.getIgnoredErrors()):
        raise Refused("damaged")  # MPXJ recovered from an error: never quietly assess incomplete data.
    props = project.getProjectProperties()
    file_type = str(props.getFileType()) if props.getFileType() is not None else ""
    if file_type.lower() != actual:
        raise Refused("mismatch")

    def s(v, limit=MAX_TEXT):
        if v is None:
            return None
        t = str(v)
        return t[:limit]

    def en(v):
        return str(v.name()) if v is not None else None

    unsupported = {}
    def note(key, example=None):
        u = unsupported.setdefault(key, {"count": 0, "examples": []})
        u["count"] += 1
        if example is not None and len(u["examples"]) < 5:
            u["examples"].append(example)

    def hours(d, defaults, key, ref):
        """Working hours, or None when the source value is absent or in a unit that is not working time (elapsed, percent)."""
        if d is None:
            return None
        unit = en(d.getUnits())
        if unit not in WORKING_UNITS:
            note(key, {"activity": ref, "unit": unit})
            return None
        v = float(d.convertUnits(TimeUnit.HOURS, defaults).getDuration())
        return v if v == v and abs(v) != float("inf") else None

    activities, relationships, seen = [], [], set()
    by_kind = {}
    has_wbs = has_float = False
    for t in project.getTasks():
        if t is None:
            continue
        key = s(t.getUniqueID())
        if key is None:
            raise Refused("damaged")
        if t.getNull():
            note("blankRows")  # Microsoft Project blank rows carry no work and are not activities.
            continue
        if key in seen:
            raise Refused("damaged")
        seen.add(key)
        typ = en(t.getActivityType())
        if t.getExternalTask():
            kind = "external"
        elif t.getSummary() or typ == "WBS_SUMMARY":
            kind = "summary"
        elif typ == "LEVEL_OF_EFFORT":
            kind = "loe"
        elif typ == "HAMMOCK":
            kind = "hammock"
        elif t.getMilestone() or typ in {"START_MILESTONE", "FINISH_MILESTONE", "START_FLAG", "FINISH_FLAG"}:
            kind = "milestone"
        else:
            kind = "task"
        by_kind[kind] = by_kind.get(kind, 0) + 1
        code = s(t.getActivityID()) or key
        astart, afinish, pc = t.getActualStart(), t.getActualFinish(), t.getPercentageComplete()
        pc = float(pc) if pc is not None else None
        if afinish is not None or (pc is not None and pc >= 100):
            status = "complete"
        elif astart is not None or (pc is not None and pc > 0):
            status = "inProgress"
        elif pc is not None and pc == 0:
            status = "notStarted"
        else:
            status = "unknown"
        cs = [v for v in (en(t.getConstraintType()), en(t.getSecondaryConstraintType())) if v is not None]
        if any(v in HARD for v in cs):
            hard = True
        elif cs and all(v in SOFT for v in cs):
            hard = False  # an explicitly mapped soft constraint
        else:
            hard = None
            note("constraintTypes", {"activity": code, "type": " / ".join(cs)})
        cal = t.getEffectiveCalendar()
        defaults = cal if cal is not None else props
        slack = t.getTotalSlack()
        a = {"uid": key, "code": code, "name": s(t.getName()), "kind": kind, "status": status,
             "start": s(t.getStart()), "finish": s(t.getFinish()), "actualStart": s(astart), "actualFinish": s(afinish),
             "durationHours": hours(t.getDuration(), defaults, "durations", code),
             "remainingDurationHours": hours(t.getRemainingDuration(), defaults, "remainingDurations", code),
             "totalFloatHours": hours(slack, defaults, "floats", code),
             "constraint": " / ".join(cs), "hardConstraint": hard,
             "calendarId": s(cal.getUniqueID()) if cal is not None else None, "wbs": s(t.getWBS()),
             "hasResource": bool(t.getResourceAssignments())}
        if a["totalFloatHours"] is not None:
            # MPXJ derives "critical" from float; without source float it would be a guess, so it is left out.
            a["critical"] = bool(t.getCritical())
            has_float = True
        if a["wbs"]:
            has_wbs = True
        if t.getSubprojectFile() is not None:
            note("insertedProjects", {"activity": code})
        activities.append(a)
        for r in t.getPredecessors():
            pt = r.getPredecessorTask()
            pred = s(pt.getUniqueID()) if pt is not None else None
            lag = r.getLag()
            rt = REL.get(en(r.getType()))
            if rt is None:
                note("relationshipTypes", {"from": pred, "to": key})
            relationships.append({"from": pred or "UNRESOLVED", "to": key, "type": rt,
                                  "lagHours": None if lag is None else 0.0 if float(lag.getDuration()) == 0 else hours(lag, props, "lags", code)})
    if not activities:
        raise Refused("no_activities")
    if len(activities) > MAX_ACTIVITIES or len(relationships) > MAX_RELATIONSHIPS:
        raise Refused("too_many")

    warnings = []
    label = "Asta Powerproject" if actual == "pp" else "Microsoft Project"
    warnings.append(f"Read directly from the {label} file with MPXJ {s(mpxj_version())}. Dates, durations and float are the file's own stored values; nothing was rescheduled.")
    warnings.append("Durations and lags were turned into working hours using the file's own hours-per-day, hours-per-week and days-per-month settings.")
    words = {"durations": "activity durations", "remainingDurations": "remaining durations", "floats": "total float values", "lags": "relationship lags"}
    for k, w in words.items():
        if k in unsupported:
            warnings.append(f"{unsupported[k]['count']} {w} are in elapsed or percentage units, which are not working time. They are left unknown rather than converted, so the checks that need them may be Not assessed.")
    if "constraintTypes" in unsupported:
        warnings.append(f"{unsupported['constraintTypes']['count']} activities carry a constraint type that is not mapped as hard or soft. They are left unknown.")
    if "relationshipTypes" in unsupported:
        warnings.append(f"{unsupported['relationshipTypes']['count']} relationships have a link type that is not finish-to-start, start-to-start, finish-to-finish or start-to-finish. Their type is left unknown.")
    if "insertedProjects" in unsupported:
        warnings.append(f"{unsupported['insertedProjects']['count']} rows refer to inserted or linked projects held in other files. Those projects were not read.")
    if "blankRows" in unsupported:
        warnings.append(f"{unsupported['blankRows']['count']} blank rows in the file are not activities and were left out.")
    if not has_float:
        warnings.append("This file gave no total float values, so float checks and the critical-activity diagnostic are Not assessed.")
    warnings.append("Embedded baselines were not read. Supply the accepted baseline as its own file.")
    if actual == "mpp":
        warnings.append("Activity IDs shown are Microsoft Project Unique IDs, which stay the same when rows are moved; they can differ from the row numbers on screen.")
    if actual == "pp":
        work = by_kind.get("task", 0) + by_kind.get("milestone", 0) + by_kind.get("hammock", 0)
        held = file_counts["tasks"] + file_counts["milestones"] + file_counts["hammocks"]
        if held != work or file_counts["links"] != len(relationships):
            warnings.append(f"Not everything in this file was read. The file holds {held} tasks and milestones and {file_counts['links']} links across all its charts; {work} tasks and milestones and {len(relationships)} links were read from the main programme chart. The rest (other charts, libraries or displaced items) is not part of this check.")
        warnings.append("Asta-specific features are not distinguished: buffer and critical chain tasks, separate start and end lags on one link, and link categories.")
        warnings.append("Relationship-dependent checks are Not assessed: the complete chart scope and Asta-specific link semantics have not been validated. This assessment is provisional, not a complete programme assessment.")

    title = s(props.getProjectTitle(), 300) or s(props.getName(), 300)
    cal_ids = [str(c.getUniqueID()) for c in project.getCalendars() if c is not None and c.getUniqueID() is not None][:10000]
    return {
        "schema": SCHEMA,
        "parser": {"adapter": ADAPTER_VERSION, "mpxj": s(mpxj_version())},
        "source": {"format": actual, "sha256": digest.hexdigest(), "sizeBytes": size, "application": s(props.getFileApplication(), 60), "applicationVersion": s(props.getApplicationVersion(), 40)},
        "inventory": {"read": {"activities": len(activities), "relationships": len(relationships), "calendars": len(cal_ids), "byKind": by_kind}, "file": file_counts,
                      "unsupported": {k: v["count"] for k, v in unsupported.items()}},
        "programme": {"name": title.strip() if title and title.strip() else None, "sourceFormat": actual, "dataDate": s(props.getStatusDate()),
                      "activities": activities, "relationships": relationships, "calendarIds": cal_ids,
                      "capabilities": {"relationships": actual != "pp" and "insertedProjects" not in unsupported, "actualDates": True, "calendar": True, "wbs": has_wbs, "resources": True},
                      "warnings": warnings},
    }


def mpxj_version():
    try:
        from importlib.metadata import version
        return version("mpxj")
    except Exception:
        return "unknown"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file", type=pathlib.Path)
    ap.add_argument("--format", required=True, choices=["pp", "mpp"])
    ap.add_argument("--tmp", type=pathlib.Path)
    ap.add_argument("--out", type=pathlib.Path, required=True, help="where the JSON result is written; stdout is not used because Java libraries may print to it")
    args = ap.parse_args()
    tmp = args.tmp or args.file.resolve().parent
    code = "failed"
    try:
        out = json.dumps({"ok": True, "result": convert(args.file.resolve(), args.format, tmp)}, allow_nan=False)
    except Refused as e:
        out, code = None, e.code
    except Exception:
        out = None
    args.out.write_text(out if out is not None else json.dumps({"ok": False, "code": code}), encoding="utf-8")
    # Skip JVM shutdown hooks: the process holds one file and is discarded.
    os._exit(0 if out is not None else 3)


if __name__ == "__main__":
    main()
