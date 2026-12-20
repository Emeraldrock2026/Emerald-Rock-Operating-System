import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { FormDialog, HEAD, TextField } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { VAT_CHOICES } from "@/lib/domain/billing";
import { formatDateGB, todayIn } from "@/lib/domain/dates";
import {
  agreementForm, amountOf, basisLabel, CAP_LABEL, CHARGE_KIND, CHARGE_STATE, chargeKindFor, chargeState, checkAgreement, checkCharge, checkDecision, checkVariation, FEE_BASES, feeSummary,
  hasQuote, hoursAsDays, monthLabel, plannedTotal, VARIATION_STATUS, variationActions, variationForm,
  type AgreementForm, type ChargeKind, type DecisionForm, type FeeBasis, type FeeCharge, type FeePosition, type FormErrors, type Variation, type VariationAction, type VariationForm,
  timeRuleFor, timeRuleText,
} from "@/lib/domain/fees";
import { draftMoneyAt, gbp, sumMoney } from "@/lib/domain/invoice-money";
import { defaultDueDate } from "@/lib/domain/invoicing";
import {
  createChargeDraft, feeChargesQuery, feeLinksQuery, feePositionQuery, moveVariation, refreshFees, saveFeeCharge, saveVariation, setFeeAgreement, updateFeeCharge, variationEventsQuery, variationsQuery,
} from "@/lib/fee-data";
import { buildQuotePdf, quoteFileName } from "@/lib/fee-quote-pdf";
import { loadPageLogo, savePdf } from "@/lib/pdf-brand";
import { useTenant } from "@/lib/use-tenant";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground";
const money = (n: number | null) => (n == null ? "Not set" : gbp(n));
const hours = (n: number | null) => (n == null ? "Not set" : `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`);
const signed = (n: number, f: (n: number) => string) => (n > 0 ? `+${f(n)}` : f(n));

