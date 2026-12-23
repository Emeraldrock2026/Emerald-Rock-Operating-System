import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { readBenchmark, readBenchmarkList, readDelivery, readOverview, readState, STAGES, type OverviewRow, type Benchmark, type BenchmarkEntry, type Delivery, type CommissionState, type GuidanceContent, type GuidanceSet, type Stage } from "@/lib/domain/commission";
import { readMaster, type AgreementClause, type MasterSettings } from "@/lib/domain/commission-schedule";

/**
 * The commission workflow, master settings, launch pack, programme reviews and close-out. Every read is checked by the database
 * for the signed-in person, and every change goes through a checked action. Nothing here sends, uploads or publishes anything.
 */
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
export const commissionKey = (tenantId: string) => ["tenant", tenantId, "commission"] as const;
export interface Target { opportunityId?: string | null; projectId?: string | null }
const args = (tenantId: string, t: Target) => ({ _tenant: tenantId, _opportunity: (t.opportunityId ?? null) as unknown as string, _project: (t.projectId ?? null) as unknown as string });

export const commissionStateQuery = (tenantId: string, t: Target) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "state", t.opportunityId ?? null, t.projectId ?? null],
    ...PRIVATE,
    queryFn: async (): Promise<CommissionState> => {
      const { data, error } = await supabase.rpc("commission_state", args(tenantId, t));
      if (error) throw error;
      const s = readState(data);
      if (!s) throw new Error("The workflow couldn't be read.");
      return s;
    },
  });
/** Every workflow the signed-in person may see, for the register and their own actions. The database decides what each person gets. */
export const overviewQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "overview"],
    ...PRIVATE,
    queryFn: async (): Promise<OverviewRow[]> => {
      const { data, error } = await supabase.rpc("commission_overview", { _tenant: tenantId });
      if (error) throw error;
      return readOverview(data);
    },
  });
export const guidanceQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "guidance"],
    queryFn: async (): Promise<GuidanceSet> => {
      const { data, error } = await supabase.rpc("workflow_guidance_current", { _tenant: tenantId });
      if (error) throw error;
      const raw = (data ?? {}) as Record<string, { version?: number; content?: Partial<GuidanceContent> }>;
      return Object.fromEntries(STAGES.map((s) => { const c = raw[s]?.content ?? {};
        return [s, { version: raw[s]?.version ?? 0, content: { guidance: c.guidance ?? "", example: c.example ?? "", pitfalls: c.pitfalls ?? [], checklist: c.checklist ?? [] } }]; })) as GuidanceSet;
    },
  });
export async function saveGuidance(tenantId: string, stage: Stage, content: GuidanceContent, version: number): Promise<void> {
  const { error } = await supabase.rpc("save_workflow_guidance", { _tenant: tenantId, _stage: stage, _content: content as unknown as Json, _expected_version: version });
  if (error) throw error;
}

export const masterQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "master"],
    ...PRIVATE,
    queryFn: async (): Promise<{ settings: MasterSettings; version: number }> => {
      const { data, error } = await supabase.rpc("commission_settings_current", { _tenant: tenantId });
      if (error) throw error;
      const r = data as { settings?: unknown; version?: number } | null;
      const settings = readMaster(r?.settings);
      if (!settings) throw new Error("The commercial settings couldn't be read.");
      return { settings, version: r?.version ?? 0 };
    },
  });
export async function saveMaster(tenantId: string, settings: MasterSettings, version: number): Promise<void> {
  const { error } = await supabase.rpc("save_commission_settings", { _tenant: tenantId, _settings: settings as unknown as Json, _expected_version: version });
  if (error) throw error;
}
export interface AgreementText { version: number; title: string; clauses: AgreementClause[]; source_note: string; reviewed_at: string | null }
/** The newest agreement text this business holds, or null. Other businesses' text is never returned. */
export const agreementQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "agreement"],
    ...PRIVATE,
    queryFn: async (): Promise<AgreementText | null> => {
      const { data, error } = await supabase.from("commission_terms").select("version, title, clauses, source_note, numbering_reviewed_at").eq("tenant_id", tenantId).order("version", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return data ? { version: data.version, title: data.title, clauses: (data.clauses ?? []) as unknown as AgreementClause[], source_note: data.source_note, reviewed_at: data.numbering_reviewed_at } : null;
    },
  });
