import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/read-all-pages";
import { isKind, onboardingSchema, type OnboardingForm, type OnboardingKind, type StoredStatus } from "@/lib/domain/onboarding";
import { bdKey } from "@/lib/opportunities-data";

/**
 * Client onboarding, for people who can use Opportunities. The database refuses everyone else, keeps each link's secret to itself
 * and changes nothing except through its checked actions.
 */
export const onboardingKey = (tenantId: string) => [...bdKey(tenantId), "onboarding"] as const;
const PRIVATE = { staleTime: 0, gcTime: 0 } as const;
type Obj = Record<string, unknown>;
const STATUSES: StoredStatus[] = ["invited", "submitted", "corrections", "approved", "revoked"];

export interface Onboarding {
  id: string; kind: OnboardingKind; client_id: string | null; invitee_name: string; invitee_company: string; invitee_email: string; expires_at: string | null; status: StoredStatus;
  form: OnboardingForm | null; submission_no: number; submitted_at: string | null; correction_note: string; revoke_reason: string; result_client_id: string | null; result_opportunity_id: string | null;
  approved_at: string | null; created_at: string; version: number;
  /** The enquiry this form was sent from, when it was started on an enquiry. */ for_opportunity_id: string | null;
}
const COLS = "id, kind, client_id, invitee_name, invitee_company, invitee_email, expires_at, status, submission, submission_no, submitted_at, correction_note, revoke_reason, result_client_id, result_opportunity_id, approved_at, created_at, version, for_opportunity_id";
export const onboardingsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...onboardingKey(tenantId), "list"],
    ...PRIVATE,
    queryFn: async (): Promise<Onboarding[]> => {
      const rows = await readAllPages((a, b) => supabase.from("client_onboardings").select(COLS).eq("tenant_id", tenantId).order("created_at", { ascending: false }).order("id").range(a, b));
      return rows.map(({ submission, ...r }) => {
        const parsed = submission ? onboardingSchema.safeParse(submission) : null;
        return { ...r, kind: isKind(r.kind) ? r.kind : "prospect", status: STATUSES.find((s) => s === r.status) ?? "revoked", form: parsed?.success ? parsed.data : null };
      });
    },
  });

export interface ClientLite { id: string; name: string; active: boolean; verified: boolean; profile: Obj }
export const onboardingClientsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: [...onboardingKey(tenantId), "clients"],
    ...PRIVATE,
    queryFn: async (): Promise<ClientLite[]> => (await readAllPages((a, b) => supabase.from("clients").select("id, name, active, verified_at, profile").eq("tenant_id", tenantId).order("name").order("id").range(a, b)))
      .map((c) => ({ id: c.id, name: c.name, active: c.active, verified: c.verified_at !== null, profile: (c.profile && typeof c.profile === "object" && !Array.isArray(c.profile) ? c.profile : {}) as Obj })),
  });

export interface Match { id: string; name: string; active: boolean; verified: boolean; reasons: string[] }
export const MATCH_REASON: Record<string, string> = { name: "same name", company_number: "same company number", vat_number: "same VAT number", email: "a contact with the same email" };
export const matchesQuery = (tenantId: string, onboardingId: string) =>
  queryOptions({
    queryKey: [...onboardingKey(tenantId), "matches", onboardingId],
    ...PRIVATE,
    queryFn: async (): Promise<Match[]> => {
      const { data, error } = await supabase.rpc("client_onboarding_matches", { _tenant: tenantId, _onboarding: onboardingId });
      if (error) throw error;
      return (Array.isArray(data) ? (data as Obj[]) : []).map((m) => ({ id: String(m["id"]), name: String(m["name"]), active: m["active"] === true, verified: m["verified"] === true,
        reasons: Array.isArray(m["reasons"]) ? (m["reasons"] as unknown[]).map(String) : [] }));
    },
  });