function Fig({ label, value, note, strong }: { label: string; value: string; note?: string | undefined; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className={HEAD}>{label}</dt>
      <dd className={`mt-1 tabular-nums ${strong ? "text-lg font-semibold text-foreground" : "text-sm font-medium text-foreground"}`}>{value}</dd>
      {note ? <p className="mt-0.5 text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}
function Area({ id, label, value, onChange, error, rows = 3 }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string | undefined; rows?: number }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
function Pick({ id, label, value, onChange, error, children }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string | undefined; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={SELECT} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error}>{children}</select>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

type Dialog =
  | { kind: "agreement" }
  | { kind: "variation"; v: Variation | null }
  | { kind: "move"; v: Variation; action: Exclude<VariationAction, "edit"> }
  | { kind: "charge"; chargeKind: ChargeKind; variationId: string }
  | { kind: "achieved"; c: FeeCharge }
  | { kind: "cancel"; c: FeeCharge }
  | { kind: "draft" };

/**
 * Fee management for one project: the original agreement, approved changes, the revised fee and hours, pending requests,
 * what has been drafted for invoice, and the agreed charges. Shown to people with commercial access to the project;
 * billing figures and invoice drafts only to an Owner/Admin with Commercial on. The database enforces all of it.
 */
export function FeeManagement({ tenantId, projectId, canEdit, finance, bare = false }: { tenantId: string; projectId: string; canEdit: boolean; finance: boolean; bare?: boolean }) {
  const { ctx } = useTenant();
  const qc = useQueryClient();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const pos = useQuery(feePositionQuery(tenantId, projectId));
  const on = !!pos.data?.agreement;
  const variations = useQuery({ ...variationsQuery(tenantId, projectId), enabled: on });
  const charges = useQuery({ ...feeChargesQuery(tenantId, projectId, finance), enabled: on });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [lastDraft, setLastDraft] = useState<string | null>(null);
  const done = async (msg: string) => { toast.success(msg); setDialog(null); await refreshFees(qc, tenantId, projectId); };

  if (pos.error) return <p className="text-sm text-destructive">{friendlyError(pos.error)}</p>;
  if (pos.isLoading) return <p className="text-sm text-muted-foreground">Loading fee management…</p>;
  const p = pos.data;
  if (!p) return null;
  const a = p.agreement, s = feeSummary(p);
  const kind = a ? chargeKindFor(a.basis) : null;
  const all = charges.data ?? [];
  const ready = all.filter((c) => chargeState(c) === "ready");
  const chosen = ready.filter((c) => picked.has(c.id));
  const approved = (variations.data ?? []).filter((v) => v.status === "approved");

  return (
    <section className={bare ? "space-y-5" : "space-y-5 rounded-lg border bg-card p-5"} aria-labelledby={`fee-h-${projectId}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 id={`fee-h-${projectId}`} className="text-sm font-semibold">Fee management and variations</h2>
          <p className="mt-1 text-xs text-muted-foreground">Visible only to people with commercial access. Nothing here is sent to the client or issued.</p>
        </div>
        {a && canEdit ? <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "agreement" })}>Edit agreement</Button> : null}
      </div>

      {!a || !s ? (
        <div className="rounded-md border border-dashed p-4 text-sm">
          <p className="font-medium text-foreground">This project is not under fee management.</p>
          <p className="mt-1 text-muted-foreground">It keeps its fee and budget hours as they are, and invoices are only warned about going over the fee. Turning fee management on records the original agreement, lets extra work be approved as variations, and for fixed, milestone and capped fees stops invoice drafts going above the agreed fee.</p>
          {canEdit ? <Button className="mt-3" size="sm" onClick={() => setDialog({ kind: "agreement" })}>Set up fee management</Button> : null}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium text-foreground">{basisLabel(a.basis)}</span>
            {s.ceiling || s.capStatus !== "none" ? <StatusBadge tone={s.capStatus === "reached" ? "off" : s.capStatus === "near" ? "paused" : s.capStatus === "within" ? "ok" : "pending"}>{CAP_LABEL[s.capStatus]}</StatusBadge> : null}
            {a.agreement_reference ? <span className="text-muted-foreground">Ref {a.agreement_reference}</span> : null}
            {a.agreed_on ? <span className="text-muted-foreground">Agreed {formatDateGB(a.agreed_on)}</span> : null}
            {a.basis === "day" && a.hours_per_day ? <span className="text-muted-foreground">{a.hours_per_day} h per day{a.unit_rate != null ? `, ${gbp(a.unit_rate)} a day` : ""}</span> : null}
            {a.basis === "hourly" && a.unit_rate != null ? <span className="text-muted-foreground">{gbp(a.unit_rate)} an hour agreed</span> : null}
            {a.basis === "retainer" && a.monthly_amount != null ? <span className="text-muted-foreground">{gbp(a.monthly_amount)} a month</span> : null}
          </div>

          <p className="text-sm text-muted-foreground" data-testid="fee-time-rule"><span className="font-medium text-foreground">How time is invoiced: </span>{timeRuleText(timeRuleFor(a))}
            {timeRuleFor(a)?.mode === "blocked" && p.billing && p.billing.time > 0 ? ` ${gbp(p.billing.time)} of time is already on invoice drafts made earlier; those drafts are kept as they are and count against the fee.` : ""}</p>

          {s.warnings.length ? (
            <ul className="space-y-2" aria-label="Fee warnings">
              {s.warnings.map((w) => (
                <li key={w.text} className={`rounded-md border px-3 py-2 text-sm ${w.level === "block" ? "border-destructive/40 bg-destructive/10 text-foreground" : w.level === "warn" ? "border-warning/40 bg-warning-surface text-warning-foreground" : "bg-muted text-muted-foreground"}`}>
                  <span className="font-semibold">{w.level === "block" ? "Stopped: " : w.level === "warn" ? "Warning: " : "Note: "}</span>{w.text}
                </li>
              ))}
            </ul>
          ) : null}

          <dl className="grid gap-4 sm:grid-cols-3" aria-label="Fee">
            <Fig label="Original fee" value={money(s.originalFee)} />
            <Fig label="Approved changes" value={p.approved.count ? signed(s.approvedFee, gbp) : "None"} note={p.approved.count ? `${p.approved.count} approved` : undefined} />
            <Fig label="Revised fee" value={money(s.revisedFee)} strong />
            <Fig label="Original hours" value={hours(s.originalHours)} note={a.basis === "day" && hoursAsDays(s.originalHours, a.hours_per_day) != null ? `${hoursAsDays(s.originalHours, a.hours_per_day)} days` : undefined} />
            <Fig label="Approved extra hours" value={p.approved.count ? signed(s.approvedHours, (n) => hours(n)) : "None"} />
            <Fig label="Revised hours" value={hours(s.revisedHours)} strong note={a.basis === "day" && hoursAsDays(s.revisedHours, a.hours_per_day) != null ? `${hoursAsDays(s.revisedHours, a.hours_per_day)} days` : undefined} />
            <Fig label="Pending, not approved" value={s.pendingCount ? `${signed(s.pendingFee, gbp)} · ${signed(s.pendingHours, (n) => hours(n))}` : "None"} note={s.pendingCount ? "Exposure only; not part of the fee" : undefined} />
            {finance ? (
              <>
                <Fig label="On invoice drafts, ex VAT" value={money(s.drafted)} note={p.billing ? `${gbp(p.billing.invoiced)} of it on created or issued invoices · expenses ${gbp(p.billing.expenses)} recharged separately` : undefined} />
                <Fig label="Fee left to invoice" value={money(s.remainingFee)} strong />
                <Fig label="Approved hours used" value={p.work?.time_enabled === false ? "Timesheets off" : hours(s.hoursUsed)} note="The cost of these hours is in Project profitability" />
                <Fig label="Hours left" value={hours(s.remainingHours)} />
              </>
            ) : <p className="text-xs text-muted-foreground sm:col-span-2">Hours used and what has been invoiced are shown to Owner/Admins in Finance.</p>}
          </dl>

          <div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <h3 className="text-sm font-semibold">Additional scope requests</h3>
              {canEdit ? <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "variation", v: null })}>New request</Button> : null}
            </div>
            {variations.error ? <p className="mt-2 text-sm text-destructive">{friendlyError(variations.error)}</p> : !variations.data?.length ? (
              <p className="mt-2 text-sm text-muted-foreground">No requests yet. Record one when the client asks for something outside the original agreement.</p>
            ) : (
              <ul className="mt-2 divide-y rounded-md border">
                {variations.data.map((v) => <VariationRow key={v.id} v={v} p={p} tenantId={tenantId} canEdit={canEdit} onAct={(d) => setDialog(d)} />)}
              </ul>
            )}
          </div>

          {kind || all.length || approved.length ? (
            <div>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <h3 className="text-sm font-semibold">Agreed charges</h3>
                {canEdit && (kind || approved.length) ? <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "charge", chargeKind: kind ?? "instalment", variationId: kind ? "" : approved[0]?.id ?? "" })}>Add charge</Button> : null}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {kind ? `${CHARGE_KIND[kind]}s from the agreement, invoiced without timesheet entries. ` : "Fixed-price charges for approved variations. "}
                Each charge can be on one live invoice draft only{s.ceiling && s.revisedFee != null ? `; planned charges total ${gbp(plannedTotal(all))} of the ${gbp(s.revisedFee)} fee` : ""}.
              </p>
              {charges.error ? <p className="mt-2 text-sm text-destructive">{friendlyError(charges.error)}</p> : !all.length ? <p className="mt-2 text-sm text-muted-foreground">No charges planned yet.</p> : (
                <ul className="mt-2 divide-y rounded-md border">
                  {all.map((c) => {
                    const st = chargeState(c);
                    return (
                      <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 p-3 text-sm">
                        <div className="min-w-0">
                          {finance && st === "ready" ? (
                            <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={picked.has(c.id)} onChange={(e) => setPicked((old) => { const n = new Set(old); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} /><span className="min-w-0 break-words font-medium">{c.label}</span></label>
                          ) : <p className={`break-words font-medium ${st === "cancelled" ? "text-muted-foreground line-through" : ""}`}>{c.label}</p>}
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {CHARGE_KIND[c.kind]}{c.period_month ? ` · ${monthLabel(c.period_month)}` : ""}{c.due_on ? ` · due ${formatDateGB(c.due_on)}` : ""}{c.achieved_on ? ` · reached ${formatDateGB(c.achieved_on)}` : ""} · {CHARGE_STATE[st]}
                            {c.draft ? <> · <Link className="underline" to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "invoices", draft: c.draft.id }}>{c.draft.reference}</Link></> : null}
                            {st === "cancelled" && c.cancel_reason ? ` · ${c.cancel_reason}` : ""}
                          </p>
                        </div>
                        <span className="tabular-nums font-medium">{gbp(c.amount)}</span>
                        {canEdit && (st === "ready" || st === "awaiting_milestone") ? (
                          <div className="col-span-2 flex flex-wrap gap-2">
                            {c.kind === "milestone" ? <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "achieved", c })}>{c.achieved_on ? "Change date reached" : "Record milestone reached"}</Button> : null}
                            <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "cancel", c })}>Cancel charge</Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
              {finance && ready.length ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button size="sm" disabled={!chosen.length} onClick={() => setDialog({ kind: "draft" })}>Draft invoice for selected{chosen.length ? ` (${gbp(sumMoney(chosen.map((c) => c.amount)))})` : ""}</Button>
                  <p className="text-xs text-muted-foreground">Makes an internal draft to review. It is not sent, and no invoice number is used.</p>
                </div>
              ) : null}
              {lastDraft ? <p className="mt-2 text-sm">Draft created. <Link className="underline" to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "invoices", draft: lastDraft }}>Open it in Invoice preparation</Link> to review it and create the invoice.</p> : null}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">This fee is invoiced from approved time in Finance → Billing. {s.ceiling ? "Drafts are refused once they would exceed the agreed fee." : "Going over the fee is warned about, not blocked."}</p>
          )}
        </>
      )}

      {dialog?.kind === "agreement" ? <AgreementDialog tenantId={tenantId} p={p} onClose={() => setDialog(null)} onDone={() => done(a ? "Fee agreement saved." : "Fee management is on for this project.")} /> : null}
      {dialog?.kind === "variation" ? <VariationDialog tenantId={tenantId} p={p} v={dialog.v} onClose={() => setDialog(null)} onDone={(ref) => done(dialog.v ? `${ref} saved.` : `${ref} created. Nothing is sent to the client.`)} /> : null}
      {dialog?.kind === "move" ? <MoveDialog tenantId={tenantId} v={dialog.v} action={dialog.action} today={today} p={p} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.kind === "charge" ? <ChargeDialog tenantId={tenantId} p={p} kind={dialog.chargeKind} variationId={dialog.variationId} approved={approved} onClose={() => setDialog(null)} onDone={() => done("Charge added.")} /> : null}
      {dialog?.kind === "achieved" ? <ChargeActionDialog tenantId={tenantId} c={dialog.c} action="achieved" today={today} onClose={() => setDialog(null)} onDone={() => done("Milestone date recorded.")} /> : null}
      {dialog?.kind === "cancel" ? <ChargeActionDialog tenantId={tenantId} c={dialog.c} action="cancel" today={today} onClose={() => setDialog(null)} onDone={() => done("Charge cancelled.")} /> : null}
      {dialog?.kind === "draft" ? <ChargeDraftDialog tenantId={tenantId} projectId={projectId} charges={chosen} today={today} onClose={() => setDialog(null)} onDone={async (id) => { setPicked(new Set()); setLastDraft(id); await done("Invoice draft created. It has not been sent or issued."); }} /> : null}
    </section>
  );
}

const ACTION_LABEL: Record<VariationAction, string> = { edit: "Edit", submit: "Record as sent", approve: "Record approval", reject: "Record rejection", reopen: "Return to draft", withdraw: "Withdraw" };

function VariationRow({ v, p, tenantId, canEdit, onAct }: { v: Variation; p: FeePosition; tenantId: string; canEdit: boolean; onAct: (d: Dialog) => void }) {
  const { ctx } = useTenant();
  const [showHours, setShowHours] = useState(false);
  const [open, setOpen] = useState(false);
  const events = useQuery({ ...variationEventsQuery(tenantId, v.id), enabled: open });
  const pdf = useMutation({
    mutationFn: async () => {
      const out = await buildQuotePdf({
        business: ctx.tenant?.displayName ?? "", reference: v.reference, title: v.title, details: v.request_details, requestedBy: v.requested_by, requestedOn: v.requested_on,
        projectReference: p.reference, projectName: p.name, clientName: p.client_name ?? "", price: v.price, hours: v.extra_hours, includeHours: showHours,
        programmeImpact: v.programme_impact, programmeDays: v.programme_days, validUntil: v.valid_until, status: v.status, preparedOn: todayIn(ctx.tenant?.timezone ?? "Europe/London"),
      }, { colour: ctx.tenant?.brandColour ?? "#2f8c6c", logo: await loadPageLogo(ctx.tenant?.logoPath) });
      savePdf(out.bytes, quoteFileName(v.reference));
    },
    onSuccess: () => toast.success("Quotation downloaded. It has not been sent to anyone."),
    onError: (e) => toast.error(e instanceof Error ? e.message : "The quotation could not be prepared."),
  });
  const tone = v.status === "approved" ? "ok" : v.status === "submitted" ? "paused" : v.status === "draft" ? "pending" : "off";
  return (
    <li className="space-y-2 p-3 text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
        <div className="min-w-0">
          <p className="break-words font-medium text-foreground"><span className="font-mono text-xs text-muted-foreground">{v.reference}</span> {v.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {v.price == null ? "No price yet" : signed(v.price, gbp)} · {v.extra_hours == null ? "no hours stated" : signed(v.extra_hours, (n) => hours(n))}
            {v.programme_days != null ? ` · programme ${signed(v.programme_days, (n) => `${n} days`)}` : ""}{v.requested_by ? ` · requested by ${v.requested_by}` : ""}
          </p>
        </div>
        <StatusBadge tone={tone}>{VARIATION_STATUS[v.status]}</StatusBadge>
      </div>
      {v.status === "submitted" ? <p className="text-xs text-muted-foreground">Sent to {v.submitted_to} on {v.submitted_on ? formatDateGB(v.submitted_on) : "—"}. The fee is unchanged until an approval is recorded.</p> : null}
      {v.status === "approved" ? <p className="text-xs text-muted-foreground">Authorised by {v.authoriser} on {v.decided_on ? formatDateGB(v.decided_on) : "—"}, reference {v.evidence_reference}. Fee {signed(v.approved_price ?? 0, gbp)}, hours {signed(v.approved_hours ?? 0, (n) => hours(n))}.</p> : null}
      {v.status === "rejected" || v.status === "withdrawn" ? <p className="text-xs text-muted-foreground">{v.status === "rejected" ? `Rejected${v.decided_on ? ` on ${formatDateGB(v.decided_on)}` : ""}${v.authoriser ? ` by ${v.authoriser}` : ""}` : "Withdrawn"}: {v.decision_note}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? variationActions(v.status).map((act) => (
          <Button key={act} size="sm" variant={act === "approve" ? "default" : "outline"} disabled={act === "submit" && !hasQuote(v)} title={act === "submit" && !hasQuote(v) ? "Add the price or the extra hours first" : undefined}
            onClick={() => onAct(act === "edit" ? { kind: "variation", v } : { kind: "move", v, action: act })}>{ACTION_LABEL[act]}</Button>
        )) : null}
        {v.price != null && v.status !== "withdrawn" && v.status !== "rejected" ? (
          <>
            <Button size="sm" variant="outline" disabled={pdf.isPending} onClick={() => pdf.mutate()}>{pdf.isPending ? "Preparing…" : "Quotation PDF"}</Button>
            {v.extra_hours != null ? <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" checked={showHours} onChange={(e) => setShowHours(e.target.checked)} />Show hours on the quotation</label> : null}
          </>
        ) : null}
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? "Hide history" : "History"}</Button>
      </div>
      {open ? (
        <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
          {v.request_details ? <p className="mb-2 whitespace-pre-wrap text-foreground">{v.request_details}</p> : null}
          {v.programme_impact ? <p className="mb-2">Programme: {v.programme_impact}</p> : null}
          {events.error ? <p className="text-destructive">{friendlyError(events.error)}</p> : events.isLoading ? <p>Loading…</p> : (
            <ol className="space-y-1">
              {(events.data ?? []).map((e) => (
                <li key={e.id}>{new Intl.DateTimeFormat("en-GB", { timeZone: ctx.tenant?.timezone ?? "Europe/London", dateStyle: "short", timeStyle: "short" }).format(new Date(e.occurred_at))} · {e.action}
                  {e.action === "approved" ? ` · fee ${money(e.detail["fee_before"] == null ? null : Number(e.detail["fee_before"]))} → ${money(e.detail["fee_after"] == null ? null : Number(e.detail["fee_after"]))}` : ""}
                  {typeof e.detail["reason"] === "string" ? ` · ${e.detail["reason"]}` : ""}</li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </li>
  );
}

function useSave(run: () => Promise<void>) {
  return useMutation({ mutationFn: run, onError: (e) => toast.error(friendlyError(e)) });
}

function AgreementDialog({ tenantId, p, onClose, onDone }: { tenantId: string; p: FeePosition; onClose: () => void; onDone: () => void }) {
  const a = p.agreement;
  const links = useQuery(feeLinksQuery(tenantId, p.project_id));
  const [f, setF] = useState<AgreementForm>(() => agreementForm(a, { fee: p.agreed_fee, hours: p.budget_hours }));
  const [err, setErr] = useState<FormErrors<AgreementForm>>({});
  const set = (k: keyof AgreementForm) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const locked = p.approved.count > 0;
  const save = useSave(async () => {
    const c = checkAgreement(f); setErr(c.errors);
    if (!c.data) throw new Error("CHECK_FORM: Check the highlighted boxes.");
    await setFeeAgreement(tenantId, p.project_id, a?.version ?? null, c.data); onDone();
  });
  const hint = FEE_BASES.find((b) => b.id === f.basis)?.hint;
  return (
    <FormDialog title={a ? "Fee agreement" : "Set up fee management"} submit={a ? "Save agreement" : "Turn on fee management"} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={a ? "The original fee and hours are kept once a variation is approved or a charge is planned; record a variation to change them." : "Records the original agreement for this project. From then on the fee and hours change only through approved variations. The project's status is not changed."}>
      <Pick id="fa-basis" label="How the fee is charged" value={f.basis} onChange={(v) => set("basis")(v as FeeBasis)} error={err.basis}>
        <option value="">Choose…</option>{FEE_BASES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
      </Pick>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {locked ? <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">A variation has been approved, so the basis, original fee and original hours can't be changed here.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="fa-fee" label="Original agreed fee (£, ex VAT)" value={f.fee} onChange={set("fee")} error={err.fee} inputMode="decimal" hint={f.basis === "capped" ? "The ceiling that time is charged up to." : "Leave empty if no total was agreed."} />
        <TextField id="fa-hours" label="Original budget hours" value={f.hours} onChange={set("hours")} error={err.hours} inputMode="decimal" />
        {f.basis === "day" ? <TextField id="fa-hpd" label="Hours in a day" value={f.hoursPerDay} onChange={set("hoursPerDay")} error={err.hoursPerDay} inputMode="decimal" hint="For example 8." /> : null}
        {f.basis === "day" || f.basis === "hourly" ? <TextField id="fa-rate" label={f.basis === "day" ? "Agreed day rate (£)" : "Agreed hourly rate (£)"} value={f.unitRate} onChange={set("unitRate")} error={err.unitRate} inputMode="decimal" hint="For reference. Invoices use each person's charge rate." /> : null}
        {f.basis === "retainer" ? <TextField id="fa-month" label="Monthly amount (£, ex VAT)" value={f.monthly} onChange={set("monthly")} error={err.monthly} inputMode="decimal" /> : null}
        <TextField id="fa-ref" label="Agreement or PO reference" value={f.reference} onChange={set("reference")} error={err.reference} maxLength={120} />
        <TextField id="fa-on" label="Date agreed" type="date" value={f.agreedOn} onChange={set("agreedOn")} />
      </div>
      {links.data?.appointments.length ? (
        <Pick id="fa-appt" label="Appointment" value={f.appointmentId} onChange={set("appointmentId")}>
          <option value="">Not linked</option>{links.data.appointments.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </Pick>
      ) : null}
      <Area id="fa-note" label="Note" value={f.note} onChange={set("note")} error={err.note} rows={2} />
    </FormDialog>
  );
}

function VariationDialog({ tenantId, p, v, onClose, onDone }: { tenantId: string; p: FeePosition; v: Variation | null; onClose: () => void; onDone: (ref: string) => void }) {
  const links = useQuery(feeLinksQuery(tenantId, p.project_id));
  const [f, setF] = useState<VariationForm>(() => variationForm(v));
  const [err, setErr] = useState<FormErrors<VariationForm>>({});
  const [requestId] = useState(() => crypto.randomUUID());
  const set = (k: keyof VariationForm) => (val: string) => setF((o) => ({ ...o, [k]: val }));
  const save = useSave(async () => {
    const c = checkVariation(f); setErr(c.errors);
    if (!c.data) throw new Error("CHECK_FORM: Check the highlighted boxes.");
    onDone(await saveVariation(tenantId, p.project_id, v, c.data, requestId));
  });
  return (
    <FormDialog title={v ? `Edit ${v.reference}` : "New additional scope request"} submit={v ? "Save request" : "Create request"} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Record what the client asked for and your quotation. Saving does not change the fee or hours, and nothing is sent.">
      <TextField id="fv-title" label="What is being asked for" value={f.title} onChange={set("title")} error={err.title} maxLength={200} />
      <Area id="fv-details" label="Request or instruction details" value={f.details} onChange={set("details")} error={err.details} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="fv-by" label="Requested by" value={f.requestedBy} onChange={set("requestedBy")} maxLength={200} />
        <TextField id="fv-on" label="Date requested" type="date" value={f.requestedOn} onChange={set("requestedOn")} />
        <TextField id="fv-price" label="Quoted price (£, ex VAT)" value={f.price} onChange={set("price")} error={err.price} hint="Use a minus sign for a reduction." />
        <TextField id="fv-hours" label="Extra hours" value={f.hours} onChange={set("hours")} error={err.hours} hint="Added to the budget hours on approval." />
        <TextField id="fv-days" label="Programme effect (days)" value={f.days} onChange={set("days")} error={err.days} />
        <TextField id="fv-valid" label="Quotation valid until" type="date" value={f.validUntil} onChange={set("validUntil")} />
      </div>
      <Area id="fv-impact" label="Effect on the programme" value={f.impact} onChange={set("impact")} error={err.impact} rows={2} />
      {links.data?.changes.length ? (
        <Pick id="fv-change" label="Linked project change" value={f.changeId} onChange={set("changeId")}>
          <option value="">Not linked</option>{links.data.changes.map((x) => <option key={x.id} value={x.id}>{x.reference} {x.title}</option>)}
        </Pick>
      ) : null}
    </FormDialog>
  );
}

function MoveDialog({ tenantId, v, action, today, p, onClose, onDone }: { tenantId: string; v: Variation; action: Exclude<VariationAction, "edit">; today: string; p: FeePosition; onClose: () => void; onDone: (msg: string) => void }) {
  const [f, setF] = useState<DecisionForm>({ on: today, who: action === "submit" ? v.requested_by : "", evidence: "", note: "" });
  const [err, setErr] = useState<FormErrors<DecisionForm>>({});
  const [requestId] = useState(() => crypto.randomUUID());
  const [sure, setSure] = useState(false);
  const set = (k: keyof DecisionForm) => (val: string) => setF((o) => ({ ...o, [k]: val }));
  const save = useSave(async () => {
    const e = checkDecision(action, f, today, v.submitted_on); setErr(e);
    if (Object.keys(e).length) throw new Error("CHECK_FORM: Check the highlighted boxes.");
    if (action === "approve" && !sure) throw new Error("CHECK_FORM: Tick the confirmation to record the approval.");
    await moveVariation(tenantId, v, action, { on: f.on, authoriser: f.who.trim(), submitted_to: f.who.trim(), evidence_reference: f.evidence.trim(), note: f.note.trim() }, requestId);
    onDone(action === "approve" ? `${v.reference} approved. The fee and hours were updated once.` : action === "submit" ? `${v.reference} recorded as sent.` : action === "reject" ? `${v.reference} recorded as rejected.` : action === "reopen" ? `${v.reference} returned to draft.` : `${v.reference} withdrawn.`);
  });
  const feeAfter = p.agreed_fee != null && v.price != null ? p.agreed_fee + v.price : p.agreed_fee, hoursAfter = p.budget_hours != null && v.extra_hours != null ? p.budget_hours + v.extra_hours : p.budget_hours;
  const DESC: Record<typeof action, string> = {
    submit: "Records that you sent the quotation yourself. Nothing is sent from here, and the fee does not change.",
    approve: "Records the client's written authorisation. This is the only step that changes the project's fee and hours, and it happens once.",
    reject: "Records that the client declined. The fee and hours stay as they are.",
    reopen: "Lets the quotation be edited again. The fee and hours stay as they are.",
    withdraw: "Closes the request without a decision. The fee and hours stay as they are.",
  };
  return (
    <FormDialog title={`${ACTION_LABEL[action]}: ${v.reference}`} description={DESC[action]} submit={ACTION_LABEL[action]} pending={save.isPending} destructive={action === "withdraw" || action === "reject"} onClose={onClose} onSubmit={() => save.mutate()}>
      {action === "approve" ? (
        <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 text-sm">
          <div><dt className="text-xs text-muted-foreground">Fee</dt><dd className="tabular-nums">{money(p.agreed_fee)} → <span className="font-semibold">{money(feeAfter)}</span></dd></div>
          <div><dt className="text-xs text-muted-foreground">Budget hours</dt><dd className="tabular-nums">{hours(p.budget_hours)} → <span className="font-semibold">{hours(hoursAfter)}</span></dd></div>
        </dl>
      ) : null}
      {action === "submit" || action === "approve" || action === "reject" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="fm-on" label={action === "submit" ? "Date sent" : action === "approve" ? "Date authorised" : "Date of decision"} type="date" max={today} value={f.on} onChange={set("on")} error={err.on} />
          <TextField id="fm-who" label={action === "submit" ? "Sent to" : action === "approve" ? "Authorised by (name and role)" : "Decided by"} value={f.who} onChange={set("who")} error={err.who} maxLength={200} />
        </div>
      ) : null}
      {action === "approve" ? <TextField id="fm-ev" label="Evidence reference" value={f.evidence} onChange={set("evidence")} error={err.evidence} maxLength={200} hint="The email, letter, order or PO that authorises it." /> : null}
      {action !== "submit" ? <Area id="fm-note" label={action === "approve" ? "Note (optional)" : "Reason"} value={f.note} onChange={set("note")} error={err.note} rows={2} /> : null}
      {action === "approve" ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>I have the client's written authorisation, and the fee and hours should be updated.</span></label> : null}
    </FormDialog>
  );
}

function ChargeDialog({ tenantId, p, kind, variationId, approved, onClose, onDone }: { tenantId: string; p: FeePosition; kind: ChargeKind; variationId: string; approved: Variation[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ label: "", amount: kind === "retainer" && p.agreement?.monthly_amount != null ? String(p.agreement.monthly_amount) : "", month: "", due: "", variation: variationId });
  const [err, setErr] = useState<{ label?: string; amount?: string; month?: string }>({});
  const [requestId] = useState(() => crypto.randomUUID());
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const save = useSave(async () => {
    const e = checkCharge(kind, f); setErr(e);
    if (Object.keys(e).length) throw new Error("CHECK_FORM: Check the highlighted boxes.");
    await saveFeeCharge(tenantId, p.project_id, { kind, label: f.label.trim(), amount: amountOf(f.amount), period_month: kind === "retainer" ? `${f.month}-01` : null, due_on: f.due || null, variation_id: f.variation || null }, requestId);
    onDone();
  });
  return (
    <FormDialog title={`Add ${CHARGE_KIND[kind].toLowerCase()}`} submit="Add charge" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Plans a charge from the agreement. It is invoiced only when someone drafts it; no timesheet entries are created.">
      <TextField id="fc-label" label="Description on the invoice" value={f.label} onChange={set("label")} error={err.label} maxLength={200} hint={kind === "milestone" ? "For example: Baseline programme accepted." : kind === "retainer" ? "For example: Planning support, November 2026." : "For example: Stage 1, on appointment."} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="fc-amount" label="Amount (£, ex VAT)" value={f.amount} onChange={set("amount")} error={err.amount} inputMode="decimal" />
        {kind === "retainer" ? (
          <div className="space-y-1.5"><Label htmlFor="fc-month">Month covered</Label><input id="fc-month" type="month" className={SELECT} value={f.month} onChange={(e) => set("month")(e.target.value)} />{err.month ? <p className="text-xs text-destructive">{err.month}</p> : null}</div>
        ) : <TextField id="fc-due" label="Expected date (optional)" type="date" value={f.due} onChange={set("due")} />}
      </div>
      {approved.length ? (
        <Pick id="fc-var" label="For an approved variation" value={f.variation} onChange={set("variation")}>
          <option value="">Part of the original agreement</option>{approved.map((x) => <option key={x.id} value={x.id}>{x.reference} {x.title}</option>)}
        </Pick>
      ) : null}
    </FormDialog>
  );
}

function ChargeActionDialog({ tenantId, c, action, today, onClose, onDone }: { tenantId: string; c: FeeCharge; action: "cancel" | "achieved"; today: string; onClose: () => void; onDone: () => void }) {
  const [val, setVal] = useState(action === "achieved" ? c.achieved_on ?? today : "");
  const [err, setErr] = useState<string | undefined>();
  const save = useSave(async () => {
    const bad = action === "cancel" ? val.trim().length < 3 : !val || val > today;
    setErr(bad ? (action === "cancel" ? "Say why the charge is being cancelled." : "Enter the date. It can't be in the future.") : undefined);
    if (bad) throw new Error("CHECK_FORM: Check the highlighted box.");
    await updateFeeCharge(tenantId, c, action, action === "cancel" ? { reason: val.trim() } : { on: val }); onDone();
  });
  return (
    <FormDialog title={action === "cancel" ? "Cancel charge" : "Milestone reached"} submit={action === "cancel" ? "Cancel charge" : "Save date"} destructive={action === "cancel"} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description={action === "cancel" ? `${c.label}, ${gbp(c.amount)}. The charge is kept in the history and can't be invoiced.` : `${c.label}, ${gbp(c.amount)}. A milestone payment can be drafted only once the date it was reached is recorded.`}>
      {action === "cancel" ? <Area id="fca-reason" label="Reason" value={val} onChange={setVal} error={err} rows={2} /> : <TextField id="fca-on" label="Date reached" type="date" max={today} value={val} onChange={setVal} error={err} />}
    </FormDialog>
  );
}

function ChargeDraftDialog({ tenantId, projectId, charges, today, onClose, onDone }: { tenantId: string; projectId: string; charges: FeeCharge[]; today: string; onClose: () => void; onDone: (draftId: string) => void }) {
  const [f, setF] = useState({ date: today, due: defaultDueDate(today), po: "", note: "", vat: "" });
  const [requestId] = useState(() => crypto.randomUUID());
  const total = sumMoney(charges.map((c) => c.amount));
  const m = draftMoneyAt({ total_value: 0, fee_total: total }, f.vat === "" ? null : Number(f.vat));
  const save = useSave(async () => {
    if (!f.date || !f.due || f.due < f.date) throw new Error("INVOICE_DATES: The due date must be on or after the invoice date.");
    onDone(await createChargeDraft(tenantId, projectId, { chargeIds: charges.map((c) => c.id), invoiceDate: f.date, dueDate: f.due, po: f.po.trim(), note: f.note.trim(), vatRate: f.vat === "" ? null : Number(f.vat), total, requestId }));
  });
  return (
    <FormDialog title="Draft invoice for agreed charges" submit="Create internal draft" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}
      description="Makes an internal draft to review in Invoice preparation. It is not an invoice yet: nothing is sent, no invoice number is used and nothing reaches Cash.">
      <ul className="divide-y rounded-md border text-sm">{charges.map((c) => <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2"><span className="min-w-0 break-words">{c.label}</span><span className="tabular-nums">{gbp(c.amount)}</span></li>)}</ul>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="fd-date" label="Invoice date" type="date" value={f.date} onChange={(v) => setF((o) => ({ ...o, date: v, due: defaultDueDate(v) }))} />
        <TextField id="fd-due" label="Due date" type="date" value={f.due} onChange={(v) => setF((o) => ({ ...o, due: v }))} />
        <TextField id="fd-po" label="PO or reference" value={f.po} onChange={(v) => setF((o) => ({ ...o, po: v }))} maxLength={120} />
        <Pick id="fd-vat" label="VAT" value={f.vat} onChange={(v) => setF((o) => ({ ...o, vat: v }))}>{VAT_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.value === "" ? "Not stated on this draft" : c.label}</option>)}</Pick>
      </div>
      <dl className="grid grid-cols-2 gap-1 rounded-md bg-muted p-3 text-sm">
        <dt className="text-muted-foreground">Net, ex VAT</dt><dd className="text-right tabular-nums font-semibold">{gbp(m.net)}</dd>
        <dt className="text-muted-foreground">VAT</dt><dd className="text-right tabular-nums">{m.vat === null ? "Not stated" : gbp(m.vat)}</dd>
        <dt className="text-muted-foreground">Total including VAT</dt><dd className="text-right tabular-nums">{m.gross === null ? "Not stated" : gbp(m.gross)}</dd>
      </dl>
    </FormDialog>
  );
}