export interface AgreementVersion { version: number; created_at: string; reviewed_at: string | null }
/** Every stored version of this business's agreement text, newest first. Versions are never changed or removed. */
export const agreementVersionsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "agreement", "versions"],
    ...PRIVATE,
    queryFn: async (): Promise<AgreementVersion[]> => {
      const { data, error } = await supabase.from("commission_terms").select("version, created_at, numbering_reviewed_at").eq("tenant_id", tenantId).order("version", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []).map((r) => ({ version: r.version, created_at: r.created_at, reviewed_at: r.numbering_reviewed_at }));
    },
  });
/** Saves a corrected agreement text as the next version. The earlier versions stay as they are and the new one is not confirmed. */
export async function saveAgreement(tenantId: string, title: string, clauses: AgreementClause[], note: string, expectedVersion: number): Promise<number> {
  const { data, error } = await supabase.rpc("save_commission_terms", { _tenant: tenantId, _title: title, _clauses: clauses as unknown as Json, _note: note, _expected_version: expectedVersion });
  if (error) throw error;
  return data as number;
}
export async function reviewAgreement(tenantId: string, version: number): Promise<void> {
  const { error } = await supabase.rpc("review_commission_terms", { _tenant: tenantId, _version: version, _confirmed: true });
  if (error) throw error;
}
/** The approved onboarding form linked to a commission, as the client submitted it. */
export const onboardingSnapshotQuery = (tenantId: string, onboardingId: string | null) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "onboarding", onboardingId],
    ...PRIVATE, enabled: !!onboardingId,
    queryFn: async (): Promise<unknown> => {
      const { data, error } = await supabase.from("client_onboardings").select("submission").eq("tenant_id", tenantId).eq("id", onboardingId!).maybeSingle();
      if (error) throw error;
      return data?.submission ?? null;
    },
  });
/** Approved onboarding forms for one client that could be linked. */
export const approvedOnboardingsQuery = (tenantId: string, clientId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "onboardings", clientId],
    ...PRIVATE,
    queryFn: async () => {
      const { data, error } = await supabase.from("client_onboardings").select("id, invitee_name, invitee_company, approved_at, client_id, result_client_id, result_opportunity_id").eq("tenant_id", tenantId).eq("status", "approved")
        .or(`client_id.eq.${clientId},result_client_id.eq.${clientId}`).order("approved_at", { ascending: false }).order("id").limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

const run = async (p: PromiseLike<{ error: unknown }>) => { const { error } = await p; if (error) throw error; };
export const updateAction = (tenantId: string, t: Target, version: number, v: { action: string; owner: string | null; due: string | null; evidence: string }) =>
  run(supabase.rpc("commission_update", { ...args(tenantId, t), _expected_version: version, _action: v.action, _owner: v.owner as unknown as string, _due: v.due as unknown as string, _evidence: v.evidence }));
export const tickCheck = (tenantId: string, t: Target, key: string, done: boolean) => run(supabase.rpc("commission_tick", { ...args(tenantId, t), _key: key, _done: done }));
export const setHold = (tenantId: string, t: Target, version: number, hold: boolean, reason: string) => run(supabase.rpc("commission_hold", { ...args(tenantId, t), _expected_version: version, _hold: hold, _reason: reason }));
export const moveStage = (tenantId: string, t: Target, version: number, to: Stage, reason: string, exception: string) =>
  run(supabase.rpc("commission_advance", { ...args(tenantId, t), _to: to, _expected_version: version, _reason: reason, _exception: exception }));
export const linkOnboarding = (tenantId: string, opportunityId: string, onboardingId: string, version: number) =>
  run(supabase.rpc("commission_link_onboarding", { _tenant: tenantId, _opportunity: opportunityId, _onboarding: onboardingId, _expected_version: version }));

/** The accepted scope, deliverables, hours and dates from the signed proposal copy, for the launch pack. Never a fee or a rate. */
export const launchPrefillQuery = (tenantId: string, projectId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "launch-prefill", projectId],
    ...PRIVATE, enabled,
    queryFn: async (): Promise<Partial<LaunchContent> & { revision?: string }> => {
      const { data, error } = await supabase.rpc("commission_launch_prefill", { _tenant: tenantId, _project: projectId });
      if (error) throw error;
      const r = (data ?? {}) as Record<string, unknown>, t = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : "");
      return { ...(t("scope") ? { scope: t("scope") } : {}), ...(t("deliverables") ? { deliverables: t("deliverables") } : {}), ...(typeof r["budget_qty"] === "number" ? { budget_qty: r["budget_qty"] } : {}),
        ...(t("start") ? { start: t("start") } : {}), ...(t("finish") ? { finish: t("finish") } : {}), ...(t("revision") ? { revision: t("revision") } : {}) };
    },
  });

