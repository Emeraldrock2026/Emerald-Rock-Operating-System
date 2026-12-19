import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loadOfficialHolidays } from "@/lib/calendar.server";
import { holidayDigest, holidayPreview, type HolidayPreview } from "@/lib/domain/calendar";
import { todayIn } from "@/lib/domain/dates";

const base = { tenantId: z.string().uuid(), region: z.enum(["england-and-wales", "scotland", "northern-ireland"]) };
const previewInput = z.object(base);
const confirmInput = z.object({ ...base, digest: z.string().min(1).max(40) });

async function adminToday(supabase: SupabaseClient<Database>, tenantId: string): Promise<string> {
  const admin = await supabase.rpc("is_tenant_admin", { _tenant: tenantId });
  if (admin.error) throw new Error(admin.error.message);
  if (!admin.data) throw new Error("NOT_AUTHORISED: only an Owner/Admin can change the working calendar");
  const t = await supabase.from("tenants").select("timezone").eq("id", tenantId).maybeSingle();
  if (t.error) throw new Error(t.error.message);
  return todayIn(t.data?.timezone ?? "Europe/London");
}

export type HolidayCheck = { ok: true; preview: HolidayPreview; digest: string } | { ok: false; problem: string };

/** Step 1: fetch the official list and show what confirming would change. Nothing is saved. */
export const previewBankHolidays = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof previewInput>) => previewInput.parse(d))
  .handler(async ({ data, context }): Promise<HolidayCheck> => {
    const today = await adminToday(context.supabase, data.tenantId);
    const official = await loadOfficialHolidays(data.region, today);
    if ("problem" in official) return { ok: false, problem: official.problem };
    const existing = await context.supabase.from("calendar_closures").select("name, starts_on").eq("tenant_id", data.tenantId).eq("kind", "bank_holiday").limit(1000);
    if (existing.error) throw new Error(existing.error.message);
    return { ok: true, preview: holidayPreview(existing.data ?? [], official.events, today), digest: holidayDigest(data.region, official.events) };
  });

export type HolidayImport = { ok: true; added: number; removed: number; renamed: number; coveredTo: string } | { ok: false; problem: string };

/** Step 2: fetch the list again and apply it only if it is exactly what was previewed. */
export const confirmBankHolidays = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof confirmInput>) => confirmInput.parse(d))
  .handler(async ({ data, context }): Promise<HolidayImport> => {
    const today = await adminToday(context.supabase, data.tenantId);
    const official = await loadOfficialHolidays(data.region, today);
    if ("problem" in official) return { ok: false, problem: official.problem };
    if (holidayDigest(data.region, official.events) !== data.digest) {
      return { ok: false, problem: "The official list changed after you checked it. Check it again before confirming." };
    }
    const done = await context.supabase.rpc("import_bank_holidays", { _tenant: data.tenantId, _region: data.region, _events: official.events.map((e) => ({ date: e.date, title: e.title })) });
    if (done.error) throw new Error(done.error.message);
    const r = (done.data ?? {}) as { added?: number; removed?: number; renamed?: number; covered_to?: string };
    return { ok: true, added: r.added ?? 0, removed: r.removed ?? 0, renamed: r.renamed ?? 0, coveredTo: r.covered_to ?? "" };
  });
