import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ChevronLeft, ChevronRight, FileText, Plus } from "lucide-react";
import { TextField } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDateGB } from "@/lib/domain/dates";
import { DEFAULT_VALID_DAYS, formatHundredths, formatPence, KIND_LABEL, linePence, TEXT_LIMITS, totalLabel, VAT_LABEL, vatStatement, type FormErrors, type ProposalContent, type ProposalForm, type ProposalKind,
  type ProposalTotals, type VatMode } from "@/lib/domain/proposals";
import { ERC_WORDING, FEE_BASIS_LABEL, feeBasisStatement, ITEM_TEXT, MAX_ITEMS, NO_AGREEMENT, STAGE_TEXT, stageLineLabel, STEPS, TENDER_TEXT, tenderHours, tenderReturn, type FeeBasis, type ItemForm, type StageForm,
  type TenderForm, type TenderProblem, type TenderTextKey } from "@/lib/domain/tender-template";
import { AreaField, SelectField } from "./parts";

const H3 = "font-display text-base font-bold text-foreground";
const NOTE = "text-sm text-muted-foreground";
type ListKey = "extras" | "client_info" | "exclusions";

interface Props {
  form: ProposalForm; tender: TenderForm; setForm: Dispatch<SetStateAction<ProposalForm>>; errors: FormErrors; step: number; setStep: (n: number) => void; open: boolean;
  live: ProposalContent | null; totals: ProposalTotals | null; issues: TenderProblem[]; clientName: string; consultancy: string; reference: string | null; standard: boolean; until: string | null;
  canSave: boolean; saving: boolean; onSave: () => void; previewing: boolean; onPreview: () => void; newKey: () => string;
}