export interface HandoverFile { title: string; file_name: string; version_no: number }
export interface HandoverFeedback { name: string; rating: number | null; comments: string; testimonial: "yes" | "no" | "not_answered"; testimonial_text: string }
export interface HandoverLink { id: string; recipient_name: string; expires_at: string; files: HandoverFile[]; ask_feedback: boolean; status: "open" | "revoked"; opened_at: string | null; downloads: number; feedback: HandoverFeedback | null; answered_at: string | null; revoke_reason: string; created_at: string }
/** Client handover links for a project, newest first. Only the people who manage the project get them. */
export const handoversQuery = (tenantId: string, projectId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "handovers", projectId],
    ...PRIVATE, enabled,
    queryFn: async (): Promise<HandoverLink[]> => {
      const { data, error } = await supabase.from("commission_handovers").select("id, recipient_name, expires_at, files, ask_feedback, status, opened_at, downloads, feedback, answered_at, revoke_reason, created_at").eq("tenant_id", tenantId).eq("project_id", projectId).order("created_at", { ascending: false }).order("id").limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as HandoverLink[];
    },
  });
/** Makes a handover link for exactly the saved handover files. The link is returned once; only its fingerprint is stored. Nothing is sent. */
export async function createHandover(tenantId: string, projectId: string, v: { name: string; days: number; askFeedback: boolean }): Promise<{ token: string; expiresAt: string }> {
  const { data, error } = await supabase.rpc("create_commission_handover", { _tenant: tenantId, _project: projectId, _name: v.name, _days: v.days, _ask_feedback: v.askFeedback, _confirmed: true });
  if (error) throw error;
  const r = (data ?? {}) as Record<string, unknown>;
  return { token: String(r["token"] ?? ""), expiresAt: String(r["expires_at"] ?? "") };
}
export const revokeHandover = (tenantId: string, handoverId: string, reason: string) => run(supabase.rpc("revoke_commission_handover", { _tenant: tenantId, _handover: handoverId, _reason: reason }));

export interface LaunchContent { scope: string; deliverables: string; risks: string; standards: string; budget_qty: number | null; start: string; finish: string }
export interface LaunchPack { id: string; version_no: number; content: LaunchContent; issued_at: string; acks: { employee_id: string; acknowledged_at: string }[] }
/** The newest launch pack for a project with who has acknowledged it, or null. */
export const launchPackQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "launch", projectId],
    ...PRIVATE,
    queryFn: async (): Promise<LaunchPack | null> => {
      const { data, error } = await supabase.from("commission_launch_packs").select("id, version_no, content, issued_at").eq("tenant_id", tenantId).eq("project_id", projectId).order("version_no", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const acks = await supabase.from("commission_launch_acks").select("employee_id, acknowledged_at").eq("tenant_id", tenantId).eq("pack_id", data.id).order("acknowledged_at").limit(500);
      if (acks.error) throw acks.error;
      return { id: data.id, version_no: data.version_no, content: data.content as unknown as LaunchContent, issued_at: data.issued_at, acks: acks.data ?? [] };
    },
  });
