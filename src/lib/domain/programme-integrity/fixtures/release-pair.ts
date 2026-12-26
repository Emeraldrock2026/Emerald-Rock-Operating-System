// A fictional pair of Primavera P6 XER exports for release checks: one clean control programme and one carrying known, named defects.
// Every activity, date and name is made up. The same text always produces the same result.
const TASK_FIELDS = ["task_id", "proj_id", "task_code", "task_name", "task_type", "status_code", "target_drtn_hr_cnt", "remain_drtn_hr_cnt", "total_float_hr_cnt", "clndr_id", "wbs_id", "cstr_type", "act_start_date", "act_end_date", "early_start_date", "early_end_date"];
interface T { id: string; code: string; name: string; type?: string; status?: string; hours?: number; float?: number; cstr?: string; actStart?: string; actEnd?: string; start: string; end: string }
interface L { from: string; to: string; type?: string; lag?: number }
const task = (proj: string, t: T) => ["%R", t.id, proj, t.code, t.name, t.type ?? "TT_Task", t.status ?? "TK_NotStart", String(t.hours ?? 40), String(t.status === "TK_Complete" ? 0 : t.hours ?? 40), String(t.float ?? 0), "10", "20", t.cstr ?? "", t.actStart ?? "", t.actEnd ?? "", t.start, t.end].join("\t");

/** Weekly 40-hour activities in one finish-to-start chain between a start and a finish milestone. */
const controlTasks = (p: string): T[] => [
  { id: `${p}00`, code: "M000", name: "ZZ Contract start", type: "TT_Mile", hours: 0, start: "2027-01-04 08:00", end: "2027-01-04 08:00" },
  { id: `${p}01`, code: "A100", name: "ZZ Site set-up", start: "2027-01-04 08:00", end: "2027-01-08 17:00" },
  { id: `${p}02`, code: "A110", name: "ZZ Piling", start: "2027-01-11 08:00", end: "2027-01-15 17:00" },
  { id: `${p}03`, code: "A120", name: "ZZ Ground floor slab", start: "2027-01-18 08:00", end: "2027-01-22 17:00" },
  { id: `${p}04`, code: "A130", name: "ZZ Frame level 1", start: "2027-01-25 08:00", end: "2027-01-29 17:00" },
  { id: `${p}05`, code: "A140", name: "ZZ Frame level 2", start: "2027-02-01 08:00", end: "2027-02-05 17:00" },
  { id: `${p}06`, code: "A150", name: "ZZ Commissioning", start: "2027-02-08 08:00", end: "2027-02-12 17:00" },
  { id: `${p}99`, code: "M900", name: "ZZ Completion", type: "TT_FinMile", hours: 0, start: "2027-02-12 17:00", end: "2027-02-12 17:00" },
];
const controlLinks = (p: string): L[] => ["00", "01", "02", "03", "04", "05", "06"].map((a, i, all) => ({ from: `${p}${a}`, to: `${p}${all[i + 1] ?? "99"}` }));

