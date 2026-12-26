import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { hrs } from "@/components/time/sheet-view";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { agreedRateNotes, timeRuleText } from "@/lib/domain/fees";
import { checkDraftDates, clientOptions, defaultDueDate, DRAFT_STATUS_LABEL, feeWarning, lastMonthRange, previewDraft, type DraftStatus, type EligibleProject } from "@/lib/domain/invoicing";
import { categoryLabel } from "@/lib/domain/expenses";
import { csvExportBlock, draftMoney, moneyProblems, vatLabel } from "@/lib/domain/invoice-money";
import { financeKey } from "@/lib/finance-data";
import { createInvoiceDraft, invoiceDraftQuery, invoiceDraftsQuery, invoiceEligibleQuery, setInvoiceDraftStatus, type DraftLine, type InvoiceDraft } from "@/lib/invoice-data";
import { useTenant } from "@/lib/use-tenant";
import { EvidencePack } from "./evidence-pack";
import { FinalInvoice } from "./final-invoice";
import { ExportHistory, XeroExport } from "./xero-export";

const gbp = (n: number) => formatGBP(n).replace("-", "−");
const perHour = (n: number | null) => (n === null ? "No rate" : `${gbp(n)}/h`);
const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";
const TONE: Record<DraftStatus, "pending" | "ok" | "off"> = { draft: "pending", reviewed: "ok", void: "off" };
const INTERNAL = "An internal draft only. Nothing is sent to the client, posted to accounts or marked as paid.";
const dateRange = (a: string, b: string) => (a === b ? formatDateGB(a) : `${formatDateGB(a)} to ${formatDateGB(b)}`);

export function Invoices({ draftId }: { draftId: string | undefined }) {
  return draftId ? <DraftView draftId={draftId} /> : <Prepare />;
}

