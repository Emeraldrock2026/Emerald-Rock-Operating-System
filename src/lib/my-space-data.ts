import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseCvSource } from "@/lib/domain/cv";
import { DOCUMENT_BUCKET, type DocumentKind } from "@/lib/domain/my-space";

/**
 * My space reads. Every key starts ["tenant", tenantId, "space", employeeId, …] so switching business or signing out
 * drops it. Row rules decide what comes back: the person themselves or an Owner/Admin; diary rows only for their author.
 * Nothing here is logged.
 */
const key = (tenantId: string, employeeId: string, what: string) => ["tenant", tenantId, "space", employeeId, what] as const;
const must = <T,>(r: { data: T; error: unknown }): T => { if (r.error) throw r.error; return r.data; };

export const diaryQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "diary"),
  queryFn: async () => must(await supabase.from("diary_entries").select("id, entry_date, title, body, version").eq("tenant_id", tenantId).eq("employee_id", employeeId).order("entry_date", { ascending: false }).order("id").limit(500)) ?? [],
});

export const checkInsQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "check-ins"),
  queryFn: async () => {
    const [c, a] = await Promise.all([
      supabase.from("check_ins").select("id, scheduled_for, status, held_on, notes, version").eq("tenant_id", tenantId).eq("employee_id", employeeId).order("scheduled_for", { ascending: false }).order("id").limit(200),
      supabase.from("check_in_actions").select("id, check_in_id, description, owner, due_on, done, done_on, version").eq("tenant_id", tenantId).eq("employee_id", employeeId).order("created_at").order("id").limit(1000),
    ]);
    return { checkIns: must(c) ?? [], actions: must(a) ?? [] };
  },
});

export const reviewsQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "reviews"),
  queryFn: async () => must(await supabase.from("performance_reviews").select("id, review_year, review_quarter, status, employee_reflection, reflection_at, manager_feedback, agreed_goals, feedback_at, completed_at, version")
    .eq("tenant_id", tenantId).eq("employee_id", employeeId).order("review_year", { ascending: false }).order("review_quarter", { ascending: false }).limit(200)) ?? [],
});

export const trainingQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "training"),
  queryFn: async () => must(await supabase.from("training_records").select("id, kind, title, provider, status, target_on, completed_on, expires_on, notes, version")
    .eq("tenant_id", tenantId).eq("employee_id", employeeId).order("created_at", { ascending: false }).order("id").limit(500)) ?? [],
});

export const leaveQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "leave"),
  queryFn: async () => {
    const [p, r] = await Promise.all([
      supabase.from("leave_periods").select("id, starts_on, ends_on, entitlement_hours, note, version").eq("tenant_id", tenantId).eq("employee_id", employeeId).order("starts_on", { ascending: false }).limit(100),
      supabase.from("leave_requests").select("id, period_id, starts_on, ends_on, hours, day_hours, status, note, decision_note, requested_at, decided_at, version").eq("tenant_id", tenantId).eq("employee_id", employeeId).order("starts_on", { ascending: false }).order("id").limit(1000),
    ]);
    return {
      periods: (must(p) ?? []).map((x) => ({ ...x, entitlement_hours: Number(x.entitlement_hours) })),
      requests: (must(r) ?? []).map((x) => ({ ...x, hours: Number(x.hours) })),
    };
  },
});

export const privateProfileQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "private-profile"),
  queryFn: async () => must(await supabase.from("employee_private_profiles").select("personal_email, personal_phone, home_address, emergency_name, emergency_relationship, emergency_phone, version")
    .eq("tenant_id", tenantId).eq("employee_id", employeeId).maybeSingle()),
});

export const documentsQuery = (tenantId: string, employeeId: string, kind: DocumentKind) => queryOptions({
  queryKey: key(tenantId, employeeId, `documents-${kind}`),
  queryFn: async () => must(await supabase.from("employee_documents").select("id, kind, title, period_start, period_end, effective_on, storage_path, file_name, size_bytes, uploaded_at, voided_at, void_reason")
    .eq("tenant_id", tenantId).eq("employee_id", employeeId).eq("kind", kind).order(kind === "payslip" ? "period_end" : "effective_on", { ascending: false }).order("id").limit(500)) ?? [],
});

/** Fetches the file with the signed-in session and hands it to the browser; no link to the file is ever created. */
export async function downloadEmployeeDocument(path: string, fileName: string, bucket: string = DOCUMENT_BUCKET) {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error || !data) throw new Error("That document couldn't be opened. You may no longer have access to it.");
  const url = URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = fileName.toLowerCase().endsWith(".pdf") ? fileName : `${fileName}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The signed-in person's own record in this business, or null when their login isn't linked. Never guessed. */
export const myPersonQuery = (tenantId: string, userId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", "me", userId],
  queryFn: async () => must(await supabase.from("employees").select("id, full_name, job_title, email, active, user_id").eq("tenant_id", tenantId).eq("user_id", userId).maybeSingle()),
});

/** The allowlisted CV details for one person. The database refuses anyone but that person or an Owner/Admin. */
export const cvSourceQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: key(tenantId, employeeId, "cv"),
  queryFn: async () => parseCvSource(must(await supabase.rpc("employee_cv_source", { _tenant: tenantId, _employee: employeeId }))),
});
