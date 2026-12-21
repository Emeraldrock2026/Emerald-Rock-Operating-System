import { formatDateGB, type DateOnly } from "./dates";
import { daysBetween, TRAINING_WARNING_DAYS } from "./notifications";

/**
 * Training & Competence matrix: people against the qualification titles found in their existing training records.
 * Everything is worked out from recorded statuses and dates and nothing else. It never says a qualification is
 * required, valid or verified: "No record" only means nothing has been recorded, and an undated record can't be checked.
 * The same expiry rules as the reminders apply: only a later known expiry supersedes a dated one, and an undated
 * record of the same title never hides an expired or due one.
 */
export type CellState = "expired" | "due_soon" | "current" | "undated" | "in_progress" | "none";
export const CELL_STATES: readonly CellState[] = ["expired", "due_soon", "current", "undated", "in_progress", "none"];
export const CELL_LABEL: Record<CellState, string> = { expired: "Expired", due_soon: "Due soon", current: "In date", undated: "No expiry date", in_progress: "In progress", none: "No record" };

export interface MatrixPerson { id: string; full_name: string; job_title: string }
export interface MatrixRecord { id: string; employee_id: string; kind: string; title: string; status: string; completed_on: DateOnly | null; expires_on: DateOnly | null }
export type MatrixScope = "all" | "reports" | "none";
export interface MatrixData { scope: MatrixScope; canEdit: boolean; me: string | null; people: MatrixPerson[]; records: MatrixRecord[] }

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const date = (v: unknown): DateOnly | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Reads what the database returned, keeping only well-formed people and records for people it listed. */
export function parseMatrix(raw: unknown): MatrixData {
  const o = obj(raw);
  if (!o) return { scope: "none", canEdit: false, me: null, people: [], records: [] };
  const people = (Array.isArray(o["people"]) ? o["people"] : []).flatMap((p): MatrixPerson[] => {
    const x = obj(p); const id = str(x?.["id"]);
    return x && id ? [{ id, full_name: str(x["full_name"]) || "Person", job_title: str(x["job_title"]) }] : [];
  });
  const known = new Set(people.map((p) => p.id));
  const records = (Array.isArray(o["records"]) ? o["records"] : []).flatMap((r): MatrixRecord[] => {
    const x = obj(r); const id = str(x?.["id"]); const title = str(x?.["title"]).trim();
    if (!x || !id || !title || !known.has(str(x["employee_id"]))) return [];
    return [{ id, employee_id: str(x["employee_id"]), kind: str(x["kind"]), title, status: str(x["status"]), completed_on: date(x["completed_on"]), expires_on: date(x["expires_on"]) }];
  });
  const s = o["scope"];
  const scope: MatrixScope = s === "all" || s === "reports" ? s : "none";
  return { scope: people.length || scope === "all" ? scope : "none", canEdit: o["can_edit"] === true, me: str(o["me"]) || null, people, records };
}

export interface Cell {
  state: CellState;
  /** The expiry date the state rests on, when there is one. */
  date: DateOnly | null;
  /** Days until that date; negative once it has passed. */
  days: number | null;
  detail: string;
  /** Other things recorded under the same title that the state does not rest on. */
  also: string[];
  records: number;
}
const NONE: Cell = { state: "none", date: null, days: null, detail: "Nothing recorded", also: [], records: 0 };
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
export const titleKey = (title: string) => title.trim().toLowerCase();

/** One person's records of one title, reduced to a single state. Cancelled records are ignored. */
export function cellFor(records: readonly MatrixRecord[], today: DateOnly): Cell {
  const live = records.filter((r) => r.status !== "cancelled");
  if (!live.length) return NONE;
  const done = live.filter((r) => r.status === "completed");
  const open = live.filter((r) => r.status === "planned" || r.status === "in_progress");
  // The latest known expiry is the one that counts; an undated record never stands in for it.
  const best = done.reduce<DateOnly | null>((m, r) => (r.expires_on && (!m || r.expires_on > m) ? r.expires_on : m), null);
  if (best) {
    const left = daysBetween(today, best);
    const state: CellState = left < 0 ? "expired" : left <= TRAINING_WARNING_DAYS ? "due_soon" : "current";
    const also: string[] = [];
    if (state !== "current" && open.length) also.push(open.some((r) => r.status === "in_progress") ? "Renewal in progress" : "Renewal planned");
    if (done.some((r) => !r.expires_on)) also.push("Another record of this title has no expiry date");
    const detail = left < 0 ? `Expired ${days(-left)} ago · ${formatDateGB(best)}` : left === 0 ? `Expires today · ${formatDateGB(best)}` : `Expires in ${days(left)} · ${formatDateGB(best)}`;
    return { state, date: best, days: left, detail, also, records: live.length };
  }
  if (done.length) {
    const last = done.reduce<DateOnly | null>((m, r) => (r.completed_on && (!m || r.completed_on > m) ? r.completed_on : m), null);
    return { state: "undated", date: null, days: null, detail: `${last ? `Completed ${formatDateGB(last)} · ` : ""}no expiry date recorded, so it can't be checked`,
      also: open.length ? [open.some((r) => r.status === "in_progress") ? "Another in progress" : "Another planned"] : [], records: live.length };
  }
  if (open.length) return { state: "in_progress", date: null, days: null, detail: open.some((r) => r.status === "in_progress") ? "In progress, not completed" : "Planned, not started", also: [], records: live.length };
  return NONE;
}

