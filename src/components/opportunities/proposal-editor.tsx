import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, ExternalLink, FileText, ListChecks, Plus, Trash2 } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { FormDialog, TextField } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { BRANDING_BUCKET } from "@/lib/branding";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp, isDateOnly, todayIn } from "@/lib/domain/dates";
import { isOpenStage, type Opportunity } from "@/lib/domain/opportunities";
import { buildSnapshot, checkForm, DEFAULT_VALID_DAYS, finaliseProblems, formatPence, lineForms, printedText, KIND_LABEL, linePence, MAX_LINES, prefill, proposalFileName, proposalTotals, revisionCode, sameDocument, TEXT_LIMITS, toForm,
  totalLabel, validUntil, VAT_LABEL, vatStatement, type FormErrors, type LineForm, type ProposalContent, type ProposalForm, type ProposalKind, type VatMode } from "@/lib/domain/proposals";
import { checkTender, newTender, stepOfError, STEPS, TENDER_TEMPLATE, tenderLines, tenderProblems, tenderToForm, type TenderProblem } from "@/lib/domain/tender-template";
import { buildProposalPdf, sha256OfBytes, type ProposalBrand } from "@/lib/proposal-pdf";
import { finaliseProposal, revisionDownloadUrl, saveProposalDraft, type ProposalDraft, type ProposalRevision } from "@/lib/proposals-data";
import { AreaField, CHECK_FORM, SelectField, SELECT, StageBadge } from "./parts";
import { TenderSteps } from "./tender-steps";
import { ScheduleEditor } from "@/components/commission/schedule-editor";
import { agreementQuery, commissionStateQuery, masterQuery, onboardingSnapshotQuery } from "@/lib/commission-data";
import { commissionLines, newCommission, prefillFromOnboarding, type CommissionContent } from "@/lib/domain/commission-schedule";

const CARD = "rounded-lg border border-border bg-card p-4 sm:p-5";
const H2 = "font-display text-lg font-bold text-foreground";
const newKey = () => crypto.randomUUID();

interface Props {
  tenantId: string; opportunity: Opportunity; clientName: string; contactName: string; author: { name: string; role: string };
  people: { user_id: string | null; full_name: string }[]; standard: boolean; templates: string[]; draft: ProposalDraft | null; revisions: ProposalRevision[];
  tenant: { businessName: string; colour: string; logoPath: string | null; logoDarkPath: string | null; timezone: string };
}
interface Preview { url: string; pages: number; fileName: string }

/** Loads the business logo for the document. An SVG can't be placed in a PDF, so the business name is used instead. */
export async function loadBrand(t: Pick<Props["tenant"], "colour" | "logoPath" | "logoDarkPath">): Promise<ProposalBrand> {
  for (const [path, onDark] of [[t.logoDarkPath, true], [t.logoPath, false]] as const) {
    if (!path || !/\.(png|jpe?g)$/i.test(path)) continue;
    const dl = await supabase.storage.from(BRANDING_BUCKET).download(path);
    if (dl.data) return { colour: t.colour, logo: { bytes: await dl.data.arrayBuffer(), mime: /\.png$/i.test(path) ? "image/png" : "image/jpeg", onDark } };
  }
  return { colour: t.colour, logo: null };
}

