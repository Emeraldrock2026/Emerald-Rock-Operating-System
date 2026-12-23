import type { ServiceTemplate } from "./commission-schedule";

/**
 * Starting scope for each service code in the numbering standard: the stages normally included and the work normally left out.
 * These are general starting points to edit on each proposal, and a business can replace any of them in its own settings.
 * A key shared by two services is the same piece of work, which is how combined services avoid duplicates and find clashes.
 */
const st = (key: string, title: string, scope: string, deliverable: string) => ({ key, title, scope, deliverable });
const ex = (key: string, text: string) => ({ key, text });
const X = {
  cash: ex("cash_loading", "Cost or cash loading of the programme."), fourd: ex("4d", "4D modelling."), delay: ex("delay_analysis", "Delay analysis and entitlement advice."),
  post: ex("post_tender", "Support after the tender is submitted."), updates: ex("progress_updates", "Regular progress updates of the programme."), expert: ex("expert", "Expert witness evidence and attendance at hearings."),
  baseline: ex("baseline", "Preparing a new baseline programme."), resource: ex("resource_loading", "Resource loading and levelling of the programme."), surveys: ex("surveys", "Surveys and site investigations."),
};
export const SERVICE_TEMPLATES: Record<string, ServiceTemplate> = {
  TND: { included: [st("review", "Information review and planning strategy", "Review the tender information, key dates and constraints and agree the planning strategy with the team.", "Agreed strategy, key dates and assumptions."),
      st("tender_programme", "Tender programme", "Build a logic-linked tender programme covering design, procurement, construction and commissioning.", "Tender programme in native and PDF formats."),
      st("assurance", "Review and assurance", "Check logic and critical path, review with the team and include agreed comments.", "Reviewed programme and list of changes made."),
      st("final_issue", "Final issue", "Issue the agreed deliverables for the submission.", "Final programme and agreed supporting outputs.")],
    excluded: [X.surveys, X.cash, X.fourd, X.post] },
  PRE: { included: [st("review", "Information review and planning strategy", "Review design, procurement and contract information and agree the planning strategy.", "Agreed strategy, key dates and assumptions."),
      st("precon_programme", "Pre-construction programme", "Programme design, approvals, procurement and enabling activities up to start on site.", "Pre-construction programme in native and PDF formats."),
      st("assurance", "Review and assurance", "Check logic and critical path, review with the team and include agreed comments.", "Reviewed programme and list of changes made.")],
    excluded: [X.cash, X.fourd, X.updates] },
  BAS: { included: [st("review", "Information review and planning strategy", "Review the contract, scope and key dates and agree the planning strategy.", "Agreed strategy, key dates and assumptions."),
      st("baseline", "Baseline programme", "Build the contract baseline programme to the contract's requirements.", "Baseline programme for submission, in native and PDF formats."),
      st("assurance", "Review and assurance", "Check logic and critical path, review with the team and include agreed comments.", "Reviewed programme and list of changes made."),
      st("narrative", "Programme narrative", "Describe the basis, sequence, assumptions and risks of the programme.", "Programme narrative.")],
    excluded: [X.cash, X.fourd, X.updates, X.delay] },
  PM: { included: [st("progress_updates", "Progress updates", "Update the programme with progress for each reporting period and review the critical path.", "Updated programme each period."),
      st("reporting", "Programme reporting", "Report movement, causes and the actions needed to recover.", "Period programme report."),
      st("change_impact", "Change and event impact", "Assess the time effect of changes and events as they arise.", "Impacted programme or summary for each agreed change.")],
    excluded: [X.baseline, X.delay, X.expert, X.cash] },
  PC: { included: [st("controls_setup", "Controls set-up", "Agree the reporting calendar, measures and registers.", "Project controls plan."),
      st("progress_updates", "Progress updates", "Update the programme with progress for each reporting period and review the critical path.", "Updated programme each period."),
      st("reporting", "Programme reporting", "Report movement, causes and the actions needed to recover.", "Period programme report."),
      st("risk_change", "Risk and change registers", "Maintain time risk and change records with their owners.", "Updated registers each period.")],
    excluded: [X.baseline, X.delay, X.expert] },
  FPL: { included: [st("records_review", "Records review", "Review the programmes, records and correspondence provided.", "Schedule of the records relied on."),
      st("delay_analysis", "Delay analysis", "Analyse delay using the method agreed for the commission.", "Delay analysis with supporting programmes."),
      st("forensic_report", "Report", "Set out findings, method and limitations.", "Written report.")],
    excluded: [X.expert, X.updates, X.baseline] },
  CLM: { included: [st("records_review", "Records review", "Review the programmes, records and correspondence provided.", "Schedule of the records relied on."),
      st("delay_analysis", "Delay analysis", "Analyse delay using the method agreed for the commission.", "Delay analysis with supporting programmes."),
      st("claim_support", "Claim support", "Prepare the programme evidence and narrative supporting or responding to a claim.", "Programme narrative and exhibits.")],
    excluded: [X.expert, ex("legal", "Legal or contractual advice."), ex("quantum", "Quantum and cost assessment.")] },
  RES: { included: [st("resource_loading", "Resource loading", "Load the programme with the agreed labour and plant resources.", "Resource-loaded programme."),
      st("resource_profile", "Resource profiles", "Produce histograms and identify peaks and clashes.", "Resource histograms and commentary.")],
    excluded: [X.cash, X.baseline] },
  AUD: { included: [st("records_review", "Records review", "Review the programmes, records and correspondence provided.", "Schedule of the records relied on."),
      st("audit", "Programme audit", "Check the programme's logic, durations, calendars, constraints and critical path against good practice and the contract.", "Audit findings with priorities."),
      st("audit_report", "Audit report", "Report findings and recommendations.", "Audit report.")],
    excluded: [ex("rebuild", "Rebuilding or correcting the audited programme."), X.delay, X.expert] },
  ADV: { included: [st("advisory", "Advice", "Provide planning advice on the questions agreed for the commission.", "Written advice or attendance as agreed.")],
    excluded: [ex("rebuild", "Preparing or rebuilding programmes."), X.delay, X.expert] },
  PMO: { included: [st("controls_setup", "Controls set-up", "Agree the reporting calendar, measures and registers.", "Project controls plan."),
      st("portfolio_reporting", "Portfolio reporting", "Collect programme status across the portfolio and report movement and risk.", "Period portfolio report."),
      st("standards", "Standards and assurance", "Set and check planning standards across projects.", "Planning standards and review notes.")],
    excluded: [X.baseline, X.delay, X.updates] },
  TRN: { included: [st("training_prep", "Preparation", "Agree objectives and prepare course material for the attendees and software concerned.", "Course outline and material."),
      st("training_delivery", "Delivery", "Deliver the agreed sessions.", "Training sessions and attendance record.")],
    excluded: [ex("licences", "Software licences and equipment."), ex("accreditation", "Formal accreditation or certification.")] },
};
export const SERVICE_CODES = Object.keys(SERVICE_TEMPLATES);
/** A business's own templates win over the starting ones, service by service. */
export const serviceTemplates = (own: Record<string, ServiceTemplate>): Record<string, ServiceTemplate> => ({ ...SERVICE_TEMPLATES, ...own });
/** A key for a stage or exclusion a person adds, different from every key already in the template. */
export function templateKey(prefix: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) { const k = `own_${prefix}_${n}`; if (!taken.has(k)) return k; }
}
/** What stops a business's own templates being saved: every stage needs a title and every exclusion its text. */
export function templateProblem(own: Record<string, ServiceTemplate>): string | null {
  for (const [code, t] of Object.entries(own)) {
    if (t.included.some((s) => !s.title.trim())) return `Service template ${code}. Give every stage a title, or remove it.`;
    if (t.excluded.some((e) => !e.text.trim())) return `Service template ${code}. Describe every exclusion, or remove it.`;
  }
  return null;
}
