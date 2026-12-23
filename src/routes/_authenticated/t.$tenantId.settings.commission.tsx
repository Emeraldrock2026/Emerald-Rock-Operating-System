import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { StatusBadge } from "@/components/app/status-badge";
import { SELECT } from "@/components/opportunities/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { agreementQuery, guidanceQuery, masterQuery, reviewAgreement, saveGuidance, saveMaster } from "@/lib/commission-data";
import { friendlyError } from "@/lib/db-errors";
import { STAGES, STAGE_LABEL, type GuidanceContent, type Stage } from "@/lib/domain/commission";
import { INVOICE_KINDS, INVOICE_LABEL, type MasterSettings } from "@/lib/domain/commission-schedule";
import { formatTimestamp } from "@/lib/domain/dates";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { parseHundredths, VAT_LABEL } from "@/lib/domain/proposals";
import { templateProblem } from "@/lib/domain/service-templates";
import { ServiceTemplatesEditor } from "@/components/commission/service-templates-editor";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/commission")({
  head: () => ({
    meta: [
      { title: "Commission settings — Emerald Rock OS" },
      { name: "description", content: "Rate card, commercial defaults, contract profiles, stage guidance and agreement text for new proposals." },
      { property: "og:title", content: "Commission settings — Emerald Rock OS" },
      { property: "og:description", content: "Rate card, commercial defaults, contract profiles, stage guidance and agreement text for new proposals." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (<RequireModule module="commercial"><Gate /></RequireModule>),
});

function Gate() {
  const { ctx } = useTenant();
  if (!canSeeOpportunities(ctx.access)) return <NotPermitted title="Commission settings are for Owner/Admins">Rates and agreement text are commercial, so they are only available to an Owner/Admin with commercial access.</NotPermitted>;
  return <Page />;
}
const CARD = "rounded-lg border border-border bg-card p-4 sm:p-5";
const H2 = "font-display text-lg font-bold text-foreground";
const pounds = (p: number | null) => (p === null ? "" : `${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`);
const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);
interface GradeForm { grade: string; rate: string; max: string }

function Page() {
  const { tenantId, ctx } = useTenant();
  const qc = useQueryClient();
  const master = useQuery(masterQuery(tenantId));
  const [s, setS] = useState<MasterSettings | null>(null);
  const [grades, setGrades] = useState<GradeForm[]>([]); const [founder, setFounder] = useState("");
  const [error, setError] = useState<string>();
  useEffect(() => { if (master.data) { setS(master.data.settings); setGrades(master.data.settings.grades.map((g) => ({ grade: g.grade, rate: pounds(g.rate), max: pounds(g.max) }))); setFounder(pounds(master.data.settings.founder_rate)); } }, [master.data]);
  const save = useMutation({
    mutationFn: async () => {
      if (!s || !master.data) return;
      const out = grades.map((g) => ({ grade: g.grade.trim(), rate: parseHundredths(g.rate), max: g.max.trim() ? parseHundredths(g.max) : null }));
      if (out.some((g) => !g.grade || !g.rate || (g.max !== null && g.max < g.rate))) throw new Error("Each grade needs a name and an hourly rate above zero; a range runs from the lower to the higher figure.");
      const bad = templateProblem(s.services);
      if (bad) throw new Error(bad);
      const f = founder.trim() ? parseHundredths(founder) : null;
      if (founder.trim() && !f) throw new Error("Enter the negotiated rate as an amount, or leave it empty.");
      await saveMaster(tenantId, { ...s, grades: out.map((g) => ({ grade: g.grade, rate: g.rate!, max: g.max })), founder_rate: f }, master.data.version);
    },
    onSuccess: () => { setError(undefined); toast.success("Commission settings saved. Existing proposals are not changed."); },
    onError: (e) => { setError(friendlyError(e)); toast.error(friendlyError(e)); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] }),
  });
  if (master.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(master.error)}</p>;
  if (!s) return <p className="text-sm text-muted-foreground">Loading commission settings…</p>;
  const d = s.defaults, setD = (patch: Partial<MasterSettings["defaults"]>) => setS({ ...s, defaults: { ...d, ...patch } });
  const whole = (v: string, max: number) => Math.min(/^\d{1,4}$/.test(v) ? Number(v) : 0, max);
  return (
    <div className="space-y-6">
      <PageHeader title="Commission settings" description="Master settings for new proposals. Each proposal takes a copy it can change; nothing here alters a proposal that already exists, and nothing is changed retroactively." />
      <section className={CARD} aria-label="Rate card">
        <h2 className={H2}>Grade rate card</h2>
        <p className="mt-1 text-sm text-muted-foreground">Hourly rates in pounds, excluding VAT. A grade with a range (for example forensic work) offers both ends; the agreed rate on a proposal is always chosen explicitly.</p>
        <ul className="mt-3 space-y-2" aria-label="Grades">
          {grades.map((g, i) => (
            <li key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_auto]">
              <Input aria-label={`Grade ${i + 1}`} value={g.grade} maxLength={80} onChange={(e) => setGrades(grades.map((x, k) => (k === i ? { ...x, grade: e.target.value } : x)))} />
              <Input aria-label={`Hourly rate for grade ${i + 1}`} inputMode="decimal" value={g.rate} onChange={(e) => setGrades(grades.map((x, k) => (k === i ? { ...x, rate: e.target.value } : x)))} />
              <Input aria-label={`Upper rate for grade ${i + 1} (ranges only)`} placeholder="Range to" inputMode="decimal" value={g.max} onChange={(e) => setGrades(grades.map((x, k) => (k === i ? { ...x, max: e.target.value } : x)))} />
              <Button type="button" variant="outline" size="sm" onClick={() => setGrades(grades.filter((_, k) => k !== i))} aria-label={`Remove grade ${i + 1}`}><Trash2 className="size-4" aria-hidden /></Button>
            </li>
          ))}
          {!grades.length ? <li className="text-sm text-muted-foreground">No grades yet. Proposals can still use a typed agreed rate.</li> : null}
        </ul>
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setGrades([...grades, { grade: "", rate: "", max: "" }])}><Plus className="size-4" aria-hidden />Add grade</Button>
        <div className="mt-3 max-w-xs space-y-1"><Label htmlFor="cm-founder">Founder negotiated rate (optional)</Label><Input id="cm-founder" inputMode="decimal" value={founder} onChange={(e) => setFounder(e.target.value)} /></div>
      </section>
      <section className={CARD} aria-label="Commercial defaults">
        <h2 className={H2}>Commercial defaults</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="cm-invoice">Invoices</Label><select id="cm-invoice" className={SELECT} value={d.invoice} onChange={(e) => setD({ invoice: e.target.value as typeof d.invoice })}>{INVOICE_KINDS.map((k) => <option key={k} value={k}>{INVOICE_LABEL[k]}</option>)}</select></div>
          {d.invoice === "custom" ? <div className="space-y-1"><Label htmlFor="cm-invoice-detail">Describe the schedule</Label><Input id="cm-invoice-detail" value={d.invoice_detail} onChange={(e) => setD({ invoice_detail: e.target.value })} /></div> : null}
          <div className="space-y-1"><Label htmlFor="cm-pay">Payment days</Label><Input id="cm-pay" inputMode="numeric" value={String(d.payment_days)} onChange={(e) => setD({ payment_days: whole(e.target.value, 120) })} /></div>
          <div className="space-y-1"><Label htmlFor="cm-valid">Proposal validity (days)</Label><Input id="cm-valid" inputMode="numeric" value={String(d.valid_days)} onChange={(e) => setD({ valid_days: Math.max(whole(e.target.value, 365), 1) })} /></div>
          <div className="space-y-1"><Label htmlFor="cm-vat">VAT</Label><select id="cm-vat" className={SELECT} value={d.vat} onChange={(e) => setD({ vat: e.target.value as typeof d.vat })}>{(Object.keys(VAT_LABEL) as (keyof typeof VAT_LABEL)[]).map((k) => <option key={k} value={k}>{VAT_LABEL[k]}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="cm-day">Working day (hours)</Label><Input id="cm-day" inputMode="numeric" value={String(d.day_qty / 100)} onChange={(e) => setD({ day_qty: Math.max(whole(e.target.value, 24), 1) * 100 })} /></div>
          <div className="space-y-1"><Label htmlFor="cm-lunch">Lunch (minutes)</Label><Input id="cm-lunch" inputMode="numeric" value={String(d.lunch_minutes)} onChange={(e) => setD({ lunch_minutes: whole(e.target.value, 180) })} /></div>
          <div className="space-y-1"><Label htmlFor="cm-mileage">Mileage (pence per mile)</Label><Input id="cm-mileage" inputMode="numeric" value={String(d.mileage_pence)} onChange={(e) => setD({ mileage_pence: whole(e.target.value, 1000) })} /></div>
          <div className="space-y-1 sm:col-span-3"><Label htmlFor="cm-overtime">Overtime</Label><Textarea id="cm-overtime" rows={2} value={d.overtime} onChange={(e) => setD({ overtime: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-3"><Label htmlFor="cm-expenses">Other expenses</Label><Textarea id="cm-expenses" rows={2} value={d.expenses} onChange={(e) => setD({ expenses: e.target.value })} /></div>
        </div>
      </section>
      <section className={CARD} aria-label="Service templates">
        <h2 className={H2}>Service templates</h2>
        <p className="mt-1 text-sm text-muted-foreground">The stages, scope and deliverables a new proposal starts from for each service, and the work normally excluded. A proposal copies the template when its stages are filled, so changes here never alter a proposal or final copy that already exists.</p>
        <ServiceTemplatesEditor own={s.services} onChange={(services) => setS({ ...s, services })} />
      </section>
      <section className={CARD} aria-label="Dropdown lists">
        <h2 className={H2}>Dropdown lists</h2>
        <p className="mt-1 text-sm text-muted-foreground">One choice per line. Where a list has “Other”, choosing it always asks for the detail.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {Object.keys(s.options).map((k) => <div key={k} className="space-y-1"><Label htmlFor={`cm-opt-${k}`}>{k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}</Label>
            <Textarea id={`cm-opt-${k}`} rows={5} defaultValue={s.options[k]!.join("\n")} onBlur={(e) => setS({ ...s, options: { ...s.options, [k]: lines(e.target.value) } })} /></div>)}
        </div>
      </section>
      <section className={CARD} aria-label="Contract profiles">
        <h2 className={H2}>Contract profiles</h2>
        <p className="mt-1 text-sm text-muted-foreground">The client's construction contract and the programmes it asks for. This is separate from Emerald Rock's own appointment. Edition, options and amendments are recorded on each proposal.</p>
        <ul className="mt-3 space-y-3" aria-label="Contract profiles">
          {s.contracts.map((c, i) => (
            <li key={c.key} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor={`cm-c-${i}`}>Form of contract</Label><Input id={`cm-c-${i}`} value={c.label} maxLength={80} onChange={(e) => setS({ ...s, contracts: s.contracts.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /></div>
              <div className="space-y-1"><Label htmlFor={`cm-ct-${i}`}>Programme and quotation types (one per line)</Label><Textarea id={`cm-ct-${i}`} rows={3} defaultValue={c.terms.join("\n")} onBlur={(e) => setS({ ...s, contracts: s.contracts.map((x, k) => (k === i ? { ...x, terms: lines(e.target.value) } : x)) })} /></div>
              <div className="space-y-1 sm:col-span-2"><Label htmlFor={`cm-cn-${i}`}>Note</Label><Input id={`cm-cn-${i}`} value={c.note} maxLength={600} onChange={(e) => setS({ ...s, contracts: s.contracts.map((x, k) => (k === i ? { ...x, note: e.target.value } : x)) })} /></div>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setS({ ...s, contracts: [...s.contracts, { key: `profile_${s.contracts.length + 1}_${Date.now() % 100000}`, label: "New contract profile", terms: [], note: "" }] })}><Plus className="size-4" aria-hidden />Add contract profile</Button>
      </section>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save commission settings"}</Button>
      <GuidanceEditor tenantId={tenantId} />
      <AgreementCard tenantId={tenantId} timezone={ctx.tenant?.timezone ?? "Europe/London"} />
    </div>
  );
}

function GuidanceEditor({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const q = useQuery(guidanceQuery(tenantId));
  const [stage, setStage] = useState<Stage>("enquiry");
  const [c, setC] = useState<GuidanceContent | null>(null);
  const current = q.data?.[stage];
  useEffect(() => { if (current) setC(current.content); }, [current]);
  const save = useMutation({
    mutationFn: async () => { if (c && current) await saveGuidance(tenantId, stage, { ...c, checklist: c.checklist.filter((x) => x.text.trim()) }, current.version); },
    onSuccess: () => toast.success("Guidance saved as a new version. Earlier versions are kept."), onError: (e) => toast.error(friendlyError(e)), onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] }),
  });
  return (
    <section className={CARD} aria-label="Stage guidance">
      <h2 className={H2}>Stage guidance (crib cards)</h2>
      <p className="mt-1 text-sm text-muted-foreground">Shown behind the 🧠 button at each stage. Mandatory checks must be ticked before a commission can leave that stage.</p>
      <div className="mt-3 max-w-xs space-y-1"><Label htmlFor="cm-g-stage">Stage</Label><select id="cm-g-stage" className={SELECT} value={stage} onChange={(e) => setStage(e.target.value as Stage)}>{STAGES.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}</select></div>
      {!c || !current ? <p className="mt-3 text-sm text-muted-foreground">{q.error ? friendlyError(q.error) : "Loading…"}</p> : (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">{current.version === 0 ? "Starting guidance (not yet edited)." : `Version ${current.version}.`}</p>
          <div className="space-y-1"><Label htmlFor="cm-g-text">Guidance</Label><Textarea id="cm-g-text" rows={4} value={c.guidance} maxLength={2000} onChange={(e) => setC({ ...c, guidance: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="cm-g-example">Example</Label><Textarea id="cm-g-example" rows={3} value={c.example} maxLength={1500} onChange={(e) => setC({ ...c, example: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="cm-g-pitfalls">Pitfalls (one per line)</Label><Textarea id="cm-g-pitfalls" rows={3} value={c.pitfalls.join("\n")} onChange={(e) => setC({ ...c, pitfalls: e.target.value.split("\n") })} onBlur={(e) => setC({ ...c, pitfalls: lines(e.target.value) })} /></div>
          <p className="text-sm font-medium text-foreground">Checklist</p>
          <ul className="space-y-2" aria-label="Checklist items">
            {c.checklist.map((x, i) => (
              <li key={x.key} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <Input aria-label={`Check ${i + 1}`} value={x.text} maxLength={300} onChange={(e) => setC({ ...c, checklist: c.checklist.map((y, k) => (k === i ? { ...y, text: e.target.value } : y)) })} />
                <label className="flex items-center gap-1.5 text-sm text-foreground"><input type="checkbox" className="size-4 accent-primary" checked={x.mandatory} onChange={(e) => setC({ ...c, checklist: c.checklist.map((y, k) => (k === i ? { ...y, mandatory: e.target.checked } : y)) })} />Mandatory</label>
                <Button type="button" variant="outline" size="sm" onClick={() => setC({ ...c, checklist: c.checklist.filter((_, k) => k !== i) })} aria-label={`Remove check ${i + 1}`}><Trash2 className="size-4" aria-hidden /></Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setC({ ...c, checklist: [...c.checklist, { key: `item_${Date.now().toString(36)}`, text: "", mandatory: true }] })}><Plus className="size-4" aria-hidden />Add check</Button>
            <Button type="button" size="sm" disabled={save.isPending || !c.guidance.trim()} onClick={() => save.mutate()}>Save guidance for {STAGE_LABEL[stage]}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function AgreementCard({ tenantId, timezone }: { tenantId: string; timezone: string }) {
  const qc = useQueryClient();
  const q = useQuery(agreementQuery(tenantId));
  const [ok, setOk] = useState(false);
  const review = useMutation({ mutationFn: async () => { if (q.data) await reviewAgreement(tenantId, q.data.version); }, onSuccess: () => toast.success("Clause numbering confirmed. Proposals can now be finalised with this text."), onError: (e) => toast.error(friendlyError(e)), onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] }) });
  const a = q.data;
  return (
    <section className={CARD} aria-label="Agreement text">
      <h2 className={H2}>Agreement text</h2>
      {q.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(q.error)}</p> : q.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : !a ? <p className="mt-2 text-sm text-muted-foreground">No agreement text is stored for this business. Proposals are made without one.</p> : (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-2"><p className="text-sm text-foreground">{a.title} · version {a.version}</p>
            <StatusBadge tone={a.reviewed_at ? "ok" : "pending"}>{a.reviewed_at ? `Numbering confirmed ${formatTimestamp(a.reviewed_at, timezone)}` : "Clause numbering needs a director's review"}</StatusBadge></div>
          {a.source_note ? <p className="mt-2 rounded-md border border-warning/50 bg-warning/10 p-2 text-sm text-foreground">{a.source_note}</p> : null}
          <p className="mt-2 text-sm text-muted-foreground">Words in double braces, such as {"{{invoice_frequency}}"}, are filled in on each proposal from its own invoicing schedule, payment days, project number and client details. The wording itself is not editable on a proposal.</p>
          <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-foreground">Read the {a.clauses.length} clauses</summary>
            <ol className="mt-2 space-y-1.5" aria-label="Clauses">{a.clauses.map((c, i) => <li key={i} className={c.level === 0 ? "font-medium text-foreground" : c.level === 2 ? "pl-8 text-muted-foreground" : "pl-4 text-muted-foreground"}>{c.ref ? <span className="mr-2 font-mono text-xs text-foreground">{c.ref}</span> : null}{c.text}</li>)}</ol></details>
          {!a.reviewed_at ? (
            <div className="mt-3 space-y-2">
              <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={ok} onChange={(e) => setOk(e.target.checked)} />I have checked every clause number and cross-reference against the signed master document.</label>
              <Button size="sm" disabled={!ok || review.isPending} onClick={() => review.mutate()}>Confirm clause numbering</Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