export interface MatrixColumn { key: string; title: string }
export interface MatrixRow { person: MatrixPerson; cells: Record<string, Cell> }
export interface PriorityItem { personId: string; name: string; key: string; title: string; state: "expired" | "due_soon"; date: DateOnly; days: number; detail: string; also: string[] }
export interface Matrix { columns: MatrixColumn[]; rows: MatrixRow[] }

/** People down the side (by name), qualification titles across the top (A to Z, matched ignoring case and spacing). */
export function buildMatrix(data: Pick<MatrixData, "people" | "records">, today: DateOnly): Matrix {
  const titles = new Map<string, string>();
  const by = new Map<string, MatrixRecord[]>();
  for (const r of data.records) {
    if (r.status === "cancelled") continue;
    const k = titleKey(r.title);
    const seen = titles.get(k);
    if (seen === undefined || r.title.trim() < seen) titles.set(k, r.title.trim());
    const id = `${r.employee_id}|${k}`;
    by.set(id, [...(by.get(id) ?? []), r]);
  }
  const columns = [...titles].map(([key, title]) => ({ key, title })).sort((a, b) => a.title.localeCompare(b.title, "en-GB", { sensitivity: "base" }) || a.key.localeCompare(b.key));
  const rows = [...data.people].sort((a, b) => a.full_name.localeCompare(b.full_name, "en-GB", { sensitivity: "base" }) || a.id.localeCompare(b.id))
    .map((person) => ({ person, cells: Object.fromEntries(columns.map((c) => [c.key, cellFor(by.get(`${person.id}|${c.key}`) ?? [], today)])) }));
  return { columns, rows };
}

export const cellAt = (row: MatrixRow, key: string): Cell => row.cells[key] ?? NONE;

export interface MatrixFilter { person?: string | undefined; qualification?: string | undefined; status?: CellState | undefined }
const has = (text: string, q: string | undefined) => { const n = (q ?? "").trim().toLowerCase(); return !n || text.toLowerCase().includes(n); };

/** Search by person and by qualification; both narrow the grid. The status filter is applied afterwards by `withStatus`. */
export function searchMatrix(m: Matrix, f: Pick<MatrixFilter, "person" | "qualification">): Matrix {
  return { columns: m.columns.filter((c) => has(c.title, f.qualification)), rows: m.rows.filter((r) => has(r.person.full_name, f.person)) };
}

/** Keeps only the people and qualifications that have at least one cell in the chosen state. */
export function withStatus(m: Matrix, status: CellState | undefined): Matrix {
  if (!status) return m;
  const columns = m.columns.filter((c) => m.rows.some((r) => cellAt(r, c.key).state === status));
  return { columns, rows: m.rows.filter((r) => columns.some((c) => cellAt(r, c.key).state === status)) };
}

/** How many person-and-qualification pairs are in each state, over the grid as given. */
export function countStates(m: Matrix): Record<CellState, number> {
  const n: Record<CellState, number> = { expired: 0, due_soon: 0, current: 0, undated: 0, in_progress: 0, none: 0 };
  for (const r of m.rows) for (const c of m.columns) n[cellAt(r, c.key).state] += 1;
  return n;
}

/** What to act on first: expired, longest overdue first, then due soon, soonest first. */
export function priorityList(m: Matrix): PriorityItem[] {
  const out: PriorityItem[] = [];
  for (const r of m.rows) for (const c of m.columns) {
    const x = cellAt(r, c.key);
    if ((x.state === "expired" || x.state === "due_soon") && x.date !== null && x.days !== null) {
      out.push({ personId: r.person.id, name: r.person.full_name, key: c.key, title: c.title, state: x.state, date: x.date, days: x.days, detail: x.detail, also: x.also });
    }
  }
  return out.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name) || a.title.localeCompare(b.title) || a.personId.localeCompare(b.personId));
}

/** "3 days overdue", "due today", "12 days left". */
export function daysText(n: number): string {
  return n < 0 ? `${days(-n)} overdue` : n === 0 ? "due today" : `${days(n)} left`;
}

export function isCellState(v: unknown): v is CellState {
  return typeof v === "string" && (CELL_STATES as readonly string[]).includes(v);
}

/** Who the grid covers, in plain words. */
export function scopeText(scope: MatrixScope): string {
  return scope === "all" ? "Every active person in this business." : scope === "reports" ? "The people who currently report to you." : "";
}