export const issueLaunchPack = (tenantId: string, projectId: string, content: LaunchContent, versionNo: number) =>
  run(supabase.rpc("issue_launch_pack", { _tenant: tenantId, _project: projectId, _content: content as unknown as Json, _expected_version_no: versionNo }));
export const acknowledgeLaunchPack = (tenantId: string, packId: string) => run(supabase.rpc("acknowledge_launch_pack", { _tenant: tenantId, _pack: packId }));

export interface ProgrammeReview { id: string; record_id: string; record_version: number; checklist: Record<string, boolean>; outcome: "approved" | "returned"; note: string; self_review: boolean; reviewed_at: string }
export const programmeReviewsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "project", projectId, "programme-reviews"],
    ...PRIVATE,
    queryFn: async (): Promise<ProgrammeReview[]> => {
      const { data, error } = await supabase.from("programme_reviews").select("id, record_id, record_version, checklist, outcome, note, self_review, reviewed_at").eq("tenant_id", tenantId).eq("project_id", projectId).order("reviewed_at", { ascending: false }).order("id").limit(500);
      if (error) throw error;
      return (data ?? []) as unknown as ProgrammeReview[];
    },
  });
export const reviewProgramme = (tenantId: string, recordId: string, version: number, checklist: Record<string, boolean>, approve: boolean, note: string) =>
  run(supabase.rpc("review_programme", { _tenant: tenantId, _record: recordId, _expected_version: version, _checklist: checklist as unknown as Json, _approve: approve, _note: note }));

export interface Debrief { held_on: string; went_well: string; improve: string; lessons: string }
export interface Closeout { version: number; handover: { file_id: string; version_no: number }[]; feedback_requested_on: string | null; feedback_note: string; testimonial: "not_asked" | "consented" | "declined"; testimonial_note: string; debrief: Debrief; commercial_closed_at: string | null; archived_at: string | null }
export interface CloseoutAction { id: string; text: string; owner_employee_id: string; due_on: string | null; done_at: string | null }
export const EMPTY_CLOSEOUT: Closeout = { version: 1, handover: [], feedback_requested_on: null, feedback_note: "", testimonial: "not_asked", testimonial_note: "", debrief: { held_on: "", went_well: "", improve: "", lessons: "" }, commercial_closed_at: null, archived_at: null };
export const closeoutQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "closeout", projectId],
    ...PRIVATE,
    queryFn: async (): Promise<{ closeout: Closeout; actions: CloseoutAction[]; files: { file_id: string; version_no: number; title: string; file_name: string }[] }> => {
      const [c, a, f] = await Promise.all([
        supabase.from("commission_closeouts").select("version, handover, feedback_requested_on, feedback_note, testimonial, testimonial_note, debrief, commercial_closed_at, archived_at").eq("tenant_id", tenantId).eq("project_id", projectId).maybeSingle(),
        supabase.from("commission_actions").select("id, text, owner_employee_id, due_on, done_at").eq("tenant_id", tenantId).eq("project_id", projectId).order("created_at").order("id").limit(200),
        supabase.from("project_files").select("id, title, current_version, project_file_versions(version_no, file_name)").eq("tenant_id", tenantId).eq("project_id", projectId).order("title").order("id").limit(500),
      ]);
      if (c.error) throw c.error; if (a.error) throw a.error; if (f.error) throw f.error;
      const d = (c.data?.debrief ?? {}) as Partial<Debrief>;
      const files = (f.data ?? []).flatMap((x) => { const v = (x.project_file_versions as unknown as { version_no: number; file_name: string }[] | null)?.find((k) => k.version_no === x.current_version); return v ? [{ file_id: x.id, version_no: v.version_no, title: x.title, file_name: v.file_name }] : []; });
      return { closeout: c.data ? { ...(c.data as unknown as Closeout), debrief: { held_on: d.held_on ?? "", went_well: d.went_well ?? "", improve: d.improve ?? "", lessons: d.lessons ?? "" } } : EMPTY_CLOSEOUT, actions: a.data ?? [], files };
    },
  });