/** The defects, each on its own named activity so a finding can be traced to exactly one cause. */
export const KNOWN_DEFECTS = {
  B200: "no predecessor and no successor",
  B210: "finish-to-start link with a 16-hour lead (negative lag)",
  B220: "finish-to-start link with an 80-hour lag",
  B230: "mandatory start constraint",
  B240: "40 hours of negative float",
  B250: "800-hour duration",
  B260: "2,000 hours of total float",
  B270: "marked complete with an actual finish after the data date",
} as const;
const defectTasks = (p: string): T[] => [
  { id: `${p}20`, code: "B200", name: "ZZ Orphan survey", start: "2027-01-11 08:00", end: "2027-01-15 17:00" },
  { id: `${p}21`, code: "B210", name: "ZZ Early drainage", start: "2027-01-13 08:00", end: "2027-01-19 17:00" },
  { id: `${p}22`, code: "B220", name: "ZZ Curing wait", start: "2027-02-08 08:00", end: "2027-02-12 17:00" },
  { id: `${p}23`, code: "B230", name: "ZZ Crane delivery", cstr: "CS_MANDSTART", start: "2027-01-18 08:00", end: "2027-01-22 17:00" },
  { id: `${p}24`, code: "B240", name: "ZZ Late cladding", float: -40, start: "2027-02-01 08:00", end: "2027-02-05 17:00" },
  { id: `${p}25`, code: "B250", name: "ZZ Fit-out (single bar)", hours: 800, start: "2027-01-25 08:00", end: "2027-06-11 17:00" },
  { id: `${p}26`, code: "B260", name: "ZZ Landscaping", float: 2000, start: "2027-01-25 08:00", end: "2027-01-29 17:00" },
  { id: `${p}27`, code: "B270", name: "ZZ Enabling works", status: "TK_Complete", actStart: "2026-12-14 08:00", actEnd: "2027-01-06 17:00", start: "2026-12-14 08:00", end: "2027-01-06 17:00" },
];
const defectLinks = (p: string): L[] => [
  { from: `${p}02`, to: `${p}21`, lag: -16 }, { from: `${p}21`, to: `${p}99` },
  { from: `${p}03`, to: `${p}22`, lag: 80 }, { from: `${p}22`, to: `${p}99` },
  { from: `${p}02`, to: `${p}23` }, { from: `${p}23`, to: `${p}99` },
  { from: `${p}04`, to: `${p}24` }, { from: `${p}24`, to: `${p}99` },
  { from: `${p}03`, to: `${p}25` }, { from: `${p}25`, to: `${p}99` },
  { from: `${p}03`, to: `${p}26` }, { from: `${p}26`, to: `${p}99` },
  { from: `${p}27`, to: `${p}01` }, { from: `${p}00`, to: `${p}27` },
];

interface Proj { id: string; name: string; dataDate: string | null; tasks: T[]; links: L[] }
export function buildXer(projects: Proj[]): string {
  const all = projects.flatMap((p) => p.tasks.map((t) => ({ p, t })));
  return [
    "ERMHDR\t19.12\t2027-01-04\tProject\tzz-fictional\tZZ Fictional\tdbxDatabaseNoName\tProject Management\tGBP",
    "%T\tPROJECT", "%F\tproj_id\tproj_short_name\tlast_recalc_date", ...projects.map((p) => ["%R", p.id, p.name, p.dataDate ?? ""].join("\t")),
    "%T\tCALENDAR", "%F\tclndr_id\tclndr_name", "%R\t10\tZZ Five day 8h",
    "%T\tPROJWBS", "%F\twbs_id\tproj_id\twbs_short_name", ...projects.map((p) => ["%R", "20", p.id, "ZZ"].join("\t")),
    "%T\tTASK", "%F\t" + TASK_FIELDS.join("\t"), ...all.map(({ p, t }) => task(p.id, t)),
    "%T\tTASKPRED", "%F\tpred_task_id\ttask_id\tproj_id\tpred_type\tlag_hr_cnt", ...projects.flatMap((p) => p.links.map((l) => ["%R", l.from, l.to, p.id, l.type ?? "PR_FS", String(l.lag ?? 0)].join("\t"))),
    "%T\tTASKRSRC", "%F\ttaskrsrc_id\ttask_id\tproj_id\trsrc_id", ...all.filter(({ t }) => (t.type ?? "TT_Task") === "TT_Task").map(({ p, t }, i) => ["%R", String(9000 + i), t.id, p.id, "R1"].join("\t")),
    "%E", "",
  ].join("\r\n");
}
const DATA_DATE = "2027-01-04 08:00";
const good = (id: string): Proj => ({ id, name: "ZZ-GOOD Hawthorn Quay control", dataDate: DATA_DATE, tasks: controlTasks(id), links: controlLinks(id) });
const bad = (id: string): Proj => ({ id, name: "ZZ-BAD Hawthorn Quay defects", dataDate: DATA_DATE, tasks: [...controlTasks(id), ...defectTasks(id)], links: [...controlLinks(id), ...defectLinks(id)] });
export const goodXer = buildXer([good("1")]);
export const badXer = buildXer([bad("2")]);
/** Both programmes in one export: a project must be chosen, and each must give the same result as it does alone. */
export const pairXer = buildXer([good("1"), bad("2")]);
/** The control programme with no data date in the file: the person must confirm one. */
export const undatedXer = buildXer([{ ...good("1"), dataDate: null }]);