export function ProposalEditor({ tenantId, opportunity: o, clientName, contactName, author, people, standard, templates, draft, revisions, tenant }: Props) {
  const queryClient = useQueryClient();
  const today = todayIn(tenant.timezone);
  const open = isOpenStage(o.stage);
  const formOf = (d: ProposalDraft | null) => toForm(d?.content ?? prefill(o, { attention: contactName, authorName: author.name, authorRole: author.role, today }), newKey);
  const initial = useMemo(() => formOf(draft), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState<ProposalForm>(initial);
  // What this form was started from. A newer saved draft never replaces typed text by itself: see `behind`.
  const [base, setBase] = useState<{ version: number | null; form: ProposalForm }>({ version: draft?.version ?? null, form: initial });
  const [step, setStep] = useState(draft?.step ?? 0);
  const [errors, setErrors] = useState<FormErrors>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [finalising, setFinalising] = useState(false);
  const [templateAsk, setTemplateAsk] = useState<"use" | "leave" | null>(null);
  const dirty = base.version === null || JSON.stringify(form) !== JSON.stringify(base.form);
  const serverVersion = draft?.version ?? null;
  // Someone else saved a newer draft than the one this form started from. This person's own save moves `base` on instead.
  const behind = (serverVersion ?? 0) > (base.version ?? 0);
  const loadLatest = () => { const f = formOf(draft); setForm(f); setBase({ version: serverVersion, form: f }); setStep(draft?.step ?? 0); setErrors({}); };
  // Take a newer saved draft only when nothing is typed. Otherwise keep the text and say so.
  useEffect(() => { if (behind && !dirty) loadLatest(); }, [serverVersion, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = draft !== null && !dirty && draft.version === base.version ? draft : null;
  const set = <K extends keyof ProposalForm>(k: K) => (v: ProposalForm[K]) => setForm((p) => ({ ...p, [k]: v }));
  const setLine = (i: number, patch: Partial<LineForm>) => setForm((p) => ({ ...p, lines: p.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) }));

  // Master commercial settings, this business's agreement text and the onboarding form linked to the commission. Editing the proposal never changes them.
  const master = useQuery(masterQuery(tenantId));
  const agreement = useQuery(agreementQuery(tenantId));
  const workflow = useQuery(commissionStateQuery(tenantId, { opportunityId: o.id }));
  const onboarding = useQuery(onboardingSnapshotQuery(tenantId, workflow.data?.onboarding_id ?? null));
  const setCommission = (commission: CommissionContent | null) => setForm((p) => ({ ...p, commission }));
  const useSchedule = () => { if (!master.data) return; const d = master.data.settings.defaults;
    setForm((p) => ({ ...p, commission: newCommission(master.data.settings), vat: p.lines.length ? p.vat : d.vat, valid_days: p.lines.length ? p.valid_days : String(d.valid_days) })); };
  const fillFromOnboarding = () => {
    const f = prefillFromOnboarding(onboarding.data);
    setForm((p) => { if (!p.commission) return p; const m = p.commission; const client = { ...m.client };
      for (const k of Object.keys(client) as (keyof typeof client)[]) if (f[k]) client[k] = f[k]!;
      return { ...p, attention: p.attention || f.attention || "", commission: { ...m, client, services: m.services.length ? m.services : f.services ?? [],
        contract: { ...m.contract, form: m.contract.form || f.contract_form || "", options: m.contract.options || f.contract_options || "" } } }; });
    toast.success("Filled from the onboarding form. Check each box before saving.");
  };
  const addExclusions = (lines: string[]) => setForm((p) => { const have = new Set(p.exclusions.split("\n").map((x) => x.trim())); const extra = lines.filter((l) => !have.has(l));
    return extra.length ? { ...p, exclusions: [p.exclusions.trim(), ...extra].filter(Boolean).join("\n") } : p; });

  const checked = checkForm(form);
  const live: ProposalContent | null = checked.ok ? checked.value : null;
  const totals = live ? proposalTotals(live) : null;
  const nextCode = revisionCode((revisions[0]?.revision_no ?? 0) + 1);
  const snapshotOf = (content: ProposalContent) => buildSnapshot({ reference: o.reference, revision: nextCode, clientName, consultancy: tenant.businessName, content });
  const problems = saved ? finaliseProblems(saved.content, { standard, reference: o.reference, open }) : [];
  const unchanged = !!saved && !!revisions[0]?.snapshot && sameDocument(revisions[0].snapshot, snapshotOf(saved.content));
  const canTemplate = templates.includes(TENDER_TEMPLATE);
  const issues: TenderProblem[] = live?.tender ? [
    ...(standard && !o.reference ? [{ step: 5, text: "No project number is reserved for this opportunity. Reserve it on the opportunity first; nothing is issued from here." }] : []),
    ...(!live.author_name ? [{ step: 0, text: "Say who the document is from." }] : []),
    ...tenderProblems(live.tender, printedText(live))] : [];
  const until = isDateOnly(form.issue_date) && /^\d{1,3}$/.test(form.valid_days) && Number(form.valid_days) >= 1 && Number(form.valid_days) <= 365 ? validUntil({ issue_date: form.issue_date, valid_days: Number(form.valid_days) }) : null;
  const who = (userId: string | null) => people.find((p) => p.user_id && p.user_id === userId)?.full_name ?? "Recorded user";

  const validate = (): ProposalContent => {
    const r = checkForm(form);
    if (!r.ok) {
      setErrors(r.errors);
      if (form.tender) setStep(Math.min(...Object.keys(r.errors).map(stepOfError)));
      toast.error("Check the highlighted boxes."); throw new Error(CHECK_FORM);
    }
    setErrors({});
    return r.value;
  };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tenant", tenantId] });
  const fail = (e: unknown) => { if (!(e instanceof Error && e.message === CHECK_FORM)) toast.error(friendlyError(e)); };

  const save = useMutation({
    mutationFn: async () => { const submitted = form; return { submitted, version: await saveProposalDraft(tenantId, o.id, validate(), base.version, step) }; },
    // Only what was sent counts as saved, so anything typed while the save was running stays as an unsaved change.
    onSuccess: ({ submitted, version }) => { setBase({ version, form: submitted }); toast.success("Draft saved. Nothing has been sent."); void refresh(); },
    onError: (e) => { fail(e); if (!(e instanceof Error && e.message === CHECK_FORM)) void refresh(); },
  });
  const makePreview = useMutation({
    mutationFn: async (): Promise<Preview> => {
      const snapshot = snapshotOf(validate());
      const pdf = await buildProposalPdf(snapshot, { draft: true, brand: await loadBrand(tenant) });
      return { url: URL.createObjectURL(new Blob([pdf.bytes as BlobPart], { type: "application/pdf" })), pages: pdf.pages, fileName: proposalFileName(snapshot, true) };
    },
    onSuccess: setPreview,
    onError: fail,
  });
  const closePreview = () => { if (preview) { const url = preview.url; setTimeout(() => URL.revokeObjectURL(url), 30_000); } setPreview(null); };
  const download = useMutation({
    mutationFn: async (r: ProposalRevision) => revisionDownloadUrl(r.storage_path, r.snapshot ? proposalFileName(r.snapshot, false) : `Proposal-Rev-${r.revision_code}.pdf`),
    onSuccess: (url) => { window.location.assign(url); },
    onError: fail,
  });

  return (
    <div className="space-y-6">
      <section className={CARD} aria-label="Opportunity">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 className={`${H2} break-words`}>{o.title}</h2>
            <p className="break-words text-sm text-muted-foreground">{clientName}{contactName ? ` · ${contactName}` : ""}</p>
          </div>
          <StageBadge stage={o.stage} />
        </div>
        <p className="mt-3 text-sm text-foreground">
          Reference: {o.reference ? <span className="font-mono font-semibold">{o.reference}</span> : standard ? <span className="font-medium">none reserved yet</span> : <span className="text-muted-foreground">not used at proposal stage in this business</span>}
          {" · "}Next final copy: <span className="font-semibold">Rev {nextCode}</span>
        </p>
        {standard && !o.reference ? (
          <p className="mt-3 rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
            This opportunity has no project number, so only a draft preview marked "not for issue" can be made. Reserve the number on the opportunity first; this page never issues one.
          </p>
        ) : null}
        {!open ? <p className="mt-3 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="status">This opportunity is closed. Its final copies stay available, but the proposal can't be changed.</p> : null}
        {behind && dirty ? (
          <div className="mt-3 rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="alert">
            <p>This draft was saved by someone else while you were editing. Your text is still here, but it can't be saved over theirs. Copy anything you want to keep, then load the latest draft.</p>
            <Button type="button" size="sm" variant="outline" className="mt-2" onClick={loadLatest}>Load the latest draft</Button>
          </div>
        ) : null}
        {draft === null && open ? <p className="mt-3 text-sm text-muted-foreground">Started from the opportunity: title, contact, expected dates and the fee excluding VAT. Its internal scope note, estimated hours, win probability and next action are never copied. Nothing is saved until you save the draft.</p> : null}
      </section>

      {(canTemplate || form.tender) && open ? (
        <section className={CARD} aria-label="Template">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <h2 className={H2}>{form.tender ? "ERC tender planning steps" : "General proposal or quotation"}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{form.tender
                ? `${STEPS.length} short steps: contract confirmation note, Schedule 1, scope by stage, fee, client information and review. The same draft, preview and final copies are used.`
                : "For a tender planning commission you can use the guided ERC tender planning steps instead. Nothing changes unless you choose it."}</p>
            </div>
            {form.tender ? <Button type="button" variant="outline" onClick={() => setTemplateAsk("leave")}>Back to the general form</Button>
              : <Button type="button" variant="outline" onClick={() => setTemplateAsk("use")}><ListChecks className="size-4" aria-hidden />Use ERC tender planning steps</Button>}
          </div>
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        {form.tender ? (
          <TenderSteps form={form} tender={form.tender} setForm={setForm} errors={errors} step={step} setStep={setStep} open={open} live={live} totals={totals} issues={issues} clientName={clientName} consultancy={tenant.businessName}
            reference={o.reference} standard={standard} until={until} canSave={open && dirty && !behind} saving={save.isPending} onSave={() => save.mutate()} previewing={makePreview.isPending} onPreview={() => makePreview.mutate()} newKey={newKey} />
        ) : (
        <fieldset disabled={!open} className="m-0 min-w-0 space-y-6 border-0 p-0">
          <section className={CARD} aria-label="Document">
            <h2 className={H2}>Document</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <SelectField id="prop-kind" label="Type" value={form.kind} onChange={(v) => set("kind")(v as ProposalKind)}>
                {(Object.keys(KIND_LABEL) as ProposalKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </SelectField>
              <TextField id="prop-title" label="Title" value={form.title} onChange={set("title")} maxLength={TEXT_LIMITS.title} error={errors["title"]} />
              <TextField id="prop-issue" label="Date of issue" type="date" value={form.issue_date} onChange={set("issue_date")} error={errors["issue_date"]} />
              <TextField id="prop-valid" label="Valid for (calendar days)" value={form.valid_days} onChange={set("valid_days")} maxLength={3} error={errors["valid_days"]}
                hint={until ? `Valid until ${formatDateGB(until)}. The usual period is ${DEFAULT_VALID_DAYS} days.` : `The usual period is ${DEFAULT_VALID_DAYS} days.`} />
              <TextField id="prop-author" label="From (author)" value={form.author_name} onChange={set("author_name")} maxLength={TEXT_LIMITS.author_name} error={errors["author_name"]} />
              <TextField id="prop-role" label="Author's role (optional)" value={form.author_role} onChange={set("author_role")} maxLength={TEXT_LIMITS.author_role} error={errors["author_role"]} />
            </div>
          </section>

          <section className={CARD} aria-label="Client">
            <h2 className={H2}>Client</h2>
            <p className="mt-1 break-words text-sm text-muted-foreground">Prepared for <span className="font-medium text-foreground">{clientName}</span>, as named on the opportunity.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <TextField id="prop-attention" label="For the attention of (optional)" value={form.attention} onChange={set("attention")} maxLength={TEXT_LIMITS.attention} error={errors["attention"]} />
              <AreaField id="prop-address" label="Client address (optional)" value={form.client_address} onChange={set("client_address")} maxLength={TEXT_LIMITS.client_address} error={errors["client_address"]} rows={3} />
            </div>
          </section>

          <section className={CARD} aria-label="Scope">
            <h2 className={H2}>Scope and deliverables</h2>
            <p className="mt-1 text-sm text-muted-foreground">Everything here is printed for the client. For the three lists, put one item on each line.</p>
            <div className="mt-3 space-y-4">
              <AreaField id="prop-scope" label="Scope of services" value={form.scope} onChange={set("scope")} maxLength={TEXT_LIMITS.scope} error={errors["scope"]} rows={7} />
              <AreaField id="prop-deliverables" label="Deliverables" value={form.deliverables} onChange={set("deliverables")} maxLength={TEXT_LIMITS.deliverables} error={errors["deliverables"]} rows={4} />
              <AreaField id="prop-programme" label="Programme and dates (optional)" value={form.programme} onChange={set("programme")} maxLength={TEXT_LIMITS.programme} error={errors["programme"]} rows={2} />
              <AreaField id="prop-assumptions" label="Assumptions" value={form.assumptions} onChange={set("assumptions")} maxLength={TEXT_LIMITS.assumptions} error={errors["assumptions"]} rows={4} />
              <AreaField id="prop-exclusions" label="Exclusions" value={form.exclusions} onChange={set("exclusions")} maxLength={TEXT_LIMITS.exclusions} error={errors["exclusions"]} rows={4} />
            </div>
          </section>

          <section className={CARD} aria-label="Fees">
            <h2 className={H2}>Fees</h2>
            <p className="mt-1 text-sm text-muted-foreground">Amounts in pounds and pence, excluding VAT. Hourly lines are hours × rate, rounded to the nearest penny.</p>
            {form.commission ? (
              <div className="mt-3" role="region" aria-label="Fee schedule">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">Using the fee schedule: Stage 0 set-up and the stages below are the only source of the fee.</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setForm((p) => ({ ...p, commission: null, lines: p.commission ? lineForms(commissionLines(p.commission), newKey) : p.lines }))}>Go back to manual fee lines</Button>
                </div>
                {master.data ? <ScheduleEditor value={form.commission} onChange={setCommission} master={master.data.settings} agreement={agreement.data ?? null} reference={o.reference} clientName={clientName} disabled={!open}
                  canPrefill={!!onboarding.data} onPrefill={fillFromOnboarding} onExclusions={addExclusions} />
                  : <p className="text-sm text-muted-foreground">{master.error ? friendlyError(master.error) : "Loading the commercial settings…"}</p>}
              </div>
            ) : (<>
            <Button type="button" variant="outline" className="mt-3" disabled={!master.data} onClick={useSchedule}><ListChecks className="size-4" aria-hidden />Use the fee schedule (set-up, stages and total hours)</Button>
            {errors["lines"] ? <p className="mt-2 text-xs text-destructive">{errors["lines"]}</p> : null}
            <ol className="mt-3 space-y-3">
              {form.lines.map((l, i) => {
                const value = live?.lines[i] ? linePence(live.lines[i]) : null;
                return (
                  <li key={l.key} className="rounded-md border border-border p-3" aria-label={`Fee line ${i + 1}`}>
                    <div className="space-y-1.5">
                      <Label htmlFor={`line-${i}-description`}>Description</Label>
                      <Input id={`line-${i}-description`} value={l.description} maxLength={300} onChange={(e) => setLine(i, { description: e.target.value })} aria-invalid={!!errors[`line.${i}.description`]} />
                      {errors[`line.${i}.description`] ? <p className="text-xs text-destructive">{errors[`line.${i}.description`]}</p> : null}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="space-y-1.5">
                        <Label htmlFor={`line-${i}-kind`}>Charged as</Label>
                        <select id={`line-${i}-kind`} className={SELECT} value={l.kind} onChange={(e) => setLine(i, { kind: e.target.value === "time" ? "time" : "fixed" })}>
                          <option value="fixed">Fixed fee</option>
                          <option value="time">Hours × rate</option>
                        </select>
                      </div>
                      {l.kind === "time" ? (
                        <>
                          <TextField id={`line-${i}-qty`} label="Hours" value={l.qty} onChange={(v) => setLine(i, { qty: v })} inputMode="decimal" maxLength={10} error={errors[`line.${i}.qty`]} />
                          <TextField id={`line-${i}-rate`} label="Rate per hour (£)" value={l.rate} onChange={(v) => setLine(i, { rate: v })} inputMode="decimal" maxLength={12} error={errors[`line.${i}.rate`]} />
                        </>
                      ) : <div className="sm:col-span-2"><TextField id={`line-${i}-amount`} label="Amount (£)" value={l.amount} onChange={(v) => setLine(i, { amount: v })} inputMode="decimal" maxLength={15} error={errors[`line.${i}.amount`]} /></div>}
                      <div className="col-span-2 flex items-end justify-between gap-2 sm:col-span-1">
                        <p className="text-sm text-foreground"><span className="block text-xs text-muted-foreground">Line total</span><span className="font-mono font-semibold">{value === null ? "—" : formatPence(value)}</span></p>
                        <Button type="button" size="sm" variant="outline" onClick={() => setForm((p) => ({ ...p, lines: p.lines.filter((_, k) => k !== i) }))} aria-label={`Remove fee line ${i + 1}`}><Trash2 className="size-4" aria-hidden />Remove</Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            {!form.lines.length ? <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No fee lines yet. {o.fee === null ? "The opportunity has no fee entered, so none was carried over." : ""}</p> : null}
            <Button type="button" variant="outline" className="mt-3" disabled={form.lines.length >= MAX_LINES} onClick={() => setForm((p) => ({ ...p, lines: [...p.lines, { key: newKey(), description: "", kind: "fixed", qty: "", rate: "", amount: "" }] }))}>
              <Plus className="size-4" aria-hidden />Add fee line
            </Button>
            </>)}

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <SelectField id="prop-vat" label="VAT treatment" value={form.vat} onChange={(v) => set("vat")(v as VatMode)} hint="Printed on the document in full, so it is never left to be assumed.">
                {(Object.keys(VAT_LABEL) as VatMode[]).map((k) => <option key={k} value={k}>{VAT_LABEL[k]}</option>)}
              </SelectField>
              {form.vat === "none" ? <TextField id="prop-vat-note" label="Why no VAT is charged" value={form.vat_note} onChange={set("vat_note")} maxLength={TEXT_LIMITS.vat_note} error={errors["vat_note"]} /> : null}
            </div>
            <dl className="mt-4 space-y-1 rounded-md border border-border bg-muted/50 p-3 text-sm" aria-label="Totals">
              {totals && live ? (
                <>
                  <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal excluding VAT</dt><dd className="font-mono text-foreground">{formatPence(totals.subtotal)}</dd></div>
                  {totals.vat !== null ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">VAT at 20%</dt><dd className="font-mono text-foreground">{formatPence(totals.vat)}</dd></div> : null}
                  <div className="flex justify-between gap-3 border-t border-border pt-1 font-semibold"><dt className="text-foreground">{totalLabel(live.vat)}</dt><dd className="font-mono text-foreground">{formatPence(totals.total)}</dd></div>
                  <p className="pt-1 text-xs text-muted-foreground">{vatStatement(live)}</p>
                </>
              ) : <p className="text-muted-foreground">Totals appear once every amount is a plain number.</p>}
            </dl>
          </section>

          <section className={CARD} aria-label="Terms">
            <h2 className={H2}>Terms</h2>
            <p className="mt-1 text-sm text-muted-foreground">Type or paste the terms that apply. The validity period is printed automatically; no other terms are added for you.</p>
            <div className="mt-3"><AreaField id="prop-terms" label="Terms (optional)" value={form.terms} onChange={set("terms")} maxLength={TEXT_LIMITS.terms} error={errors["terms"]} rows={8} /></div>
          </section>
        </fieldset>
        )}

        <div className="space-y-6 lg:sticky lg:top-6">
          <section className={CARD} aria-label="Draft and final copy">
            <h2 className={H2}>Draft</h2>
            <p className="mt-1 text-sm text-muted-foreground" role="status">
              {behind && dirty ? "Changed by someone else. Load the latest draft to carry on." : draft === null ? "Not saved yet." : dirty ? "You have changes that aren't saved." : `Saved ${formatTimestamp(draft.updated_at, tenant.timezone)}.`}
            </p>
            <div className="mt-3 grid gap-2">
              <Button onClick={() => save.mutate()} disabled={!open || !dirty || behind || save.isPending}>{save.isPending ? "Saving…" : "Save draft"}</Button>
              <Button variant="outline" onClick={() => makePreview.mutate()} disabled={makePreview.isPending}><FileText className="size-4" aria-hidden />{makePreview.isPending ? "Building preview…" : "Preview draft PDF"}</Button>
            </div>
            <h3 className="mt-5 font-display text-base font-bold text-foreground">Final copy</h3>
            {!saved ? <p className="mt-1 text-sm text-muted-foreground">Save the draft to see whether it can be made final.</p>
              : problems.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground" aria-label="Before this can be final">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
              ) : unchanged ? <p className="mt-1 text-sm text-muted-foreground">Nothing has changed since Rev {revisions[0]?.revision_code}, so there is nothing new to finalise.</p>
                : <p className="mt-1 text-sm text-muted-foreground">Ready. A final copy is stored as Rev {nextCode} and can never be changed. It is not sent to anyone.</p>}
            <Button className="mt-3 w-full" variant="outline" disabled={!open || !saved || problems.length > 0 || unchanged} onClick={() => setFinalising(true)}>Finalise as Rev {nextCode}</Button>
          </section>

          <section className={CARD} aria-label="Final copies">
            <h2 className={H2}>Final copies</h2>
            {revisions.length ? (
              <ul className="mt-3 divide-y divide-border">
                {revisions.map((r) => (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-foreground">Rev {r.revision_code}{r.snapshot ? ` · ${formatPence(r.snapshot.totals.total)}` : ""}</p>
                      {r.reference ? <p className="break-all font-mono text-xs text-foreground">{r.reference}</p> : null}
                      <p className="break-words text-xs text-muted-foreground">{formatTimestamp(r.finalised_at, tenant.timezone)} · {who(r.finalised_by)}</p>
                    </div>
                    <Button size="sm" variant="outline" className="shrink-0" disabled={download.isPending} onClick={() => download.mutate(r)} aria-label={`Download Rev ${r.revision_code}`}><Download className="size-4" aria-hidden />PDF</Button>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-sm text-muted-foreground">None yet. Final copies are kept here as Rev A, Rev B and so on.</p>}
            {revisions.length ? <p className="mt-3 text-sm text-muted-foreground">To approve the newest copy internally, record its issue and keep the signed copy, use <Link to="/t/$tenantId/signing" params={{ tenantId }} className="font-medium text-foreground underline">Approval and signing</Link>.</p> : null}
          </section>
        </div>
      </div>

      {preview ? (
        <Dialog open onOpenChange={(v) => { if (!v) closePreview(); }}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle>Draft preview</DialogTitle>
              <DialogDescription>{preview.pages} A4 {preview.pages === 1 ? "page" : "pages"}, marked "Draft – not for issue" on every page. It includes changes you haven't saved. Only a final copy is clean.</DialogDescription>
            </DialogHeader>
            <div className="flex justify-start"><StatusBadge tone="paused">Draft only · not for issue</StatusBadge></div>
            <iframe title="Draft PDF preview" src={preview.url} className="hidden h-[62dvh] w-full rounded-md border border-border sm:block" />
            <p className="text-sm text-muted-foreground sm:hidden">On a phone, open the draft in a new tab or download it to read every page.</p>
            <DialogFooter className="gap-2">
              <Button asChild variant="outline"><a href={preview.url} target="_blank" rel="noopener"><ExternalLink className="size-4" aria-hidden />Open in a new tab</a></Button>
              <Button asChild><a href={preview.url} download={preview.fileName}><Download className="size-4" aria-hidden />Download draft PDF</a></Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      {templateAsk ? (
        <FormDialog title={templateAsk === "use" ? "Use the ERC tender planning steps?" : "Go back to the general form?"}
          description={templateAsk === "use"
            ? "The steps start from ERC's standard tender planning wording, with no client, hours or rates filled in. The fee lines become one line per stage. Your scope, deliverables, assumptions, exclusions and terms text is kept but isn't printed while the steps are in use. The saved draft only changes when you save."
            : "The tender planning sections and stage wording are removed from this draft when you save. The stage fees stay as ordinary fee lines, and your earlier general text comes back."}
          submit={templateAsk === "use" ? "Use the steps" : "Use the general form"} pending={false} onClose={() => setTemplateAsk(null)}
          onSubmit={() => {
            if (templateAsk === "use") { setForm((f) => ({ ...f, tender: tenderToForm(newTender(o), newKey) })); setStep(0); }
            else setForm((f) => ({ ...f, tender: null, lines: f.tender ? lineForms(tenderLines(checkTender(f.tender, {})), newKey) : f.lines }));
            setErrors({}); setTemplateAsk(null);
          }}>
          <p className="text-sm text-muted-foreground">{draft ? "Final copies already stored are never changed." : "Nothing is saved until you save the draft."}</p>
        </FormDialog>
      ) : null}
      {finalising && saved ? <FinaliseDialog tenantId={tenantId} opportunityId={o.id} draft={saved} snapshot={snapshotOf(saved.content)} tenant={tenant} onClose={() => setFinalising(false)} onDone={() => { setFinalising(false); void refresh(); }} /> : null}
    </div>
  );
}

function FinaliseDialog({ tenantId, opportunityId, draft, snapshot, tenant, onClose, onDone }: {
  tenantId: string; opportunityId: string; draft: ProposalDraft; snapshot: ReturnType<typeof buildSnapshot>; tenant: Props["tenant"]; onClose: () => void; onDone: () => void;
}) {
  const requestId = useRef(crypto.randomUUID());
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const run = useMutation({
    mutationFn: async () => {
      if (!confirmed) { setError("Tick to confirm you have checked the preview."); throw new Error(CHECK_FORM); }
      setError(undefined);
      const pdf = await buildProposalPdf(snapshot, { draft: false, brand: await loadBrand(tenant) });
      return finaliseProposal(tenantId, opportunityId, { version: draft.version, snapshot, pdf: pdf.bytes, sha256: await sha256OfBytes(pdf.bytes), requestId: requestId.current });
    },
    onSuccess: (code) => { toast.success(`Rev ${code} stored. It has not been sent to anyone.`); onDone(); },
    onError: (e) => { if (!(e instanceof Error && e.message === CHECK_FORM)) { toast.error(friendlyError(e)); if (alive.current) onDone(); } },
  });
  return (
    <FormDialog title={`Finalise as Rev ${snapshot.revision}`} description="This stores a clean PDF of the saved draft as a final copy. A final copy can never be changed or deleted; a later change becomes the next revision. Nothing is sent, signed or issued to the client."
      submit={`Store Rev ${snapshot.revision}`} pending={run.isPending} onClose={onClose} onSubmit={() => run.mutate()}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Reference</dt><dd className="break-all font-mono text-foreground">{snapshot.reference ?? "None (not used at proposal stage in this business)"}</dd>
        <dt className="text-muted-foreground">Client</dt><dd className="break-words text-foreground">{snapshot.client_name}</dd>
        <dt className="text-muted-foreground">{totalLabel(snapshot.content.vat)}</dt><dd className="font-mono text-foreground">{formatPence(snapshot.totals.total)}</dd>
        <dt className="text-muted-foreground">Valid until</dt><dd className="text-foreground">{formatDateGB(snapshot.valid_until)}</dd>
      </dl>
      <div className="space-y-1.5">
        <div className="flex items-start gap-2">
          <Checkbox id="final-confirm" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} aria-invalid={!!error} className="mt-0.5" />
          <Label htmlFor="final-confirm" className="font-normal leading-snug">I have checked the draft preview and want to keep this as Rev {snapshot.revision}.</Label>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </FormDialog>
  );
}