export const saveCloseout = (tenantId: string, projectId: string, version: number, c: Closeout) =>
  run(supabase.rpc("save_closeout", { _tenant: tenantId, _project: projectId, _expected_version: version, _data: { handover: c.handover, feedback_requested_on: c.feedback_requested_on ?? "", feedback_note: c.feedback_note, testimonial: c.testimonial, testimonial_note: c.testimonial_note, debrief: c.debrief } as unknown as Json }));
export const closeCommercial = (tenantId: string, projectId: string, version: number, note: string) => run(supabase.rpc("close_commercial", { _tenant: tenantId, _project: projectId, _expected_version: version, _note: note, _confirmed: true }));
export const addCloseoutAction = (tenantId: string, projectId: string, text: string, owner: string, due: string | null) => run(supabase.rpc("save_closeout_action", { _tenant: tenantId, _project: projectId, _text: text, _owner: owner, _due: due as unknown as string }));
export const setActionDone = (tenantId: string, actionId: string, done: boolean) => run(supabase.rpc("set_closeout_action_done", { _tenant: tenantId, _action: actionId, _done: done }));
export const benchmarkQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "benchmark", projectId],
    ...PRIVATE,
    queryFn: async (): Promise<{ frozen: Benchmark | null; live: Benchmark | null; commercialNote: string }> => {
      const { data, error } = await supabase.rpc("commission_benchmark_read", { _tenant: tenantId, _project: projectId });
      if (error) throw error;
      const r = (data ?? {}) as Record<string, unknown>;
      return { frozen: readBenchmark(r["frozen"]), live: readBenchmark(r["live"]), commercialNote: typeof r["commercial_note"] === "string" ? r["commercial_note"] : "" };
    },
  });
/** Archived commissions with the benchmark frozen at archive. The database returns them only to Owner/Admins with commercial access. */
export const benchmarksQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "benchmarks"],
    ...PRIVATE,
    queryFn: async (): Promise<BenchmarkEntry[]> => {
      const { data, error } = await supabase.rpc("commission_benchmarks", { _tenant: tenantId });
      if (error) throw error;
      return readBenchmarkList(data);
    },
  });
/** Variations with their reasons, and approved hours and fee against hours worked, for one project. Directors with commercial access only. */
export const deliveryQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...commissionKey(tenantId), "delivery", projectId],
    ...PRIVATE,
    queryFn: async (): Promise<Delivery> => {
      const { data, error } = await supabase.rpc("commission_delivery", { _tenant: tenantId, _project: projectId });
      if (error) throw error;
      const d = readDelivery(data);
      if (!d) throw new Error("The delivery figures couldn't be read.");
      return d;
    },
  });
/** Every stored version of every file on a project the signed-in person may read, for linking a programme's PDF, narrative and correspondence. */
export interface FileVersionOption { value: string; label: string; file_id: string; version_no: number }
export const fileVersionsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: ["tenant", tenantId, "project", projectId, "file-versions"],
    ...PRIVATE,
    queryFn: async (): Promise<FileVersionOption[]> => {
      const { data, error } = await supabase.from("project_files").select("id, title, project_file_versions(version_no, file_name)").eq("tenant_id", tenantId).eq("project_id", projectId).order("title").order("id").limit(500);
      if (error) throw error;
      return (data ?? []).flatMap((f) => ((f.project_file_versions as unknown as { version_no: number; file_name: string }[] | null) ?? []).sort((a, b) => b.version_no - a.version_no)
        .map((v) => ({ value: `${f.id}:${v.version_no}`, label: `${f.title} · ${v.file_name} · version ${v.version_no}`, file_id: f.id, version_no: v.version_no })));
    },
  });