export interface OnboardingEvent { id: string; action: string; occurred_at: string; detail: Obj }
export const EVENT_LABEL: Record<string, string> = { created: "Invitation created", link_issued: "New link made", submitted: "Form submitted by the client", corrections: "Corrections requested", revoked: "Withdrawn", approved: "Approved" };
export const onboardingEventsQuery = (tenantId: string, onboardingId: string) =>
  queryOptions({
    queryKey: [...onboardingKey(tenantId), "events", onboardingId],
    ...PRIVATE,
    queryFn: async (): Promise<OnboardingEvent[]> => {
      const { data, error } = await supabase.from("client_onboarding_events").select("id, action, occurred_at, detail").eq("tenant_id", tenantId).eq("onboarding_id", onboardingId).order("occurred_at").order("id").limit(200);
      if (error) throw error;
      return (data ?? []).map((e) => ({ ...e, detail: (e.detail && typeof e.detail === "object" && !Array.isArray(e.detail) ? e.detail : {}) as Obj }));
    },
  });

/** A link's secret is returned once, when it is made. It is not stored anywhere readable, so it cannot be shown again. */
export interface IssuedLink { id: string; token: string; expiresAt: string }
const issued = (data: unknown): IssuedLink => { const d = (data ?? {}) as Obj; return { id: String(d["id"]), token: String(d["token"]), expiresAt: String(d["expires_at"]) }; };
export async function createOnboarding(tenantId: string, v: { kind: OnboardingKind; clientId: string | null; name: string; company: string; email: string; days: number }): Promise<IssuedLink> {
  const { data, error } = await supabase.rpc("create_client_onboarding", { _tenant: tenantId, _kind: v.kind, ...(v.clientId ? { _client: v.clientId } : {}), _name: v.name, _company: v.company, _email: v.email, _days: v.days } as never);
  if (error) throw error;
  return issued(data);
}
/** Starts onboarding from one enquiry: the form is tied to that enquiry and its client, and approving it links back there. */
export async function createEnquiryOnboarding(tenantId: string, opportunityId: string, v: { name: string; company: string; email: string; days: number }): Promise<IssuedLink> {
  const { data, error } = await supabase.rpc("create_enquiry_onboarding", { _tenant: tenantId, _opportunity: opportunityId, _name: v.name, _company: v.company, _email: v.email, _days: v.days });
  if (error) throw error;
  return issued(data);
}
export async function issueOnboardingLink(tenantId: string, id: string, days: number): Promise<IssuedLink> {
  const { data, error } = await supabase.rpc("issue_onboarding_link", { _tenant: tenantId, _onboarding: id, _days: days });
  if (error) throw error;
  return issued(data);
}
export async function revokeOnboarding(tenantId: string, id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("revoke_client_onboarding", { _tenant: tenantId, _onboarding: id, _reason: reason });
  if (error) throw error;
}
export async function returnOnboarding(tenantId: string, id: string, version: number, note: string, days: number): Promise<IssuedLink> {
  const { data, error } = await supabase.rpc("return_client_onboarding", { _tenant: tenantId, _onboarding: id, _expected_version: version, _note: note, _days: days });
  if (error) throw error;
  return issued(data);
}
export interface Decision { client_id?: string; client_name?: string; accept_duplicates?: boolean; apply_fields?: string[]; create_opportunity: boolean; opportunity_title?: string; /** Link the form to an enquiry that already exists instead of creating one. */ link_opportunity_id?: string; /** The reviewer says this is new work although the client has an open enquiry. */ accept_duplicate_enquiry?: boolean;
  /** On the numbering standard the new enquiry takes its official reference in the same step. */ sector?: string; service?: string; number_id?: string }
export interface ApprovalResult { linked: boolean; clientId: string; clientCreated: boolean; opportunityId: string | null; reference: string | null; contactsAdded: number; contactsExisting: number }
export async function approveOnboarding(tenantId: string, id: string, version: number, decision: Decision): Promise<ApprovalResult> {
  const { data, error } = await supabase.rpc("approve_client_onboarding", { _tenant: tenantId, _onboarding: id, _expected_version: version, _decision: decision as never, _confirmed: true });
  if (error) throw error;
  const d = (data ?? {}) as Obj;
  return { linked: d["linked"] === true, clientId: String(d["client_id"]), clientCreated: d["client_created"] === true, opportunityId: typeof d["opportunity_id"] === "string" ? d["opportunity_id"] : null, reference: typeof d["reference"] === "string" ? d["reference"] : null,
    contactsAdded: Number(d["contacts_added"] ?? 0), contactsExisting: Number(d["contacts_existing"] ?? 0) };
}
