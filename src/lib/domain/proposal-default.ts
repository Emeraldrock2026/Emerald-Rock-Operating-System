import { STAGE0, newCommission, type CommissionContent, type MasterSettings, type ScheduleStage } from "./commission-schedule";
import { formatDateGB } from "./dates";
import type { Opportunity } from "./opportunities";
import { formatHundredths, formatPence, linePence, type ProposalContent } from "./proposals";

/**
 * Every proposal uses the fee schedule. A new draft starts with it, and a draft written before it (the guided tender steps or manual
 * fee lines) is converted when it is opened: nothing stored changes until a person checks the result and saves. Issued revisions are never touched.
 * Hours and rates are carried only where the old draft stated them; nothing is estimated. The old template's own Stage 0, payment and
 * mileage wording is not carried: set-up is the fixed two hours and the terms start from the business's current settings.
 */
export interface Defaulted { content: ProposalContent; notes: string[] }
const add = (text: string, extra: string[]) => [text.trim(), ...extra.filter((x) => x.trim())].filter(Boolean).join("\n");
const isStage0 = (label: string) => label.replace(/\s+/g, "").toLowerCase() === "stage0";

export function withSchedule(c: ProposalContent, master: MasterSettings, o: Pick<Opportunity, "delivery_start" | "delivery_end">, fresh: boolean): Defaulted {
  if (c.commission) return { content: c, notes: [] };
  const d = master.defaults;
  const base = newCommission(master, { commencement: c.tender?.commencement || o.delivery_start, completion: c.tender?.completion || o.delivery_end });
  if (fresh) return { content: { ...c, programme: "", lines: [], vat: d.vat, valid_days: d.valid_days, commission: base }, notes: [] };
  const notes: string[] = [];
  const { tender: t, ...rest } = c;
  let m: CommissionContent = base, out: ProposalContent = { ...rest };
  if (t) {
    const used = t.stages.filter((s) => s.included);
    const stages: ScheduleStage[] = used.filter((s) => !isStage0(s.label)).map((s) => ({ label: s.label.slice(0, 20), title: s.title, scope: add(s.objective, [s.actions]).slice(0, 3000), deliverable: s.deliverables.slice(0, 2000), grade: s.resource, qty: s.qty, rate: s.rate }));
    const old0 = used.find((s) => isStage0(s.label)), hours = used.reduce((a, s) => a + s.qty, 0);
    m = { ...base, mode: stages.some((s) => s.qty > 0) ? "detailed" : "simple", stages, total_qty: Math.max(STAGE0.qty, hours), rate: old0?.rate || stages.find((s) => s.rate > 0)?.rate || 0,
      client: { ...base.client, timesheet_approver: t.timesheet_contact, accounts_contact: t.invoice_contact }, contract: { ...base.contract, form: t.form_of_contract } };
    const facts = [t.procurement_route && `Procurement route: ${t.procurement_route}`, t.end_client && `End client: ${t.end_client}`, t.return_date && `Tender return: ${formatDateGB(t.return_date)}${t.return_time ? ` at ${t.return_time}` : ""}`,
      t.facilities && `Facilities: ${t.facilities}`, t.insurance && `Insurance: ${t.insurance}`, t.timeline && `Timeline: ${t.timeline}`, t.fee_note].filter((x): x is string => !!x);
    out = { ...out, scope: add([t.introduction, t.project_summary].filter(Boolean).join("\n\n"), []).slice(0, 6000), deliverables: add("", t.extras.filter((x) => x.included).map((x) => x.text)),
      assumptions: add("", [...facts, ...t.key_reviews.split("\n"), ...t.client_info.filter((x) => x.included).map((x) => `Client to provide: ${x.text}`)]).slice(0, 4000),
      exclusions: add("", t.exclusions.filter((x) => x.included).map((x) => x.text)).slice(0, 4000), terms: "" };
    notes.push("This draft used the earlier tender planning steps. Its stages, dates, project summary, client information and exclusions have been moved into the fee schedule and the lists below.");
    if (old0) notes.push(`Its own Stage 0 (${formatHundredths(old0.qty)} h) is replaced by the fixed two-hour set-up. The total hours are kept at ${formatHundredths(m.total_qty)}, so check how the delivery hours are split.`);
    notes.push("Its hours of work, disbursements and payment wording is not carried over. The commercial terms now start from the current settings; check the invoicing schedule and mileage.");
    if (t.agreement.trim()) notes.push("Agreement text typed into the old template is not carried over. Include the stored consultancy agreement in the schedule instead.");
  } else {
    const time = c.lines.filter((l) => l.kind === "time"), hours = time.reduce((a, l) => a + (l.kind === "time" ? l.qty : 0), 0);
    const rates = new Set(time.map((l) => (l.kind === "time" ? l.rate : 0)));
    m = { ...base, total_qty: Math.max(STAGE0.qty, hours), rate: rates.size === 1 ? [...rates][0]! : 0 };
    if (c.lines.length) notes.push(`This draft used manual fee lines, which are replaced by the fee schedule. They were: ${c.lines.map((l) => `${l.description || "(no description)"} ${formatPence(linePence(l))}`).join("; ")}. Enter the total hours and agreed rate; fixed amounts are not carried over.`);
    else notes.push("This draft was written before the fee schedule. Enter the total hours and agreed rate.");
    if (c.terms.trim()) notes.push("The typed terms are kept and still printed. Check they agree with the commercial terms in the schedule.");
  }
  return { content: { ...out, lines: [], commission: m }, notes };
}