function Field({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className={`break-words tabular-nums text-foreground ${strong ? "font-semibold" : ""}`}>{value}</dd></div>;
}

/* ---------- Prepare ---------- */

function Prepare() {
  const { tenantId, ctx } = useTenant();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const [range, setRange] = useState(() => lastMonthRange(today));
  const [clientId, setClientId] = useState("all");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [po, setPo] = useState("");
  const [note, setNote] = useState("");
  const due = dueDate ?? (invoiceDate ? defaultDueDate(invoiceDate) : "");
  const errors = checkDraftDates({ from: range.from, to: range.to, invoiceDate, dueDate: due });
  const rangeOk = !errors.from && !errors.to;
  const eligible = useQuery({ ...invoiceEligibleQuery(tenantId, range.from, range.to), enabled: rangeOk });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const projects = eligible.data?.projects ?? [];
  const clients = clientOptions(projects);
  const shown = projects.filter((p) => clientId === "all" || p.client_id === clientId);
  const project = shown.find((p) => p.project_id === projectId) ?? null;
  const preview = project ? previewDraft(project.lines, typed) : null;
  const warning = project && preview ? feeWarning(project.agreed_fee, project.drafted_value, preview.value) : null;
  // A new id whenever what would be drafted changes; a repeated confirm of the same thing reuses it.
  const requestId = useMemo(() => crypto.randomUUID(), [projectId, range.from, range.to, invoiceDate, due, po, note, JSON.stringify(preview?.overrides ?? [])]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string | null) => { setProjectId(id); setTyped({}); };

  const create = useMutation({
    mutationFn: () => {
      if (!project || !preview || preview.value === null) throw new Error("INVOICE_RATE_MISSING: rates are missing");
      return createInvoiceDraft(tenantId, {
        projectId: project.project_id, from: range.from, to: range.to, invoiceDate, dueDate: due, poReference: po.trim(), note: note.trim(),
        overrides: preview.overrides, lines: preview.lineCount, hours: preview.hours, value: preview.value, lineIds: project.lines.map((l) => l.line_id), requestId,
      });
    },
    onSuccess: (id) => {
      toast.success("Draft created. Nothing has been sent or posted.");
      void queryClient.invalidateQueries({ queryKey: financeKey(tenantId) });
      void navigate({ to: "/t/$tenantId/finance", params: { tenantId }, search: { view: "invoices", draft: id } });
    },
    onError: (e) => { toast.error(friendlyError(e)); void queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }); },
  });
  const timeCovered = project?.time_rule?.mode === "blocked";
  const canCreate = !timeCovered && !!project?.client_id && !!preview && preview.value !== null && preview.lineCount > 0 && !errors.invoiceDate && !errors.dueDate;

  return (
    <div className="space-y-6">
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        <p>Prepare an invoice draft for hourly work, one project at a time, from approved chargeable timesheet hours at each person's charge-out rate on the day worked. Each hour can sit on only one live draft.</p>
        <p className="font-medium text-foreground">{INTERNAL}</p>
      </div>

      <section aria-labelledby="inv-step-1" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
        <h2 id="inv-step-1" className="font-display text-base font-bold text-foreground">1. Dates and client</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="inv-from">Work From</Label>
            <Input id="inv-from" type="date" value={range.from} max={range.to || undefined} aria-invalid={!!errors.from} onChange={(e) => { setRange({ ...range, from: e.target.value }); pick(null); }} />
            {errors.from ? <p className="text-xs text-destructive">{errors.from}</p> : null}
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="inv-to">Work To</Label>
            <Input id="inv-to" type="date" value={range.to} min={range.from || undefined} aria-invalid={!!errors.to} onChange={(e) => { setRange({ ...range, to: e.target.value }); pick(null); }} />
            {errors.to ? <p className="text-xs text-destructive">{errors.to}</p> : null}
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="inv-client">Client</Label>
            <Select value={clientId} onValueChange={(v) => { setClientId(v); pick(null); }}>
              <SelectTrigger id="inv-client" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All clients with hours to draft</SelectItem>
                {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      <section aria-labelledby="inv-step-2" className="space-y-3">
        <h2 id="inv-step-2" className="font-display text-base font-bold text-foreground">2. Project</h2>
        {!rangeOk ? <p className="text-sm text-muted-foreground">Choose the dates above to see what can be drafted.</p>
          : eligible.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : eligible.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(eligible.error)}</p>
          : eligible.data && !eligible.data.time_enabled ? (
            <div role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
              <p className="font-semibold text-foreground">Timesheets isn't switched on for this business</p>
              <p className="mt-1 text-muted-foreground">There is no approved time to draft from. Existing drafts are still listed below.</p>
            </div>
          ) : shown.length === 0 ? (
            <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">
              No approved chargeable hours are waiting to be drafted for {dateRange(range.from, range.to)}{clientId === "all" ? "" : " for this client"}. Hours appear here once a timesheet is approved, and leave once they are on a draft.
            </p>
          ) : (
            <ul className="space-y-3" aria-label="Projects with hours to draft">
              {shown.map((p) => <ProjectRow key={p.project_id} p={p} selected={p.project_id === projectId} onPick={() => pick(p.project_id === projectId ? null : p.project_id)} />)}
            </ul>
          )}
      </section>

      {project && preview ? (
        <section aria-labelledby="inv-step-3" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
          <div>
            <h2 id="inv-step-3" className="font-display text-base font-bold text-foreground">3. Check and create the draft</h2>
            <p className="mt-1 break-words text-sm text-muted-foreground">{project.reference} {project.name} · {project.client_name ?? "No client"} · work {dateRange(range.from, range.to)}</p>
          </div>

          {project.time_rule ? (
            <p role="status" data-testid="time-rule" className={`rounded-lg border px-4 py-3 text-sm ${timeCovered ? "border-warning/40 bg-warning-surface text-warning-foreground" : "border-border bg-muted text-foreground"}`}>
              <span className="font-semibold">{timeCovered ? "These hours can't be drafted. " : project.time_rule.mode === "employee" ? "" : "Agreed rate. "}</span>{timeRuleText(project.time_rule)}
              {timeCovered ? <>{" "}Draft the agreed charges in{" "}<Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "fees" }} className="font-semibold underline underline-offset-2">Fees And Variations</Link>; rechargeable expenses are drafted from Billing.</> : null}
            </p>
          ) : null}
          {preview.missingHours > 0 ? (
            <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
              {hrs(preview.missingHours)} have no charge rate for the day worked. Nothing is assumed: set the rate in{" "}
              <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className="font-semibold underline underline-offset-2">Rates and costs</Link>, or type a rate for this draft below.
            </p>
          ) : null}
          {project.lines.some((l) => l.exported_before) ? (
            <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
              <span className="font-semibold">{`${project.lines.filter((l) => l.exported_before).length} of these time entries were on a draft that was exported for Xero and later voided.`}</span> Check that the earlier invoice has been removed or credited in Xero before billing these hours again.
            </p>
          ) : null}
          {warning ? (
            <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
              <span className="font-semibold">Above the agreed fee by {gbp(warning.over)}.</span> This draft ({gbp(preview.value ?? 0)}) plus {gbp(warning.drafted)} already on live drafts comes to {gbp(warning.total)} against an agreed fee of {gbp(warning.fee)}. The draft is not capped or changed; check what the client has agreed before going further.
            </p>
          ) : null}

          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Hours by person and rate">
            <table className="w-full min-w-[42rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Person</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Worked</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Hours</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Standard Rate</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Rate For This Draft (£/h)</th>
                  <th scope="col" className="py-2 text-right font-medium">Value Ex VAT</th>
                </tr>
              </thead>
              <tbody>
                {preview.groups.map((g) => (
                  <tr key={g.key} className="border-b border-border align-top">
                    <th scope="row" className="py-2 pr-3 font-medium text-foreground">{g.employee_name}</th>
                    <td className="py-2 pr-3 text-muted-foreground">{dateRange(g.from, g.to)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{hrs(g.hours)}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums ${g.standardRate === null ? "text-warning-foreground" : ""}`}>{perHour(g.standardRate)}</td>
                    <td className="py-2 pr-3">
                      {g.agreed ? <p className="text-sm text-muted-foreground">Agreed rate, fixed by the fee agreement</p> : <>
                      <Input inputMode="decimal" autoComplete="off" className="h-9 w-28" value={typed[g.key] ?? ""} placeholder={g.standardRate === null ? "" : String(g.standardRate)}
                        aria-label={`Rate for this draft for ${g.employee_name}${g.standardRate === null ? ", no standard rate" : `, standard ${g.standardRate}`}`} aria-invalid={!!g.error}
                        onChange={(e) => setTyped({ ...typed, [g.key]: e.target.value })} />
                      {g.error ? <p className="mt-1 text-xs text-destructive">{g.error}</p> : g.overridden ? <p className="mt-1 text-xs text-muted-foreground">Changed for this draft only</p> : null}</>}
                    </td>
                    <td className={`py-2 text-right tabular-nums ${g.value === null ? "text-muted-foreground" : "font-medium"}`}>{g.value === null ? "Rate needed" : gbp(g.value)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={2} className="py-2 pr-3 font-semibold text-foreground">Total</th>
                  <td className="py-2 pr-3 text-right font-semibold tabular-nums">{hrs(preview.hours)}</td>
                  <td colSpan={2} />
                  <td className={`py-2 text-right tabular-nums ${preview.value === null ? "text-muted-foreground" : "font-semibold"}`}>{preview.value === null ? "Withheld" : gbp(preview.value)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Leave a rate box empty to use the standard rate. A typed rate applies to this draft only and doesn't change Rates and costs. Values exclude VAT.</p>

          <details className="text-sm">
            <summary className="cursor-pointer font-semibold text-foreground">{`Source Timesheet Entries (${preview.lineCount})`}</summary>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead><tr className="border-b border-border text-xs text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-medium">Date</th><th scope="col" className="py-2 pr-3 font-medium">Person</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Hours</th><th scope="col" className="py-2 font-medium">Client Narrative</th>
                </tr></thead>
                <tbody>
                  {project.lines.map((l) => (
                    <tr key={l.line_id} className="border-b border-border last:border-0">
                      <td className="py-2 pr-3 tabular-nums">{formatDateGB(l.work_date)}</td><td className="py-2 pr-3">{l.employee_name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{hrs(l.hours)}</td><td className="py-2 break-words text-muted-foreground">{l.narrative || "None written"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="inv-date">Invoice Date</Label>
              <Input id="inv-date" type="date" value={invoiceDate} aria-invalid={!!errors.invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              {errors.invoiceDate ? <p className="text-xs text-destructive">{errors.invoiceDate}</p> : null}
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="inv-due">Due Date</Label>
              <Input id="inv-due" type="date" value={due} min={invoiceDate || undefined} aria-invalid={!!errors.dueDate} aria-describedby="inv-due-hint" onChange={(e) => setDueDate(e.target.value)} />
              <p id="inv-due-hint" className={`text-xs ${errors.dueDate ? "text-destructive" : "text-muted-foreground"}`}>{errors.dueDate ?? (dueDate === null ? "14 days after the invoice date. Change it if needed." : "Changed from the usual 14 days.")}</p>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="inv-po">Purchase Order Or Client Reference</Label>
              <Input id="inv-po" value={po} maxLength={120} autoComplete="off" onChange={(e) => setPo(e.target.value)} />
              <p className="text-xs text-muted-foreground">Optional. Shown on the draft.</p>
            </div>
            <div className="min-w-0 space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label htmlFor="inv-note">Internal Note (Optional)</Label>
              <Input id="inv-note" value={note} maxLength={500} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={!canCreate || create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Creating…" : "Create Draft"}</Button>
            <p className="min-w-0 text-sm text-muted-foreground">{timeCovered ? "This project's fee is invoiced through its agreed charges, not as time." : !project.client_id ? "This project has no client, so it can't be drafted." : preview.value === null ? "Every hour needs a rate before the draft can be created." : INTERNAL}</p>
          </div>
        </section>
      ) : null}

      <DraftList tenantId={tenantId} />
    </div>
  );
}

function ProjectRow({ p, selected, onPick }: { p: EligibleProject; selected: boolean; onPick: () => void }) {
  const pv = previewDraft(p.lines);
  return (
    <li className={`rounded-lg border bg-card p-4 ${selected ? "border-primary" : "border-border"}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-display text-base font-bold text-foreground">{p.reference} {p.name}</h3>
          <p className="break-words text-sm text-muted-foreground">{p.client_name ?? "No client on this project"}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {!p.client_id ? <StatusBadge tone="paused">Add a client before drafting</StatusBadge> : null}
            {p.lines.some((l) => l.exported_before) ? <StatusBadge tone="paused">Includes hours exported for Xero before</StatusBadge> : null}
            {pv.missingHours > 0 ? <StatusBadge tone="paused">{`${hrs(pv.missingHours)} with no charge rate`}</StatusBadge> : null}
            {p.agreed_fee !== null ? <StatusBadge tone="pending">{`Agreed fee ${gbp(p.agreed_fee)}`}</StatusBadge> : null}
            {p.time_rule?.mode === "blocked" ? <StatusBadge tone="paused">Invoiced through agreed charges, not time</StatusBadge> : null}
            {p.time_rule?.mode === "agreed_hourly" ? <StatusBadge tone="ok">{`Agreed rate ${gbp(p.time_rule.unit_rate ?? 0)}/h`}</StatusBadge> : null}
            {p.time_rule?.mode === "agreed_day" ? <StatusBadge tone="ok">{`Agreed day rate ${gbp(p.time_rule.unit_rate ?? 0)}, ${p.time_rule.hours_per_day} h day`}</StatusBadge> : null}
          </div>
        </div>
        <Button type="button" size="sm" variant={selected ? "default" : "outline"} aria-pressed={selected} onClick={onPick} aria-label={`${selected ? "Close preview for" : "Preview draft for"} ${p.reference} ${p.name}`}>{selected ? "Close" : "Preview"}</Button>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <Field label="Approved Chargeable Hours" value={hrs(pv.hours)} strong />
        <Field label={p.time_rule?.mode === "agreed_hourly" || p.time_rule?.mode === "agreed_day" ? "Value at the agreed rate, ex VAT" : "Value at standard rates, ex VAT"} value={p.time_rule?.mode === "blocked" ? "Not invoiced as time" : pv.value === null ? "Withheld: rate missing" : gbp(pv.value)} />
        <Field label="Timesheet Entries" value={String(pv.lineCount)} />
        <Field label="Already on live drafts, time and agreed charges" value={gbp(p.drafted_value)} />
      </dl>
    </li>
  );
}

/* ---------- Draft list ---------- */

function DraftList({ tenantId }: { tenantId: string }) {
  const q = useQuery(invoiceDraftsQuery(tenantId));
  return (
    <section aria-labelledby="inv-drafts" className="space-y-3">
      <h2 id="inv-drafts" className="font-display text-base font-bold text-foreground">Drafts</h2>
      {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : q.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>
        : (q.data ?? []).length === 0 ? <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No drafts yet. A draft appears here once you create one above.</p>
        : (
          <ul className="space-y-3" aria-label="Invoice drafts">
            {(q.data ?? []).map((d) => (
              <li key={d.id} className="rounded-lg border border-border bg-card p-4">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words font-display text-base font-bold text-foreground">
                      <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "invoices", draft: d.id }} className="rounded underline-offset-2 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">{d.reference}</Link>
                    </h3>
                    <p className="break-words text-sm text-muted-foreground">{d.client_name} · {d.project_reference} {d.project_name}</p>
                  </div>
                  <StatusBadge tone={TONE[d.status]}>{DRAFT_STATUS_LABEL[d.status]}</StatusBadge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                  <Field label="Work" value={dateRange(d.period_from, d.period_to)} />
                  <Field label="Hours" value={hrs(d.total_hours)} />
                  <Field label="Net, time and expenses, ex VAT" value={gbp(draftMoney(d).net)} strong={d.status !== "void"} />
                  <Field label="Total Including VAT" value={draftMoney(d).gross === null ? "VAT not stated" : gbp(draftMoney(d).gross ?? 0)} />
                  <Field label="Due" value={formatDateGB(d.due_date)} />
                </dl>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

/* ---------- Draft detail ---------- */

const EVENT: Record<string, string> = { created: "Draft created", reviewed: "Marked as reviewed", review_withdrawn: "Review withdrawn", voided: "Voided" };

function byRate(lines: readonly DraftLine[]) {
  const m = new Map<string, { name: string; rate: number; standard: number | null; overridden: boolean; hours: number; value: number }>();
  for (const l of lines) {
    const k = `${l.employee_id}|${l.rate}|${l.standard_rate ?? "none"}`;
    const g = m.get(k) ?? { name: l.employee_name, rate: l.rate, standard: l.standard_rate, overridden: l.rate_overridden, hours: 0, value: 0 };
    g.hours = Math.round((g.hours + l.hours) * 100) / 100; g.value = Math.round((g.value + l.value) * 100) / 100; m.set(k, g);
  }
  return [...m.entries()].map(([key, g]) => ({ key, ...g })).sort((a, b) => a.name.localeCompare(b.name) || a.rate - b.rate);
}

function DraftView({ draftId }: { draftId: string }) {
  const { tenantId, ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const q = useQuery(invoiceDraftQuery(tenantId, draftId));
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const act = useMutation({
    mutationFn: (a: { action: "review" | "unreview" | "void"; draft: InvoiceDraft; reason: string }) => setInvoiceDraftStatus(tenantId, a.draft, a.action, a.reason),
    onSuccess: (_d, a) => {
      toast.success(a.action === "void" ? "Draft voided. Its hours can be drafted again." : a.action === "review" ? "Marked as reviewed." : "Review withdrawn.");
      setVoiding(false); setReason("");
    },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });
  const back = (
    <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "invoices" }} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary underline-offset-2 hover:underline">
      <ArrowLeft className="size-4" aria-hidden />All Drafts
    </Link>
  );
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error) return <div className="space-y-3">{back}<p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p></div>;
  if (!q.data) return <div className="space-y-3">{back}<p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">That draft isn't in this business. It may belong to another business or the link may be wrong.</p></div>;
  const { draft: d, lines, expenses, charges, events, exports } = q.data;
  const money = draftMoney(d);
  const problems = moneyProblems(d, { lines, expenses, charges });
  const csvBlock = csvExportBlock(d, { lines, expenses, charges });
  const groups = byRate(lines);
  const live = d.status !== "void";

  return (
    <div className="space-y-5">
      {back}
      <section aria-label="Draft summary" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 className="break-words font-display text-xl font-bold text-foreground">{d.reference}</h2>
            <p className="break-words text-sm text-muted-foreground">{d.client_name} · <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: d.project_id }} className="underline underline-offset-2">{d.project_reference} {d.project_name}</Link></p>
          </div>
          <StatusBadge tone={TONE[d.status]}>{DRAFT_STATUS_LABEL[d.status]}</StatusBadge>
        </div>
        <p className="text-sm font-medium text-foreground">{live ? INTERNAL : `Voided: ${d.void_reason ?? ""}. Its hours and expenses were released and can be drafted again.`}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
          <Field label="Work" value={dateRange(d.period_from, d.period_to)} />
          <Field label="Invoice Date" value={formatDateGB(d.invoice_date)} />
          <Field label="Due Date" value={formatDateGB(d.due_date)} />
          <Field label="Purchase Order Or Reference" value={d.po_reference || "None given"} />
          <Field label="Hours" value={hrs(d.total_hours)} strong />
          <Field label="Timesheet Entries" value={String(d.line_count)} />
          <Field label="Expense Lines" value={String(expenses.length)} />
          <Field label="Created" value={formatTimestamp(d.created_at, timeZone)} />
        </dl>
        <dl aria-label="Draft totals" className="grid max-w-md grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1.5 rounded-lg border border-border bg-background px-4 py-3 text-sm">
          <dt className="text-muted-foreground">Time</dt><dd className="text-right tabular-nums">{gbp(money.labour)}</dd>
          <dt className="text-muted-foreground">Recharged Expenses</dt><dd className="text-right tabular-nums">{gbp(money.expenses)}</dd>
          {money.fees > 0 || charges.length > 0 ? <><dt className="text-muted-foreground">Agreed Fee Charges</dt><dd className="text-right tabular-nums">{gbp(money.fees)}</dd></> : null}
          <dt className="font-semibold text-foreground">Net, excluding VAT</dt><dd className="text-right font-semibold tabular-nums">{gbp(money.net)}</dd>
          <dt className="text-muted-foreground">{vatLabel(money)}</dt><dd className="text-right tabular-nums">{money.vat === null ? "Not stated" : gbp(money.vat)}</dd>
          <dt className="font-semibold text-foreground">Total, including VAT</dt><dd className="text-right font-semibold tabular-nums">{money.gross === null ? "Not stated" : gbp(money.gross)}</dd>
        </dl>
        {money.vatRate === null ? <p className="text-xs text-muted-foreground">No VAT rate was chosen when this draft was made, so no VAT or gross total is shown. It is not treated as 0%.</p> : null}
        {problems.length ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"><span className="font-semibold">These amounts don't add up.</span> {problems.join(" ")} Nothing can be exported or invoiced from this draft; void it and draft the work again.</p> : null}
        {d.note ? <p className="break-words text-sm text-muted-foreground">Note: {d.note}</p> : null}
        {live ? (
          <div className="flex flex-wrap gap-2">
            {d.status === "draft" ? <Button type="button" size="sm" disabled={act.isPending} onClick={() => act.mutate({ action: "review", draft: d, reason: "" })}>Mark As Reviewed</Button>
              : <Button type="button" size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ action: "unreview", draft: d, reason: "" })}>Withdraw Review</Button>}
            <Button type="button" size="sm" variant="outline" disabled={act.isPending} onClick={() => setVoiding(true)}>Void Draft</Button>
          </div>
        ) : null}
      </section>

      <section aria-label="Draft lines by rate" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h3 className={HEAD}>By Person And Rate</h3>
        {agreedRateNotes(lines).map((n) => <p key={n} className="mt-2 text-sm text-muted-foreground">{n} It comes from the project's fee agreement, not from the person's own charge rate.</p>)}
        {lines.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No time on this draft. It bills expenses only.</p> : null}
        <div className={`mt-2 overflow-x-auto ${lines.length === 0 ? "hidden" : ""}`} tabIndex={0} role="region" aria-label="Hours by person and rate">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead><tr className="border-b border-border text-xs text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">Person</th><th scope="col" className="py-2 pr-3 text-right font-medium">Hours</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Rate</th><th scope="col" className="py-2 text-right font-medium">Value Ex VAT</th>
            </tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key} className="border-b border-border last:border-0">
                  <th scope="row" className="py-2 pr-3 font-medium text-foreground">{g.name}</th>
                  <td className="py-2 pr-3 text-right tabular-nums">{hrs(g.hours)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{perHour(g.rate)}{g.overridden ? <span className="block text-xs text-muted-foreground">{g.standard === null ? "Set for this draft (no standard rate)" : `Changed from ${gbp(g.standard)}/h`}</span> : null}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{gbp(g.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold text-foreground">{`Timesheet Entries On This Draft (${lines.length})`}</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead><tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">Date</th><th scope="col" className="py-2 pr-3 font-medium">Person</th><th scope="col" className="py-2 pr-3 text-right font-medium">Hours</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Rate</th><th scope="col" className="py-2 pr-3 text-right font-medium">Value</th><th scope="col" className="py-2 font-medium">Client Narrative</th>
              </tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3 tabular-nums">{formatDateGB(l.work_date)}</td><td className="py-2 pr-3">{l.employee_name}</td><td className="py-2 pr-3 text-right tabular-nums">{hrs(l.hours)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{perHour(l.rate)}</td><td className="py-2 pr-3 text-right tabular-nums">{gbp(l.value)}</td><td className="py-2 break-words text-muted-foreground">{l.narrative || "None written"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      {charges.length > 0 ? (
        <section aria-label="Agreed fee charges on this draft" className="rounded-lg border border-border bg-card p-4 sm:p-5">
          <h3 className={HEAD}>Agreed Fee Charges</h3>
          <p className="mt-1 text-sm text-muted-foreground">Charges from the project's fee agreement. They are not hours worked; no timesheet entries were created for them.</p>
          <ul className="mt-2 divide-y text-sm">
            {charges.map((c) => (
              <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2"><span className="min-w-0 break-words">{c.label}</span><span className="tabular-nums">{gbp(c.amount)}</span></li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label="Recharged expenses on this draft" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h3 className={HEAD}>Recharged Expenses</h3>
        {expenses.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No expenses on this draft.</p> : (
          <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Expenses on this draft">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead><tr className="border-b border-border text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">Date</th><th scope="col" className="py-2 pr-3 font-medium">Category</th><th scope="col" className="py-2 pr-3 font-medium">Details</th>
                <th scope="col" className="py-2 pr-3 font-medium">Receipt</th><th scope="col" className="py-2 text-right font-medium">Recharge Ex VAT</th>
              </tr></thead>
              <tbody>
                {expenses.map((x) => (
                  <tr key={x.id} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3 tabular-nums">{formatDateGB(x.expense_date)}</td><td className="py-2 pr-3">{categoryLabel(x.category)}</td>
                    <td className="py-2 pr-3 break-words">{x.details}<span className="block text-xs text-muted-foreground">{x.person}</span></td>
                    <td className="py-2 pr-3 text-muted-foreground">{x.receipt_path ? "On file" : "None"}</td><td className="py-2 text-right font-medium tabular-nums">{gbp(x.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row" colSpan={4} className="py-2 pr-3 text-right font-medium">Expenses Total</th><td className="py-2 text-right font-semibold tabular-nums">{gbp(money.expenses)}</td></tr></tfoot>
            </table>
          </div>
        )}
      </section>

      {live ? <EvidencePack tenantId={tenantId} draft={d} lines={lines} expenses={expenses} charges={charges} blocked={problems.length > 0} /> : null}
      <FinalInvoice tenantId={tenantId} draft={d} lines={lines} expenses={expenses} blocked={problems.length > 0} />

      {d.status === "reviewed" && csvBlock ? (
        <section aria-label="Export for Xero" className="rounded-lg border border-border bg-card p-4 sm:p-5">
          <h3 className="font-display text-base font-bold text-foreground">Export for Xero (CSV, manual import)</h3>
          <p role="alert" className="mt-2 rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">{csvBlock}</p>
        </section>
      ) : d.status === "reviewed" ? <XeroExport key={`${tenantId}:${d.id}`} tenantId={tenantId} draft={d} lines={lines} exports={exports} />
        : null}
      <ExportHistory exports={exports} timeZone={timeZone} />

      <section aria-label="Draft history" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h3 className={HEAD}>History</h3>
        <ol className="mt-2 space-y-1.5 text-sm">
          {events.map((e) => <li key={e.id} className="break-words"><span className="tabular-nums text-muted-foreground">{formatTimestamp(e.occurred_at, timeZone)}</span> · {EVENT[e.action] ?? e.action}{e.reason ? `: ${e.reason}` : ""}</li>)}
        </ol>
      </section>

      <Dialog open={voiding} onOpenChange={(o) => { if (!o) { setVoiding(false); setReason(""); } }}>
        <DialogContent>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (reason.trim().length >= 3) act.mutate({ action: "void", draft: d, reason: reason.trim() }); }}>
            <DialogHeader>
              <DialogTitle>{`Void ${d.reference}?`}</DialogTitle>
              <DialogDescription>The draft is kept in the list as void with your reason, and can't be brought back. Its hours are released so they can go on a new draft. The reference is not used again.</DialogDescription>
            </DialogHeader>
            {exports.length > 0 ? (
              <p role="alert" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
                A Xero file was prepared from this draft as invoice {exports[exports.length - 1]?.xero_invoice_number}. Voiding here does not change Xero. If that file was imported, remove or credit the invoice in Xero yourself before these hours are billed again.
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="void-reason">Reason</Label>
              <Textarea id="void-reason" value={reason} maxLength={500} required onChange={(e) => setReason(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setVoiding(false); setReason(""); }}>Keep Draft</Button>
              <Button type="submit" variant="destructive" disabled={act.isPending || reason.trim().length < 3}>{act.isPending ? "Voiding…" : "Void Draft"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
