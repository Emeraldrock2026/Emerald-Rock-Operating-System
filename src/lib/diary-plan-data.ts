import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { notSwitchedOn } from "@/lib/career-data";
import { readAllPages } from "@/lib/read-all-pages";
import { StaleRecordError } from "@/lib/db-errors";
import type { DateOnly } from "@/lib/domain/dates";
import { hoursFromRow, hoursToRow, parseBlocks, parseTeamDays, type DayHours, type DiaryBlock, type TeamDays } from "@/lib/domain/diary-plan";

/**
 * My Diary's planned hours, private time blocks and first sign-ins, and the read-only team view. The database decides who
 * may read or change what; `available` is false while it has no place for these yet, so the diary and My Team keep working.
 */
interface Problem { code?: string; message: string }
interface Reply { data: unknown; error: Problem | null }
/* The generated database types do not know these tables until the database update is applied. */
interface Loose { from(table: string): any; rpc(fn: string, args: Record<string, unknown>): PromiseLike<Reply> } // eslint-disable-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as Loose;
export class DiaryUnavailable extends Error { constructor() { super("Working hours and time blocks aren't switched on yet. Nothing was saved."); } }
const fail = (e: Problem): never => { throw notSwitchedOn(e) ? new DiaryUnavailable() : Object.assign(new Error(e.message), { code: e.code }); };
const ok = (r: Reply): unknown => (r.error ? fail(r.error) : r.data);

export const diaryPlanKey = (tenantId: string, ...rest: unknown[]) => ["tenant", tenantId, "diary-plan", ...rest] as const;
export interface DiaryPlan { available: boolean; hours: { day: DateOnly; hours: DayHours }[]; blocks: DiaryBlock[]; signIns: { day: DateOnly; at: string }[] }

async function readHours(tenantId: string, employeeId: string, from: DateOnly, to: DateOnly): Promise<Reply> {
  return db.from("diary_day_plans").select("day, working, start_min, lunch_start_min, lunch_minutes").eq("tenant_id", tenantId).eq("employee_id", employeeId).gte("day", from).lte("day", to).order("day").limit(100);
}
const toHours = (rows: unknown) => (Array.isArray(rows) ? rows : []).flatMap((r) => { const h = hoursFromRow(r); return h ? [h] : []; });

/** The person's own week. Only their own rows ever come back, whoever asks. */
export const diaryPlanQuery = (tenantId: string, employeeId: string, from: DateOnly, to: DateOnly) => queryOptions({
  queryKey: diaryPlanKey(tenantId, employeeId, from, to),
  queryFn: async (): Promise<DiaryPlan> => {
    const replies: Reply[] = await Promise.all([
      readHours(tenantId, employeeId, from, to),
      (async (): Promise<Reply> => {
        try {
          const data = await readAllPages<unknown>((a, b) => db.from("diary_blocks").select("id, version, day, start_min, end_min, title, note").eq("tenant_id", tenantId).eq("employee_id", employeeId).gte("day", from).lte("day", to).order("day").order("start_min").order("id").range(a, b));
          return { data, error: null };
        } catch (e) { return { data: null, error: e as Problem }; }
      })(),
      db.from("os_sign_ins").select("day, first_at").eq("tenant_id", tenantId).eq("employee_id", employeeId).gte("day", from).lte("day", to).order("day").limit(100),
    ]);
    if (replies.some((r) => notSwitchedOn(r.error))) return { available: false, hours: [], blocks: [], signIns: [] };
    const [hours, blocks, signIns] = replies.map(ok);
    return {
      available: true, hours: toHours(hours), blocks: parseBlocks(blocks),
      signIns: (Array.isArray(signIns) ? signIns : []).flatMap((r: unknown) => { const x = (r ?? {}) as Record<string, unknown>; return typeof x["day"] === "string" && typeof x["first_at"] === "string" ? [{ day: x["day"], at: x["first_at"] }] : []; }),
    };
  },
  retry: false,
});

/** Another week's hours, read when the person asks to copy them. */
export async function readDayHours(tenantId: string, employeeId: string, from: DateOnly, to: DateOnly): Promise<Map<DateOnly, DayHours>> {
  return new Map(toHours(ok(await readHours(tenantId, employeeId, from, to))).map((h) => [h.day, h.hours]));
}
/** Saves hours for one or more of the person's own days. One row per day, so repeating a save never duplicates. */
export async function saveDayHours(tenantId: string, employeeId: string, rows: readonly { day: DateOnly; hours: DayHours }[]) {
  if (!rows.length) return;
  ok(await db.from("diary_day_plans").upsert(rows.map((r) => ({ tenant_id: tenantId, employee_id: employeeId, day: r.day, ...hoursToRow(r.hours) })), { onConflict: "tenant_id,employee_id,day" }).select("day"));
}
/** Copying never replaces existing rows, including a day saved by another tab since the preview. */
export async function copyDayHours(tenantId: string, employeeId: string, rows: readonly { day: DateOnly; hours: DayHours }[]): Promise<number> {
  if (!rows.length) return 0;
  const done = ok(await db.from("diary_day_plans").upsert(rows.map((r) => ({ tenant_id: tenantId, employee_id: employeeId, day: r.day, ...hoursToRow(r.hours) })), { onConflict: "tenant_id,employee_id,day", ignoreDuplicates: true }).select("day"));
  return Array.isArray(done) ? done.length : 0;
}
export async function clearDayHours(tenantId: string, employeeId: string, day: DateOnly) {
  ok(await db.from("diary_day_plans").delete().eq("tenant_id", tenantId).eq("employee_id", employeeId).eq("day", day).select("day"));
}

export interface BlockDraft { id?: string; version?: number; day: DateOnly; start: number; end: number; title: string; note: string }
export async function saveBlock(tenantId: string, employeeId: string, d: BlockDraft) {
  const row = { day: d.day, start_min: d.start, end_min: d.end, title: d.title.trim(), note: d.note.trim() };
  if (d.id) {
    const done = ok(await db.from("diary_blocks").update(row).eq("id", d.id).eq("tenant_id", tenantId).eq("version", d.version ?? 0).select("id"));
    if (!Array.isArray(done) || !done.length) throw new StaleRecordError();
  } else ok(await db.from("diary_blocks").insert({ ...row, tenant_id: tenantId, employee_id: employeeId }).select("id"));
}
export async function removeBlock(tenantId: string, id: string) {
  const done = ok(await db.from("diary_blocks").delete().eq("id", id).eq("tenant_id", tenantId).select("id"));
  if (!Array.isArray(done) || !done.length) throw new StaleRecordError();
}

export interface TeamDaysState extends TeamDays { available: boolean }
/** How often an open My Team page looks again, so changes people make to their own days appear without a reload. */
export const TEAM_REFRESH_MS = 30_000;
export const teamDaysQuery = (tenantId: string, from: DateOnly, to: DateOnly) => queryOptions({
  queryKey: diaryPlanKey(tenantId, "team", from, to),
  queryFn: async (): Promise<TeamDaysState> => {
    const r = await db.rpc("diary_team_days", { _tenant: tenantId, _from: from, _to: to });
    if (notSwitchedOn(r.error)) return { available: false, scope: "self", people: [], days: new Map() };
    return { available: true, ...parseTeamDays(ok(r)) };
  },
  retry: false,
  staleTime: 0,
  refetchInterval: TEAM_REFRESH_MS,
  refetchOnWindowFocus: true,
});
