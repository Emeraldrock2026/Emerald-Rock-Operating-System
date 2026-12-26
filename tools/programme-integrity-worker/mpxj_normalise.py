"""Optional isolated local worker for PP, MPP, MSPDI XML and PMXML.
Install mpxj==16.8.0; requires Java + JPype. No external services.
This adapter requires validation against ERC's real file/version samples before production.
"""
import argparse
import json
import pathlib
import sys

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("file", type=pathlib.Path)
    ap.add_argument("--index", type=int)
    args=ap.parse_args()
    if args.file.suffix.lower() not in {".pp",".mpp",".xml",".xer"}:
        raise ValueError("Unsupported format")
    if args.file.stat().st_size>50*1024*1024:
        raise ValueError("Input exceeds 50 MB")
    import jpype
    import mpxj
    jpype.startJVM("-Xmx768m")
    try:
        from org.mpxj.reader import UniversalProjectReader
        from org.mpxj import TimeUnit
        from org.mpxj.common import ProjectPropertiesHelper
        schedules=list(UniversalProjectReader().readAll(str(args.file.resolve())))
        if not schedules or any(x is None for x in schedules):
            raise ValueError("Unsupported, encrypted, damaged or empty programme")
        if len(schedules)>1 and args.index is None:
            raise ValueError("Multiple schedules; specify --index (0-based) after confirming selection")
        index=args.index if args.index is not None else 0
        if not 0<=index<len(schedules):
            raise ValueError("Invalid project index")
        project=schedules[index]
        props=project.getProjectProperties()
        def s(v):
            return str(v) if v is not None else None
        def en(v):
            return str(v.name()) if v is not None else None
        def hours(d, defaults):
            if d is None: return None
            # Project/calendar conversion is approximate; retain schedules' recorded values.
            return float(d.convertUnits(TimeUnit.HOURS, defaults).getDuration())
        def uid(task):
            if task is None:return None
            return s(task.getUniqueID())
        activities=[]
        relationships=[]
        warnings=["MPXJ import: duration-to-hour conversion uses project/calendar defaults, not calendar-aware rescheduling.",
                  "Check source activity codes, status date, embedded baseline and constraints before relying on results.",
                  "Native critical-path perturbation has not been performed."]
        for t in project.getTasks():
            if t is None: continue
            key=uid(t)
            if key is None:raise ValueError("Activity missing source UID")
            typ=en(t.getActivityType())
            if t.getExternalTask():kind="external"
            elif t.getSummary() or typ=="WBS_SUMMARY":kind="summary"
            elif typ=="LEVEL_OF_EFFORT":kind="loe"
            elif typ=="HAMMOCK":kind="hammock"
            elif t.getMilestone() or typ in {"START_MILESTONE","FINISH_MILESTONE","START_FLAG","FINISH_FLAG"}:kind="milestone"
            else:kind="task"
            astart=t.getActualStart()
            afinish=t.getActualFinish()
            complete=t.getPercentageComplete()
            st=en(t.getActivityStatus())
            if st in {"COMPLETED","COMPLETE"} or afinish is not None:status="complete"
            elif st=="IN_PROGRESS" or astart is not None:status="inProgress"
            elif st=="NOT_STARTED" or (complete is not None and float(complete)==0):status="notStarted"
            else:status="unknown"
            cs=[v for v in (en(t.getConstraintType()),en(t.getSecondaryConstraintType())) if v is not None]
            c=" / ".join(cs)
            # Only explicitly mapped enums count. Unknown vendor mappings remain unassessed.
            hard={"MUST_START_ON","MUST_FINISH_ON","MANDATORY_START","MANDATORY_FINISH"}
            soft={"AS_SOON_AS_POSSIBLE","AS_LATE_AS_POSSIBLE","START_NO_EARLIER_THAN","START_NO_LATER_THAN","FINISH_NO_EARLIER_THAN","FINISH_NO_LATER_THAN"}
            hc=True if any(v in hard for v in cs) else False if cs and all(v in soft for v in cs) else None
            cal=t.getEffectiveCalendar()
            defaults=cal if cal is not None else props
            code=s(t.getActivityID()) or key
            activities.append({"uid":key,"code":code,"name":s(t.getName()),"kind":kind,"status":status,
                "start":s(t.getStart()),"finish":s(t.getFinish()),"actualStart":s(astart),"actualFinish":s(afinish),
                "durationHours":hours(t.getDuration(),defaults),"remainingDurationHours":hours(t.getRemainingDuration(),defaults),
                "totalFloatHours":hours(t.getTotalSlack(),defaults),"constraint":c,"hardConstraint":hc,
                "calendarId":s(cal.getUniqueID()) if cal is not None else None,"wbs":s(t.getWBS()),
                "hasResource":bool(t.getResourceAssignments()),"critical":bool(t.getCritical())})
            for r in t.getPredecessors():
                pred,succ=uid(r.getPredecessorTask()),uid(r.getSuccessorTask())
                relationships.append({"from":pred or "UNRESOLVED","to":succ or key,"type":{"FINISH_START":"FS","START_START":"SS","FINISH_FINISH":"FF","START_FINISH":"SF"}.get(en(r.getType())),
                    "lagHours":hours(r.getLag(),props)})
        # Never silently select embedded baseline: separate accepted file required.
        out={"name":s(ProjectPropertiesHelper.getProjectTitle(props)) or args.file.stem,"sourceFormat":args.file.suffix.lower()[1:],
             "dataDate":s(props.getStatusDate()),"activities":activities,"relationships":relationships,
             "capabilities":{"relationships":True,"actualDates":True,"calendar":True,"wbs":True,"resources":True},
             "warnings":warnings}
        if len(activities)>100000 or len(relationships)>500000:raise ValueError("Programme exceeds limits")
        print(json.dumps(out,allow_nan=False))
    finally:
        jpype.shutdownJVM()
if __name__=="__main__":
    try:main()
    except Exception as e:
        print(f"Programme import failed: {type(e).__name__}: {e}",file=sys.stderr)
        sys.exit(1)
