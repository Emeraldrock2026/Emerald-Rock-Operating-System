import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SELECT } from "@/components/opportunities/parts";
import type { AgreementText } from "@/lib/commission-data";
import { agreementGaps, allowance, CLIENT_KEYS, CLIENT_LABEL, combineServices, commissionProblems, COMMISSION_PROBLEM, feeSummary, INVOICE_KINDS, INVOICE_LABEL, OTHER, otherProblem, rateCardText, rateChoices, relabel, scheduleRows, STAGE0, STAGE0_LINE,
  termsStatements, type CommissionContent, type MasterSettings, type ScheduleStage, type ServiceConflict } from "@/lib/domain/commission-schedule";
import { formatHundredths, formatPence, parseHundredths } from "@/lib/domain/proposals";
import { serviceTemplates } from "@/lib/domain/service-templates";
import { SERVICES } from "@/lib/domain/project-numbering";

const H3 = "font-display text-base font-bold text-foreground";
const money = (p: number) => `${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;

/** A number box that keeps what is typed and only passes on a real amount; anything else is flagged and the last good value stays. */
function Num({ id, label, value, onChange, kind, disabled, min = 0 }: { id: string; label: string; value: number; onChange: (v: number) => void; kind: "hours" | "money" | "whole"; disabled?: boolean; min?: number }) {
  const show = (v: number) => (kind === "hours" ? formatHundredths(v) : kind === "money" ? money(v) : String(v));
  const [text, setText] = useState(show(value)); const [last, setLast] = useState(value);
  if (last !== value) { setLast(value); if (parse(text) !== value) setText(show(value)); }
  function parse(t: string): number | null { if (kind === "whole") return /^\d{1,4}$/.test(t.trim()) ? Number(t) : null; return parseHundredths(t.trim() || "0"); }
  const n = parse(text), bad = n === null || n < min;
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input id={id} inputMode="decimal" value={text} disabled={disabled} aria-invalid={bad} onChange={(e) => { setText(e.target.value); const v = parse(e.target.value); if (v !== null && v >= min) { setLast(v); onChange(v); } }} />
      {bad ? <p className="text-xs text-destructive">{n === null ? "Enter a number." : kind === "hours" ? `At least ${formatHundredths(min)} hours.` : "Too low."}</p> : null}
    </div>
  );
}
const Txt = ({ id, label, value, onChange, rows }: { id: string; label: string; value: string; onChange: (v: string) => void; rows?: number }) => (
  <div className="space-y-1"><Label htmlFor={id} className="text-xs">{label}</Label>
    {rows ? <Textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} /> : <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />}</div>
);
/** A dropdown from the master lists where "Other" asks for its detail. The stored value is the plain text either way. */
function Choice({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  const listed = options.includes(value) && value !== OTHER;
  const [other, setOther] = useState(!listed && value !== "");
  const problem = other ? otherProblem(OTHER, value) : null;
  return (
    <div className="space-y-1"><Label htmlFor={id} className="text-xs">{label}</Label>
      <select id={id} className={SELECT} value={other ? OTHER : value} onChange={(e) => { if (e.target.value === OTHER) { setOther(true); onChange(""); } else { setOther(false); onChange(e.target.value); } }}>
        <option value="">Not stated</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}{options.includes(OTHER) ? null : <option value={OTHER}>{OTHER}</option>}</select>
      {other ? <><Input aria-label={`${label}: other detail`} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!problem} />{problem ? <p className="text-xs text-destructive">{problem}</p> : null}</> : null}
    </div>
  );
}

interface Props { value: CommissionContent; onChange: (v: CommissionContent) => void; master: MasterSettings; agreement: AgreementText | null; reference: string | null; clientName: string; canPrefill: boolean; onPrefill: () => void; onExclusions: (lines: string[]) => void; disabled: boolean }

/**
 * One client schedule: stage | scope | deliverable | hours | rate | fee, with a generated fee summary. Stage 0 set-up is always there once, at exactly
 * two hours. Total hours include it. Delivery can be left as one subtotal or split by stage and grade, which must add up before the proposal is issued.
 */
export function ScheduleEditor({ value: m, onChange, master, agreement, reference, clientName, canPrefill, onPrefill, onExclusions, disabled }: Props) {
  const [conflicts, setConflicts] = useState<ServiceConflict[]>([]);
  const a = allowance(m), detailed = m.mode === "detailed", rows = scheduleRows(m), choices = rateChoices({ grades: m.rate_card.length ? m.rate_card : master.grades, founder_rate: master.founder_rate });
  const set = (patch: Partial<CommissionContent>) => onChange({ ...m, ...patch });
  const setStage = (i: number, patch: Partial<ScheduleStage>) => set({ stages: m.stages.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => { const next = [...m.stages]; const [x] = next.splice(i, 1); next.splice(i + d, 0, x!); set({ stages: relabel(next) }); };
  const fill = () => { const r = combineServices(m.services, serviceTemplates(master.services)); set({ stages: r.stages }); setConflicts(r.conflicts); onExclusions(r.exclusions); };
  const problems = commissionProblems(m), gaps = agreementGaps(m, { reference, clientName });
  const software = master.options["software"] ?? [];
  const profile = master.contracts.find((c) => m.contract.form.startsWith(c.label)) ?? null;
  return (
    <fieldset disabled={disabled} className="space-y-5">
      <div>
        <h3 className={H3}>Services</h3>
        <p className="mt-1 text-sm text-muted-foreground">Choose one or more services, then fill the stages from their templates. Everything stays editable, and set-up is charged once however many you choose.</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm" role="group" aria-label="Services">
          {SERVICES.filter((s) => serviceTemplates(master.services)[s.code]).map((s) => (
            <label key={s.code} className="flex items-center gap-1.5 text-foreground"><input type="checkbox" className="size-4 accent-primary" checked={m.services.includes(s.code)}
              onChange={(e) => set({ services: e.target.checked ? [...m.services, s.code] : m.services.filter((c) => c !== s.code) })} />{s.code} · {s.label}</label>
          ))}
        </div>
        <Button type="button" size="sm" variant="outline" className="mt-2" disabled={!m.services.length} onClick={fill}>{m.stages.length ? "Replace stages from the chosen services" : "Fill stages from the chosen services"}</Button>
        {conflicts.length ? <div role="alert" className="mt-2 rounded-md border border-warning/50 bg-warning/10 p-2 text-sm text-foreground">These services disagree. The work has been kept in and the exclusion left out; check that is what you intend:
          <ul className="list-disc pl-5">{conflicts.map((c) => <li key={c.key}>“{c.title}” is included, but {c.excludedBy} normally excludes it.</li>)}</ul></div> : null}
      </div>
      <div>
        <h3 className={H3}>Dates</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="cs-start" className="text-xs">Commencement</Label><Input id="cs-start" type="date" value={m.dates.commencement} onChange={(e) => set({ dates: { ...m.dates, commencement: e.target.value } })} /></div>
          <div className="space-y-1"><Label htmlFor="cs-finish" className="text-xs">Completion</Label><Input id="cs-finish" type="date" value={m.dates.completion} onChange={(e) => set({ dates: { ...m.dates, completion: e.target.value } })} /></div>
        </div>
      </div>
      <div>
        <h3 className={H3}>Hours and rate</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-4">
          <Num id="cs-total" label="Total hours (includes 2 set-up hours)" kind="hours" min={STAGE0.qty} value={m.total_qty} onChange={(v) => set({ total_qty: v })} />
          <Num id="cs-rate" label="Agreed hourly rate (£)" kind="money" value={m.rate} onChange={(v) => set({ rate: v, rate_label: "" })} />
          <div className="space-y-1"><Label htmlFor="cs-rate-pick" className="text-xs">Or take a rate from the rate card</Label>
            <select id="cs-rate-pick" className={SELECT} value="" onChange={(e) => { const c = choices[Number(e.target.value)]; if (c) set({ rate: c.rate, rate_label: c.label }); }}>
              <option value="">{choices.length ? "Choose a rate" : "No rate card set"}</option>{choices.map((c, i) => <option key={c.label} value={i}>{c.label} · {formatPence(c.rate)}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="cs-mode" className="text-xs">Delivery hours</Label>
            <select id="cs-mode" className={SELECT} value={m.mode} onChange={(e) => set({ mode: e.target.value as CommissionContent["mode"] })}><option value="simple">One total, not split by stage</option><option value="detailed">Split by stage and grade</option></select></div>
        </div>
        <p className="mt-2 text-sm text-foreground" role="status" aria-label="Hours allowance">Set-up {formatHundredths(a.setup)} h · delivery allowance {formatHundredths(Math.max(a.delivery, 0))} h{detailed ? ` · allocated ${formatHundredths(a.allocated)} h · ${a.remaining < 0 ? `over by ${formatHundredths(-a.remaining)} h` : `remaining ${formatHundredths(a.remaining)} h`}` : ""}</p>
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className={H3}>Schedule</h3>
          <Button type="button" size="sm" variant="outline" onClick={() => set({ stages: relabel([...m.stages, { label: "", title: "", scope: "", deliverable: "", grade: "", qty: 0, rate: detailed ? m.rate : 0 }]) })}><Plus className="size-4" aria-hidden />Add stage</Button></div>
        <ol className="mt-2 space-y-3" aria-label="Schedule">
          <li className="rounded-md border border-border p-3" aria-label={STAGE0_LINE}>
            <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-medium text-foreground">{STAGE0_LINE}</p><p className="font-mono text-sm text-foreground">{formatHundredths(STAGE0.qty)} h × {formatPence(m.rate)} = {formatPence(rows[0]!.fee ?? 0)}</p></div>
            <p className="text-xs text-muted-foreground">Fixed at two hours, once for the whole commission, at the agreed rate. It is part of the total hours.</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-2"><Txt id="cs-s0-scope" label="Scope" rows={2} value={m.stage0_scope} onChange={(v) => set({ stage0_scope: v })} /><Txt id="cs-s0-del" label="Deliverable" rows={2} value={m.stage0_deliverable} onChange={(v) => set({ stage0_deliverable: v })} /></div>
          </li>
          {m.stages.map((s, i) => (
            <li key={i} className="rounded-md border border-border p-3" aria-label={`${s.label || `Stage ${i + 1}`}`}>
              <div className="grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto]">
                <Txt id={`cs-${i}-label`} label="Stage" value={s.label} onChange={(v) => setStage(i, { label: v })} />
                <Txt id={`cs-${i}-title`} label="Title" value={s.title} onChange={(v) => setStage(i, { title: v })} />
                <div className="flex items-end gap-1">
                  <Button type="button" size="sm" variant="outline" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${s.label || "stage"} up`}><ArrowUp className="size-4" aria-hidden /></Button>
                  <Button type="button" size="sm" variant="outline" disabled={i === m.stages.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${s.label || "stage"} down`}><ArrowDown className="size-4" aria-hidden /></Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => set({ stages: relabel(m.stages.filter((_, k) => k !== i)) })} aria-label={`Remove ${s.label || "stage"}`}><Trash2 className="size-4" aria-hidden /></Button>
                </div>
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-2"><Txt id={`cs-${i}-scope`} label="Scope" rows={3} value={s.scope} onChange={(v) => setStage(i, { scope: v })} /><Txt id={`cs-${i}-del`} label="Deliverable" rows={3} value={s.deliverable} onChange={(v) => setStage(i, { deliverable: v })} /></div>
              {detailed ? (
                <div className="mt-2 grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1"><Label htmlFor={`cs-${i}-grade`} className="text-xs">Grade</Label>
                    <select id={`cs-${i}-grade`} className={SELECT} value={s.grade} onChange={(e) => { const g = m.rate_card.find((x) => x.grade === e.target.value); setStage(i, { grade: e.target.value, ...(g ? { rate: g.rate } : {}) }); }}>
                      <option value="">Agreed rate</option>{m.rate_card.map((g) => <option key={g.grade} value={g.grade}>{g.grade}</option>)}</select></div>
                  <Num id={`cs-${i}-qty`} label="Hours" kind="hours" value={s.qty} onChange={(v) => setStage(i, { qty: v, ...(s.rate === 0 ? { rate: m.rate } : {}) })} />
                  <Num id={`cs-${i}-rate`} label="Rate (£)" kind="money" value={s.rate} onChange={(v) => setStage(i, { rate: v })} />
                  <p className="self-end pb-2 font-mono text-sm text-foreground">{rows[i + 1]?.fee != null ? formatPence(rows[i + 1]!.fee!) : "No hours"}</p>
                </div>
              ) : null}
            </li>
          ))}
          {a.remaining > 0 ? <li className="rounded-md border border-dashed border-border p-3 text-sm" aria-label="Delivery subtotal"><div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-medium text-foreground">{rows.at(-1)!.stage}</p>
            <p className="font-mono text-foreground">{formatHundredths(a.remaining)} h × {formatPence(m.rate)} = {formatPence(rows.at(-1)!.fee ?? 0)}</p></div></li> : null}
        </ol>
        <p className="mt-3 rounded-md bg-muted/50 p-3 text-sm font-medium text-foreground" role="status" aria-label="Fee summary">{feeSummary(m)}</p>
        {problems.length ? <ul className="mt-2 list-disc pl-5 text-sm text-foreground" aria-label="Schedule checks">{problems.map((p) => <li key={p}>{COMMISSION_PROBLEM[p] ?? p}</li>)}</ul> : null}
      </div>
      <div>
        <h3 className={H3}>Commercial terms for this proposal</h3>
        <p className="mt-1 text-sm text-muted-foreground">Started from the master settings. Changes here apply to this proposal only.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="cs-invoice" className="text-xs">Invoices</Label>
            <select id="cs-invoice" className={SELECT} value={m.terms.invoice} onChange={(e) => set({ terms: { ...m.terms, invoice: e.target.value as CommissionContent["terms"]["invoice"] } })}>{INVOICE_KINDS.map((k) => <option key={k} value={k}>{INVOICE_LABEL[k]}</option>)}</select></div>
          {m.terms.invoice === "custom" ? <Txt id="cs-invoice-detail" label="Describe the schedule (reads: “submitted …”)" value={m.terms.invoice_detail} onChange={(v) => set({ terms: { ...m.terms, invoice_detail: v } })} /> : null}
          <Num id="cs-pay" label="Payment days" kind="whole" value={m.terms.payment_days} onChange={(v) => set({ terms: { ...m.terms, payment_days: Math.min(v, 120) } })} />
          <Num id="cs-day" label="Working day (hours)" kind="hours" min={100} value={m.terms.day_qty} onChange={(v) => set({ terms: { ...m.terms, day_qty: Math.min(v, 2400) } })} />
          <Num id="cs-lunch" label="Lunch (minutes)" kind="whole" value={m.terms.lunch_minutes} onChange={(v) => set({ terms: { ...m.terms, lunch_minutes: Math.min(v, 180) } })} />
          <Num id="cs-mileage" label="Mileage (pence per mile)" kind="whole" value={m.terms.mileage_pence} onChange={(v) => set({ terms: { ...m.terms, mileage_pence: Math.min(v, 1000) } })} />
          <div className="sm:col-span-3"><Txt id="cs-overtime" label="Overtime" rows={2} value={m.terms.overtime} onChange={(v) => set({ terms: { ...m.terms, overtime: v } })} /></div>
          <div className="sm:col-span-3"><Txt id="cs-expenses" label="Other expenses" rows={2} value={m.terms.expenses} onChange={(v) => set({ terms: { ...m.terms, expenses: v } })} /></div>
        </div>
        <ul className="mt-2 space-y-1 text-sm text-muted-foreground" aria-label="Terms as printed">{termsStatements(m.terms).map((t) => <li key={t.label}><span className="font-medium text-foreground">{t.label}: </span>{t.text}</li>)}</ul>
        {m.rate_card.length ? (
          <div className="mt-3"><label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" className="size-4 accent-primary" checked={m.show_rate_card} onChange={(e) => set({ show_rate_card: e.target.checked })} />Show the complete rate card on the proposal</label>
            <ul className="mt-1 grid gap-x-6 text-sm text-muted-foreground sm:grid-cols-2" aria-label="Rate card">{m.rate_card.map((g) => <li key={g.grade} className="flex justify-between gap-3"><span>{g.grade}</span><span className="font-mono">{rateCardText(g)}</span></li>)}</ul></div>
        ) : null}
      </div>
      <div>
        <h3 className={H3}>Contract for the works</h3>
        <p className="mt-1 text-sm text-muted-foreground">The client's construction contract, which sets what programmes are needed. It is separate from Emerald Rock's own appointment.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Choice id="cs-form" label="Form of contract" value={m.contract.form} options={master.contracts.filter((c) => c.key !== "other").map((c) => c.label)} onChange={(v) => set({ contract: { ...m.contract, form: v } })} />
          <Txt id="cs-edition" label="Edition" value={m.contract.edition} onChange={(v) => set({ contract: { ...m.contract, edition: v } })} />
          <Txt id="cs-options" label="Options and secondary clauses" value={m.contract.options} onChange={(v) => set({ contract: { ...m.contract, options: v } })} />
          {profile?.terms.length ? <Choice id="cs-quotation" label="Programme or quotation basis" value={m.contract.quotation} options={profile.terms} onChange={(v) => set({ contract: { ...m.contract, quotation: v } })} />
            : <Txt id="cs-quotation" label="Programme or quotation basis" value={m.contract.quotation} onChange={(v) => set({ contract: { ...m.contract, quotation: v } })} />}
          <div className="sm:col-span-2"><Txt id="cs-amend" label="Amendments" rows={2} value={m.contract.amendments} onChange={(v) => set({ contract: { ...m.contract, amendments: v } })} /></div>
        </div>
        {profile?.note ? <p className="mt-1 text-xs text-muted-foreground">{profile.note}</p> : null}
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className={H3}>Client and project details</h3>
          {canPrefill ? <Button type="button" size="sm" variant="outline" onClick={onPrefill}>Fill from the onboarding form</Button> : null}</div>
        <p className="mt-1 text-sm text-muted-foreground">Taken once from the client's approved onboarding form where one is linked, and reused in the agreement and later stages.</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {CLIENT_KEYS.map((k) => k === "software" ? <Choice key={k} id={`cs-c-${k}`} label={CLIENT_LABEL[k]} value={m.client[k]} options={software} onChange={(v) => set({ client: { ...m.client, [k]: v } })} />
            : <Txt key={k} id={`cs-c-${k}`} label={CLIENT_LABEL[k]} {...(k === "registered_address" ? { rows: 2 } : {})} value={m.client[k]} onChange={(v) => set({ client: { ...m.client, [k]: v } })} />)}
        </div>
      </div>
      <div>
        <h3 className={H3}>Consultancy agreement</h3>
        {!agreement ? <p className="mt-1 text-sm text-muted-foreground">This business has no agreement text stored. The document will not include one.</p> : (
          <>
            <label className="mt-2 flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={!!m.agreement}
              onChange={(e) => { const { agreement: _old, ...rest } = m; onChange(e.target.checked ? { ...rest, agreement: { version: agreement.version, clauses: agreement.clauses } } : rest); }} />
              Include “{agreement.title}” (version {agreement.version}). Its wording cannot be edited here; the invoicing schedule, payment days, project number and client details above are merged in.</label>
            {m.agreement && m.agreement.version !== agreement.version ? <p className="mt-1 text-sm text-foreground">This draft holds version {m.agreement.version}; untick and tick again to take version {agreement.version}.</p> : null}
            {m.agreement && !agreement.reviewed_at ? <p role="alert" className="mt-2 rounded-md border border-warning/50 bg-warning/10 p-2 text-sm text-foreground">The clause numbering of this text was derived from an extract and has not been confirmed by a director. Drafts and previews work, but a final copy cannot be made until it is confirmed in Settings &gt; Commission settings. {agreement.source_note}</p> : null}
            {m.agreement && gaps.length ? <p className="mt-2 text-sm text-foreground">Still blank in the agreement: {gaps.join(", ")}.</p> : null}
          </>
        )}
      </div>
    </fieldset>
  );
}