/** The guided ERC tender planning flow: six short steps over the same draft the general form edits. */
export function TenderSteps(p: Props) {
  const { form, tender: t, setForm, errors, step, setStep, open } = p;
  const top = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    top.current?.scrollIntoView({ block: "start" });
    top.current?.focus({ preventScroll: true });
  }, [step]);
  const set = <K extends keyof ProposalForm>(k: K) => (v: ProposalForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setT = (patch: Partial<TenderForm>) => setForm((f) => (f.tender ? { ...f, tender: { ...f.tender, ...patch } } : f));
  const text = (k: TenderTextKey) => (v: string) => setT({ [k]: v });
  const setStage = (i: number, patch: Partial<StageForm>) => setForm((f) => (f.tender ? { ...f, tender: { ...f.tender, stages: f.tender.stages.map((s, k) => (k === i ? { ...s, ...patch } : s)) } } : f));
  const area = (k: TenderTextKey, label: string, rows = 3) => <AreaField id={`td-${k}`} label={label} value={t[k]} onChange={text(k)} maxLength={TENDER_TEXT[k]} error={errors[`tender.${k}`]} rows={rows} />;
  const line = (k: TenderTextKey, label: string) => <TextField id={`td-${k}`} label={label} value={t[k]} onChange={text(k)} maxLength={TENDER_TEXT[k]} error={errors[`tender.${k}`]} />;
  const wording = (k: keyof typeof ERC_WORDING, label: string) => (
    <div className="space-y-1.5">
      {area(k, label, 5)}
      {t[k].trim() !== ERC_WORDING[k] ? <Button type="button" size="sm" variant="outline" onClick={() => setT({ [k]: ERC_WORDING[k] })}>Use the ERC wording for {label.toLowerCase()}</Button> : <p className="text-xs text-muted-foreground">ERC standard wording. Edit it if this commission differs.</p>}
    </div>
  );
  const stepIssues = p.issues.filter((i) => i.step === step && step < 5);

  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5" aria-label="ERC tender planning steps">
      <div ref={top} tabIndex={-1} className="scroll-mt-24 outline-hidden">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Step {step + 1} of {STEPS.length}</p>
        <h2 className="font-display text-lg font-bold text-foreground">{STEPS[step]}</h2>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progress through the steps" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Steps">
          {STEPS.map((name, i) => {
            const flagged = p.issues.some((x) => x.step === i);
            return (
              <li key={name}>
                <button type="button" onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} aria-label={`Step ${i + 1}: ${name}${flagged && i < 5 ? " (needs attention)" : ""}`}
                  className={`flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring ${i === step ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:bg-muted"}`}>
                  {i + 1}{flagged && i < 5 && i !== step ? <span className="size-1.5 rounded-full" style={{ background: "var(--warning)" }} aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <fieldset disabled={!open} className="m-0 mt-5 min-w-0 space-y-5 border-0 p-0">
        {step === 0 ? (
          <>
            <Group title="Document and parties">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="prop-title" label="Title" value={form.title} onChange={set("title")} maxLength={TEXT_LIMITS.title} error={errors["title"]} />
                <SelectField id="prop-kind" label="Type" value={form.kind} onChange={(v) => set("kind")(v as ProposalKind)}>
                  {(Object.keys(KIND_LABEL) as ProposalKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </SelectField>
              </div>
              <dl className="grid gap-x-4 gap-y-1 rounded-md border border-border bg-muted/50 p-3 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
                <dt className="text-muted-foreground">Reference</dt>
                <dd className="break-all text-foreground">{p.reference ? <span className="font-mono font-semibold">{p.reference}</span> : p.standard ? "None reserved yet. It is reserved on the opportunity, never here." : "Not used at proposal stage in this business"}</dd>
                <dt className="text-muted-foreground">Client</dt><dd className="break-words text-foreground">{p.clientName}</dd>
                <dt className="text-muted-foreground">Consultancy</dt><dd className="break-words text-foreground">{p.consultancy}</dd>
              </dl>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="prop-attention" label="For the attention of (optional)" value={form.attention} onChange={set("attention")} maxLength={TEXT_LIMITS.attention} error={errors["attention"]} />
                <AreaField id="prop-address" label="Client address (optional)" value={form.client_address} onChange={set("client_address")} maxLength={TEXT_LIMITS.client_address} error={errors["client_address"]} rows={2} />
                <TextField id="prop-author" label="From (author)" value={form.author_name} onChange={set("author_name")} maxLength={TEXT_LIMITS.author_name} error={errors["author_name"]} />
                <TextField id="prop-role" label="Author's role (optional)" value={form.author_role} onChange={set("author_role")} maxLength={TEXT_LIMITS.author_role} error={errors["author_role"]} />
              </div>
            </Group>
            <Group title="Dates and contacts">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="prop-issue" label="Date of issue" type="date" value={form.issue_date} onChange={set("issue_date")} error={errors["issue_date"]} />
                <TextField id="prop-valid" label="Valid for (calendar days)" value={form.valid_days} onChange={set("valid_days")} maxLength={3} error={errors["valid_days"]}
                  hint={p.until ? `Valid until ${formatDateGB(p.until)}. The usual period is ${DEFAULT_VALID_DAYS} days.` : `The usual period is ${DEFAULT_VALID_DAYS} days.`} />
                <TextField id="td-commencement" label="Commencement" type="date" value={t.commencement} onChange={(v) => setT({ commencement: v })} error={errors["tender.commencement"]} />
                <TextField id="td-completion" label="Completion" type="date" value={t.completion} onChange={(v) => setT({ completion: v })} error={errors["tender.completion"]} />
                {line("timesheet_contact", "Timesheets go to (optional)")}
                {line("invoice_contact", "Invoices go to (optional)")}
              </div>
            </Group>
            <Group title="Terms" note="All of this is printed for the client. Leave a box empty to leave that term out.">
              {wording("hours_of_work", "Hours of work")}
              {wording("disbursements", "Additional disbursements")}
              {wording("payment_terms", "Payment terms")}
              {area("facilities", "Facilities (optional)", 2)}
              {area("insurance", "Insurance (optional)", 2)}
            </Group>
          </>
        ) : null}

        {step === 1 ? (
          <>
            {area("introduction", "Introduction", 3)}
            {area("project_summary", "Project summary", 5)}
            <div className="grid gap-4 sm:grid-cols-2">
              {line("procurement_route", "Procurement route (optional)")}
              {line("form_of_contract", "Form of contract (optional)")}
              {line("end_client", "End client (optional)")}
            </div>
            <Group title="Timeline">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="td-return_date" label="Tender return date" type="date" value={t.return_date} onChange={(v) => setT({ return_date: v })} error={errors["tender.return_date"]} />
                <TextField id="td-return_time" label="Tender return time" value={t.return_time} onChange={(v) => setT({ return_time: v })} maxLength={5} error={errors["tender.return_time"]} hint="24-hour clock, for example 12:00." />
              </div>
              {area("key_reviews", "Key reviews (one on each line)", 5)}
              <p className={NOTE}>Replace each [Date] with the agreed date, or remove the line. A final copy can't be made while a [Date] or [Time] is left.</p>
            </Group>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <p className={NOTE}>Untick a stage to leave it out of this commission. Open a stage to change its wording.</p>
            <ol className="space-y-3">
              {t.stages.map((s, i) => <StageCard key={s.key} s={s} i={i} errors={errors} onChange={(patch) => setStage(i, patch)} />)}
            </ol>
            <Group title="Optional extra deliverables" note="Tick any that apply to this tender. They are listed after the stages.">
              <Checklist name="extras" label="Extra deliverable" items={t.extras} errors={errors} setT={setT} newKey={p.newKey} />
            </Group>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <SelectField id="td-basis" label="How the fee is charged" value={t.fee_basis} onChange={(v) => setT({ fee_basis: v as FeeBasis })} hint={feeBasisStatement(t.fee_basis, p.consultancy)}>
              {(Object.keys(FEE_BASIS_LABEL) as FeeBasis[]).map((k) => <option key={k} value={k}>{FEE_BASIS_LABEL[k]}</option>)}
            </SelectField>
            <Group title="Hours and rate by stage" note="Enter the hours and rate for this job. Nothing is carried over from earlier jobs. These lines are the fee: the total below, the saved draft and the PDF all come from them.">
              <ol className="space-y-3">
                {t.stages.map((s, i) => {
                  const priced = s.qty.trim() !== "" || s.rate.trim() !== "";
                  if (!s.included && !priced) return null;
                  const value = p.live?.tender?.stages[i] ? linePence({ description: "", kind: "time", qty: p.live.tender.stages[i].qty, rate: p.live.tender.stages[i].rate }) : null;
                  return (
                    <li key={s.key} className="rounded-md border border-border p-3" aria-label={`${s.label} fee`}>
                      <p className="break-words text-sm font-semibold text-foreground">{stageLineLabel({ label: s.label, title: s.title.trim(), resource: "" })}</p>
                      {!s.included ? (
                        <div className="mt-2 rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status">
                          <p>This stage is left out but still has hours or a rate, so its price would be out of date. It is not in the total.</p>
                          <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setStage(i, { qty: "", rate: "" })}>Clear {s.label} hours and rate</Button>
                        </div>
                      ) : (
                        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <div className="col-span-2 sm:col-span-1"><TextField id={`td-stage-${i}-resource`} label="Resource" value={s.resource} onChange={(v) => setStage(i, { resource: v })} maxLength={STAGE_TEXT.resource} error={errors[`tender.stage.${i}.resource`]} /></div>
                          <TextField id={`td-stage-${i}-qty`} label="Hours" value={s.qty} onChange={(v) => setStage(i, { qty: v })} inputMode="decimal" maxLength={10} error={errors[`tender.stage.${i}.qty`]} />
                          <TextField id={`td-stage-${i}-rate`} label="Rate per hour (£)" value={s.rate} onChange={(v) => setStage(i, { rate: v })} inputMode="decimal" maxLength={12} error={errors[`tender.stage.${i}.rate`]} />
                          <p className="col-span-2 text-sm text-foreground sm:col-span-1"><span className="block text-xs text-muted-foreground">Stage total</span><span className="font-mono font-semibold">{value === null ? "—" : formatPence(value)}</span></p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              {!t.stages.some((s) => s.included) ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">No stage is included. Go back to step 3 and include at least one.</p> : null}
            </Group>
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField id="prop-vat" label="VAT treatment" value={form.vat} onChange={(v) => set("vat")(v as VatMode)} hint="Printed on the document in full.">
                {(Object.keys(VAT_LABEL) as VatMode[]).map((k) => <option key={k} value={k}>{VAT_LABEL[k]}</option>)}
              </SelectField>
              {form.vat === "none" ? <TextField id="prop-vat-note" label="Why no VAT is charged" value={form.vat_note} onChange={set("vat_note")} maxLength={TEXT_LIMITS.vat_note} error={errors["vat_note"]} /> : null}
            </div>
            <Totals live={p.live} totals={p.totals} />
            {area("fee_note", "Anything else about the fee (optional)", 2)}
            {area("timeline", "Timeline for the commission (optional)", 3)}
          </>
        ) : null}

        {step === 4 ? (
          <>
            <Group title="Client information required (ERSF06)" note="Tick what the client needs to provide. Change the wording to suit the tender.">
              <Checklist name="client_info" label="Client information" items={t.client_info} errors={errors} setT={setT} newKey={p.newKey} />
            </Group>
            <Group title="Exclusions" note="Examples only. Untick or reword any that don't apply.">
              <Checklist name="exclusions" label="Exclusion" items={t.exclusions} errors={errors} setT={setT} newKey={p.newKey} />
            </Group>
            <Group title="Consultancy agreement" note="Paste the current consultancy agreement text if it is to be part of this document. Nothing is written for you and nothing is signed here.">
              {area("agreement", "Agreement text (optional)", 8)}
              {!t.agreement.trim() ? <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="status">With this left empty, the document will say: "{NO_AGREEMENT}"</p> : null}
            </Group>
          </>
        ) : null}
      </fieldset>

      {step === 5 ? <Review {...p} /> : null}

      {stepIssues.length ? (
        <div className="mt-5 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
          <p className="font-medium">Still needed here before a final copy:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{stepIssues.map((i) => <li key={i.text}>{i.text}</li>)}</ul>
        </div>
      ) : null}

      <div className="mt-5 grid grid-cols-2 gap-2 border-t border-border pt-4 sm:flex sm:items-center sm:justify-between">
        <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}><ChevronLeft className="size-4" aria-hidden />Back</Button>
        <Button type="button" className="order-last col-span-2 sm:order-none" variant="outline" disabled={!p.canSave || p.saving} onClick={p.onSave}>{p.saving ? "Saving…" : "Save draft"}</Button>
        <Button type="button" disabled={step === STEPS.length - 1} onClick={() => setStep(step + 1)}>Next<ChevronRight className="size-4" aria-hidden /></Button>
      </div>
    </section>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <div><h3 className={H3}>{title}</h3>{note ? <p className={NOTE}>{note}</p> : null}</div>
      {children}
    </div>
  );
}

function StageCard({ s, i, errors, onChange }: { s: StageForm; i: number; errors: FormErrors; onChange: (patch: Partial<StageForm>) => void }) {
  const hasError = (["title", "objective", "actions", "deliverables"] as const).some((k) => errors[`tender.stage.${i}.${k}`]);
  const [openWording, setOpenWording] = useState(false);
  const shown = openWording || hasError;
  const field = (k: "objective" | "actions" | "deliverables", label: string, rows: number) =>
    <AreaField id={`td-stage-${i}-${k}`} label={label} value={s[k]} onChange={(v) => onChange({ [k]: v })} maxLength={STAGE_TEXT[k]} error={errors[`tender.stage.${i}.${k}`]} rows={rows} />;
  return (
    <li className={`rounded-md border border-border p-3 ${s.included ? "" : "bg-muted/40"}`} aria-label={s.label}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
        <Checkbox id={`td-stage-${i}-included`} checked={s.included} onCheckedChange={(v) => onChange({ included: v === true })} className="mt-0.5" />
        <div className="min-w-0">
          <Label htmlFor={`td-stage-${i}-included`} className="block break-words font-semibold leading-snug">{s.label}{s.title.trim() ? ` – ${s.title.trim()}` : ""}</Label>
          <p className="mt-0.5 break-words text-sm text-muted-foreground">{s.included ? s.objective : "Left out of this commission."}</p>
          {s.included ? <Button type="button" size="sm" variant="outline" className="mt-2" aria-expanded={shown} onClick={() => setOpenWording(!shown)}>{shown ? `Hide ${s.label} wording` : `Edit ${s.label} wording`}</Button> : null}
        </div>
      </div>
      {s.included && shown ? (
        <div className="mt-3 space-y-3">
          <TextField id={`td-stage-${i}-title`} label="Title" value={s.title} onChange={(v) => onChange({ title: v })} maxLength={STAGE_TEXT.title} error={errors[`tender.stage.${i}.title`]} />
          {field("objective", "Summary", 2)}
          {field("actions", "Actions", 6)}
          {field("deliverables", "Deliverables", 3)}
        </div>
      ) : null}
    </li>
  );
}

function Checklist({ name, label, items, errors, setT, newKey }: { name: ListKey; label: string; items: ItemForm[]; errors: FormErrors; setT: (patch: Partial<TenderForm>) => void; newKey: () => string }) {
  const change = (i: number, patch: Partial<ItemForm>) => setT({ [name]: items.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-2">
      {errors[`tender.${name}`] ? <p className="text-xs text-destructive">{errors[`tender.${name}`]}</p> : null}
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.key}>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
              <Checkbox checked={it.included} onCheckedChange={(v) => change(i, { included: v === true })} aria-label={`Include ${label.toLowerCase()} ${i + 1}: ${it.text}`} />
              <Input value={it.text} maxLength={ITEM_TEXT} onChange={(e) => change(i, { text: e.target.value })} aria-label={`${label} ${i + 1}`} aria-invalid={!!errors[`tender.${name}.${i}`]} className={it.included ? "" : "text-muted-foreground"} />
            </div>
            {errors[`tender.${name}.${i}`] ? <p className="mt-1 pl-7 text-xs text-destructive">{errors[`tender.${name}.${i}`]}</p> : null}
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" variant="outline" disabled={items.length >= MAX_ITEMS} onClick={() => setT({ [name]: [...items, { key: newKey(), included: true, text: "" }] })}><Plus className="size-4" aria-hidden />Add {label.toLowerCase()}</Button>
    </div>
  );
}

function Totals({ live, totals }: { live: ProposalContent | null; totals: ProposalTotals | null }) {
  return (
    <dl className="space-y-1 rounded-md border border-border bg-muted/50 p-3 text-sm" aria-label="Totals">
      {totals && live?.tender ? (
        <>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Total hours</dt><dd className="font-mono text-foreground">{formatHundredths(tenderHours(live.tender))} h</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal excluding VAT and expenses</dt><dd className="font-mono text-foreground">{formatPence(totals.subtotal)}</dd></div>
          {totals.vat !== null ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">VAT at 20%</dt><dd className="font-mono text-foreground">{formatPence(totals.vat)}</dd></div> : null}
          <div className="flex justify-between gap-3 border-t border-border pt-1 font-semibold"><dt className="text-foreground">{totalLabel(live.vat)}</dt><dd className="font-mono text-foreground">{formatPence(totals.total)}</dd></div>
          <p className="pt-1 text-xs text-muted-foreground">{vatStatement(live)}</p>
        </>
      ) : <p className="text-muted-foreground">Totals appear once every amount is a plain number.</p>}
    </dl>
  );
}

function Review(p: Props) {
  const c = p.live, t = c?.tender;
  if (!c || !t) return <p className="mt-5 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="alert">Something in an earlier step isn't a valid date or number. Choose Save draft to be taken to it.</p>;
  const row = (label: string, value: ReactNode, step: number) => (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5">
      <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm text-foreground">{value}</dd></div>
      <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => p.setStep(step)} aria-label={`Change ${label.toLowerCase()}`}>Change</Button>
    </div>
  );
  const count = (items: { included: boolean }[]) => items.filter((x) => x.included).length;
  const included = t.stages.filter((s) => s.included);
  return (
    <div className="mt-5 space-y-5">
      {p.issues.length ? (
        <div className="rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} role="status" aria-label="Before this can be final">
          <p className="font-semibold">{p.issues.length === 1 ? "One thing is" : `${p.issues.length} things are`} needed before a final copy can be made.</p>
          <ul className="mt-2 space-y-1.5">
            {p.issues.map((i) => (
              <li key={i.text} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <span>{i.text}</span>
                {i.step < 5 ? <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => p.setStep(i.step)}>Go to step {i.step + 1}</Button> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="status">Every required input is in. Save the draft, check the preview, then use Finalise under "Final copy".</p>}
      <dl className="divide-y divide-border">
        {row("Document", <>{c.title} · {KIND_LABEL[c.kind]}<br />{p.reference ? <span className="font-mono">{p.reference}</span> : "No reference reserved"} · issued {formatDateGB(c.issue_date)}{p.until ? `, valid until ${formatDateGB(p.until)}` : ""}<br />{p.clientName} · from {c.author_name || "—"}</>, 0)}
        {row("Commission dates", t.commencement && t.completion ? `${formatDateGB(t.commencement)} to ${formatDateGB(t.completion)}` : "Not entered", 0)}
        {row("Tender return", tenderReturn(t) || "Not entered", 1)}
        {row("Stages", included.length ? included.map((s) => s.label).join(", ") + (count(t.extras) ? ` · ${count(t.extras)} extra ${count(t.extras) === 1 ? "deliverable" : "deliverables"}` : "") : "None included", 2)}
        {row("Fee", <>{t.fee_basis === "estimate" ? "Estimated fee allowance" : "Fixed fee"} · {formatHundredths(tenderHours(t))} h{p.totals ? <> · <span className="font-mono font-semibold">{formatPence(p.totals.subtotal)}</span> excluding VAT and expenses</> : null}</>, 3)}
        {row("Client information and exclusions", `${count(t.client_info)} client information ${count(t.client_info) === 1 ? "item" : "items"} · ${count(t.exclusions)} ${count(t.exclusions) === 1 ? "exclusion" : "exclusions"}`, 4)}
        {row("Consultancy agreement", t.agreement ? "Agreement text included" : "Not included. The document says a separate agreement is required.", 4)}
      </dl>
      <Button type="button" variant="outline" onClick={p.onPreview} disabled={p.previewing}><FileText className="size-4" aria-hidden />{p.previewing ? "Building preview…" : "Check the draft PDF"}</Button>
      <p className={NOTE}>Nothing is sent, signed or issued from here. A final copy is only made when you choose Finalise.</p>
    </div>
  );
}
