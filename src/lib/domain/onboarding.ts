import { z } from "zod";
import { formatDateGB, isDateOnly } from "./dates";
import { SECTORS, SERVICES, codeLabel, isSector, isService } from "./project-numbering";

/**
 * Client onboarding (ERSF01). A commercial user invites a person by name, company and email; the person fills in the form
 * through a long random link that works once, expires and can be withdrawn. What they send is held apart from real clients,
 * contacts and opportunities until someone reviews and approves it. The same rules check the form in the browser and on the server.
 */
export const ONBOARD_TOKEN = /^[0-9a-f]{64}$/;
export const ONBOARD_DAYS = 14;
export const DEFAULT_TERMS_DAYS = 14;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type OnboardingKind = "prospect" | "commission" | "update";
export const KIND_LABEL: Record<OnboardingKind, string> = { prospect: "New prospect", commission: "Existing client, new commission", update: "Existing client, details update" };
export const isKind = (v: unknown): v is OnboardingKind => v === "prospect" || v === "commission" || v === "update";
export type StoredStatus = "invited" | "submitted" | "corrections" | "approved" | "revoked";
export type OnboardingStatus = StoredStatus | "expired";
export const STATUS_LABEL: Record<OnboardingStatus, string> = {
  invited: "Waiting for the client", submitted: "Submitted, to review", corrections: "Corrections requested", approved: "Approved", revoked: "Withdrawn", expired: "Link expired",
};
/** A link past its date is expired, whatever the stored status says, while the form is still with the client. */
export function onboardingStatus(status: StoredStatus, expiresAt: string | null, now: Date = new Date()): OnboardingStatus {
  return (status === "invited" || status === "corrections") && (!expiresAt || Date.parse(expiresAt) <= now.getTime()) ? "expired" : status;
}
export const onboardingLink = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/onboarding/${token}`;

export const CONTACT_ROLES = [
  { key: "primary", label: "Primary / project contact" }, { key: "commercial", label: "Commercial contact" }, { key: "signer", label: "Authorised signatory" },
  { key: "timesheet_approver", label: "Timesheet approver" }, { key: "invoice_approver", label: "Invoice approver" }, { key: "accounts", label: "Accounts payable" },
  { key: "payment_escalation", label: "Payment escalation" },
] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number]["key"];
const ROLE_KEYS = CONTACT_ROLES.map((r) => r.key) as [ContactRole, ...ContactRole[]];
export const roleLabel = (k: string) => CONTACT_ROLES.find((r) => r.key === k)?.label ?? k;

export const PO_OPTIONS = [{ key: "yes", label: "Yes, a purchase order is required" }, { key: "pending", label: "Required, but not raised yet" }, { key: "no", label: "No purchase order is needed" }] as const;
export const TERMS_OPTIONS = [{ key: "erc", label: "The consultancy's standard terms" }, { key: "client", label: "Our own terms (we will send them)" }, { key: "discuss", label: "To be discussed" }] as const;

const text = (max: number) => z.string().trim().max(max, `Keep this to ${max.toLocaleString("en-GB")} characters.`).default("");
const date = z.string().trim().refine((v) => v === "" || isDateOnly(v), "Enter a date.").default("");
const flag = z.boolean().default(false);

const entity = z.object({
  invoiced_name: z.string().trim().min(1, "Enter the registered name of the company to be invoiced.").max(200), trading_name: text(200), parent_company: text(200), company_number: text(40),
  registered_address: text(1000), trading_same: z.boolean().default(true), trading_address: text(1000), vat_number: text(40), supplier_ref: text(80), website: text(300),
}).strict();
const contact = z.object({
  roles: z.array(z.enum(ROLE_KEYS)).max(ROLE_KEYS.length).default([]), name: z.string().trim().min(1, "Enter this person's name.").max(200), role: text(120),
  email: z.string().trim().toLowerCase().max(254).regex(EMAIL, "Enter a complete email address, such as name@company.co.uk."), phone: text(60),
}).strict();
const project = z.object({
  name: text(200), client_ref: text(80), location: text(300), postcode: text(12), description: text(2000), end_client: text(200), main_contractor: text(200),
  sector: z.string().refine((v) => v === "" || isSector(v), "Choose a sector from the list.").default(""), value: text(80), stage: text(120), contract_form: text(200), contract_option: text(200),
  start_date: date, start_tbc: flag, finish_date: date, finish_tbc: flag, tender_deadline: date, software: text(300),
  services: z.array(z.string().refine(isService)).max(SERVICES.length).default([]), scope_request: text(2000), deliverables: text(2000), milestones: text(2000),
  resources: text(1000), site: text(1000), reporting: text(1000),
}).strict();
const commercial = z.object({
  po_required: z.enum(["", "yes", "pending", "no"]).default(""), po_number: text(80), po_due: date, po_on_invoices: z.boolean().default(true),
  payment_terms_days: z.number().int("Enter whole days.").min(0, "Enter 0 days or more.").max(120, "Enter 120 days or fewer.").default(DEFAULT_TERMS_DAYS),
  invoice_frequency: text(200), invoice_cutoff: text(200), invoice_portal: text(300), invoice_emails: text(600), timesheet_evidence: text(600), expenses_evidence: text(600),
  special_instructions: text(2000), supplier_setup: text(1000), terms: z.enum(["", "erc", "client", "discuss"]).default(""), terms_note: text(1000),
}).strict();
const declaration = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(120), role: z.string().trim().min(2, "Enter your role.").max(120), date,
  accurate: z.boolean().refine((v) => v, "Confirm that the information is accurate."), authorised: z.boolean().refine((v) => v, "Confirm that you are authorised to provide it."),
  privacy: z.boolean().refine((v) => v, "Confirm that you have read the privacy statement."),
}).strict();
export const onboardingSchema = z.object({ entity, contacts: z.array(contact).min(1, "Add at least one contact.").max(12, "Add up to 12 contacts."), project, commercial, declaration }).strict();
export type OnboardingForm = z.infer<typeof onboardingSchema>;
export type OnboardingContact = OnboardingForm["contacts"][number];
/** The form while it is being filled in: the three confirmations can still be unticked. */
export type OnboardingDraft = Omit<OnboardingForm, "declaration"> & { declaration: Omit<OnboardingForm["declaration"], "accurate" | "authorised" | "privacy"> & { accurate: boolean; authorised: boolean; privacy: boolean } };

export const emptyContact = (): OnboardingContact => ({ roles: [], name: "", role: "", email: "", phone: "" });
/** A blank form. Only what the inviter typed (name, company, email) is filled in; nothing comes from the business's own records. */
export function emptyOnboarding(invite: { name: string; company: string; email: string }): OnboardingDraft {
  return {
    entity: { invoiced_name: invite.company, trading_name: "", parent_company: "", company_number: "", registered_address: "", trading_same: true, trading_address: "", vat_number: "", supplier_ref: "", website: "" },
    contacts: [{ roles: ["primary"], name: invite.name, role: "", email: invite.email, phone: "" }],
    project: { name: "", client_ref: "", location: "", postcode: "", description: "", end_client: "", main_contractor: "", sector: "", value: "", stage: "", contract_form: "", contract_option: "",
      start_date: "", start_tbc: false, finish_date: "", finish_tbc: false, tender_deadline: "", software: "", services: [], scope_request: "", deliverables: "", milestones: "", resources: "", site: "", reporting: "" },
    commercial: { po_required: "", po_number: "", po_due: "", po_on_invoices: true, payment_terms_days: DEFAULT_TERMS_DAYS, invoice_frequency: "", invoice_cutoff: "", invoice_portal: "", invoice_emails: "",
      timesheet_evidence: "", expenses_evidence: "", special_instructions: "", supplier_setup: "", terms: "", terms_note: "" },
    declaration: { name: invite.name, role: "", date: "", accurate: false, authorised: false, privacy: false },
  };
}
export const splitEmails = (raw: string) => raw.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);

export type OnboardingCheck = { ok: true; value: OnboardingForm } | { ok: false; errors: Record<string, string> };
/** Checks a whole form. Errors are keyed by where they are, e.g. "entity.invoiced_name" or "contacts.1.email". */
export function checkOnboarding(kind: OnboardingKind, raw: unknown): OnboardingCheck {
  const parsed = onboardingSchema.safeParse(raw);
  const errors: Record<string, string> = {};
  if (!parsed.success) {
    for (const i of parsed.error.issues) { const k = i.path.join("."); if (!errors[k]) errors[k] = i.code === "unrecognized_keys" ? "This form has changed. Refresh the page and try again." : i.message; }
  }
  // The rules that span several answers run even when a single answer is wrong, so everything missing is shown at once.
  const v = (parsed.success ? parsed.data : raw && typeof raw === "object" ? raw : {}) as Loose;
  const add = (k: string, m: string) => { if (!errors[k]) errors[k] = m; };
  const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  const contacts = Array.isArray(v.contacts) ? v.contacts : [];
  const e = v.entity ?? {}, p = v.project ?? {}, c = v.commercial ?? {};
  if (contacts.length && !contacts.some((k) => Array.isArray(k?.roles) && k.roles.includes("primary"))) add("contacts", "Mark one person as the primary / project contact.");
  if (e["trading_same"] === false && !s(e["trading_address"])) add("entity.trading_address", "Enter the trading address, or tick that it is the same as the registered address.");
  for (const m of splitEmails(s(c["invoice_emails"]))) if (!EMAIL.test(m)) add("commercial.invoice_emails", `"${m}" is not a complete email address.`);
  if (s(p["start_date"]) && s(p["finish_date"]) && !p["start_tbc"] && !p["finish_tbc"] && s(p["finish_date"]) < s(p["start_date"])) add("project.finish_date", "The finish date can't be before the start date.");
  if (kind !== "update") {
    if (!s(p["name"])) add("project.name", "Enter the project name.");
    if (!s(c["po_required"])) add("commercial.po_required", "Say whether a purchase order is required.");
  }
  // A purchase order that is required but not yet raised is allowed: it is chased before work starts, not here.
  if (c["po_required"] === "yes" && !s(c["po_number"])) add("commercial.po_number", "Enter the purchase order number, or choose \"Required, but not raised yet\".");
  return parsed.success && Object.keys(errors).length === 0 ? { ok: true, value: parsed.data } : { ok: false, errors };
}
type Loose = { entity?: Record<string, unknown>; contacts?: ({ roles?: unknown[] } | null)[]; project?: Record<string, unknown>; commercial?: Record<string, unknown> };

export interface FieldDef { key: string; label: string; type?: "text" | "area" | "date" | "tel"; hint?: string; wide?: boolean }
export const ENTITY_FIELDS: FieldDef[] = [
  { key: "invoiced_name", label: "Registered name of the company to be invoiced", wide: true }, { key: "trading_name", label: "Trading name (if different)" }, { key: "parent_company", label: "Parent company (if any)" },
  { key: "company_number", label: "Company registration number" }, { key: "vat_number", label: "VAT registration number" }, { key: "registered_address", label: "Registered address", type: "area", wide: true },
  { key: "trading_address", label: "Trading address", type: "area", wide: true }, { key: "supplier_ref", label: "Your supplier reference for us (if you have one)" }, { key: "website", label: "Website" },
];
export const PROJECT_FIELDS: FieldDef[] = [
  { key: "name", label: "Project name", wide: true }, { key: "client_ref", label: "Your project reference" }, { key: "location", label: "Project location" }, { key: "postcode", label: "Postcode" },
  { key: "description", label: "Project description", type: "area", wide: true }, { key: "end_client", label: "End client" }, { key: "main_contractor", label: "Main contractor" },
  { key: "value", label: "Approximate project value" }, { key: "stage", label: "Current project stage" }, { key: "contract_form", label: "Form of contract" }, { key: "contract_option", label: "Contract option" },
  { key: "tender_deadline", label: "Tender deadline (if tendering)", type: "date" }, { key: "software", label: "Planning software and version required" },
  { key: "scope_request", label: "What you would like us to do", type: "area", wide: true }, { key: "deliverables", label: "Deliverables expected", type: "area", wide: true },
  { key: "milestones", label: "Key dates and milestones", type: "area", wide: true }, { key: "resources", label: "Resource needs (people, days a week)", type: "area", wide: true },
  { key: "site", label: "Site attendance and access requirements", type: "area", wide: true }, { key: "reporting", label: "Reporting requirements", type: "area", wide: true },
];
export const COMMERCIAL_FIELDS: FieldDef[] = [
  { key: "invoice_frequency", label: "Invoice frequency" }, { key: "invoice_cutoff", label: "Invoice cut-off date" }, { key: "invoice_portal", label: "Invoice portal (if you use one)" },
  { key: "invoice_emails", label: "Email addresses for invoices", hint: "Separate several addresses with commas." },
  { key: "timesheet_evidence", label: "Timesheet evidence needed with invoices", type: "area", wide: true }, { key: "expenses_evidence", label: "Expenses evidence needed with invoices", type: "area", wide: true },
  { key: "special_instructions", label: "Special invoicing instructions", type: "area", wide: true }, { key: "supplier_setup", label: "Supplier set-up we need to complete", type: "area", wide: true },
];

export interface Section { title: string; rows: [string, string][] }
const day = (d: string) => (isDateOnly(d) ? formatDateGB(d) : "");
const yes = (b: boolean) => (b ? "Yes" : "No");
const rows = (defs: FieldDef[], o: Record<string, unknown>, skip: string[] = []): [string, string][] =>
  defs.filter((d) => !skip.includes(d.key)).map((d) => [d.label, d.type === "date" ? day(String(o[d.key] ?? "")) : String(o[d.key] ?? "")]);
/** The submitted form as titled sections of label and answer, in the form's own order. Used by the review screen and the PDF, so both always show the same thing. */
export function formSections(kind: OnboardingKind, f: OnboardingForm): Section[] {
  const p = f.project, c = f.commercial, d = f.declaration;
  const out: Section[] = [{ title: "Company to be invoiced", rows: [...rows(ENTITY_FIELDS, f.entity, f.entity.trading_same ? ["trading_address"] : []), ...(f.entity.trading_same ? [["Trading address", "Same as the registered address"] as [string, string]] : [])] }];
  out.push({ title: "Contacts", rows: f.contacts.map((k) => [k.roles.map(roleLabel).join(", ") || "Contact", [k.name, k.role, k.email, k.phone].filter(Boolean).join(" · ")]) });
  if (kind !== "update" || p.name) {
    out.push({ title: "Project", rows: [...rows(PROJECT_FIELDS, p).slice(0, 7), ["Sector", codeLabel(SECTORS, p.sector) ?? ""], ...rows(PROJECT_FIELDS, p).slice(7, 11),
      ["Start date", p.start_tbc ? "To be confirmed" : day(p.start_date)], ["Finish date", p.finish_tbc ? "To be confirmed" : day(p.finish_date)], ...rows(PROJECT_FIELDS, p).slice(11, 13),
      ["Services requested", p.services.map((s) => codeLabel(SERVICES, s) ?? s).join(", ")], ...rows(PROJECT_FIELDS, p).slice(13)] });
  }
  out.push({ title: "Purchase order, invoicing and terms", rows: [
    ["Purchase order", PO_OPTIONS.find((o) => o.key === c.po_required)?.label ?? ""], ["Purchase order number", c.po_number], ["Purchase order expected by", day(c.po_due)],
    ["Quote the purchase order on invoices", yes(c.po_on_invoices)], ["Proposed payment terms", `${c.payment_terms_days} days`], ...rows(COMMERCIAL_FIELDS, c),
    ["Terms and conditions", TERMS_OPTIONS.find((o) => o.key === c.terms)?.label ?? ""], ["Notes on terms", c.terms_note]] });
  out.push({ title: "Declaration", rows: [["Name", d.name], ["Role", d.role], ["Date", day(d.date)], ["The information is accurate", yes(d.accurate)], ["Authorised to provide it", yes(d.authorised)], ["Privacy statement read", yes(d.privacy)]] });
  return out.map((s) => ({ title: s.title, rows: s.rows.filter(([, v]) => v !== "") }));
}

export const PROFILE_FIELDS = [
  { key: "legal_name", label: "Registered name" }, { key: "registration_number", label: "Company number" }, { key: "registered_address", label: "Registered address" },
  { key: "correspondence_address", label: "Trading address" }, { key: "website", label: "Website" }, { key: "vat_number", label: "VAT number" },
] as const;
export type ProfileKey = (typeof PROFILE_FIELDS)[number]["key"];
/** The client-profile details a form carries. Mirrors approve_client_onboarding in the database. */
export function profileFromForm(e: OnboardingForm["entity"]): Partial<Record<ProfileKey, string>> {
  const all: Record<ProfileKey, string> = { legal_name: e.invoiced_name, registration_number: e.company_number, registered_address: e.registered_address,
    correspondence_address: e.trading_same ? e.registered_address : e.trading_address, website: e.website, vat_number: e.vat_number };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v.trim() !== "")) as Partial<Record<ProfileKey, string>>;
}
export interface ProfileDifference { key: ProfileKey; label: string; submitted: string; current: string }
/** Details on the form that differ from what is saved for the client. Nothing is changed unless the reviewer ticks it. */
export function profileDifferences(e: OnboardingForm["entity"], current: Record<string, unknown>): ProfileDifference[] {
  const sub = profileFromForm(e);
  return PROFILE_FIELDS.flatMap((f) => {
    const s = sub[f.key], cur = typeof current[f.key] === "string" ? (current[f.key] as string) : "";
    return s !== undefined && s.trim() !== cur.trim() ? [{ key: f.key, label: f.label, submitted: s, current: cur }] : [];
  });
}

/** A draft in the person's own email program. Nothing is sent by the app. */
export function emailDraft(v: { to: string; name: string; business: string; link: string; expiresOn: string }): string {
  const first = v.name.trim().split(/\s+/)[0] ?? "";
  const body = `Dear ${first},\n\nSo that we can set you up correctly, please complete our client onboarding form using your personal link:\n\n${v.link}\n\nThe link works once and expires on ${v.expiresOn}. Please do not forward it.\n\nKind regards,\n${v.business}`;
  return `mailto:${encodeURIComponent(v.to)}?subject=${encodeURIComponent(`${v.business} – client onboarding form`)}&body=${encodeURIComponent(body)}`;
}
