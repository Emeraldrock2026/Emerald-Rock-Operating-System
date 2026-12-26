import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import { checkNumbering, checkSettingsForm, createGaps, FINAL_STATE_LABEL, finalState, invoiceNumber, settingsForm, type InvoiceSettings, type SettingsForm } from "@/lib/domain/final-invoice";
import { draftMoneyAt, gbp, vatLabel } from "@/lib/domain/invoice-money";
import { cancelFinalInvoice, confirmInvoiceNumbering, createFinalInvoice, draftFinalsQuery, invoiceSettingsQuery, issueFinalInvoice, saveInvoiceSettings, type FinalInvoice as Final } from "@/lib/final-invoice-data";
import { buildFinalInvoicePdf, finalInvoiceFileName } from "@/lib/final-invoice-pdf";
import { financeKey } from "@/lib/finance-data";
import type { DraftExpense, DraftLine, InvoiceDraft } from "@/lib/invoice-data";
import { loadPageLogo, savePdf } from "@/lib/pdf-brand";
import { useTenant } from "@/lib/use-tenant";
import { FormDialog, TextField } from "./cash-parts";

const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";
const TONE = { created: "pending", issued: "ok", issue_cancelled: "off", cancelled: "off" } as const;
const NO_VAT = "none";

function useAct(tenantId: string, done: (msg: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (a: { run: () => Promise<void>; ok: string }) => { await a.run(); return a.ok; },
    onSuccess: (ok) => { toast.success(ok); done(ok); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });
}

function AreaField({ id, label, value, onChange, error, hint, rows = 3, maxLength }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string | undefined; hint?: string; rows?: number; maxLength: number }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Textarea id={id} rows={rows} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} {...(error || hint ? { "aria-describedby": `${id}-hint` } : {})} />
      {error || hint ? <p id={`${id}-hint`} className={`text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error ?? hint}</p> : null}
    </div>
  );
}

function SettingsDialog({ tenantId, settings, onClose }: { tenantId: string; settings: InvoiceSettings | null; onClose: () => void }) {
  const [f, setF] = useState<SettingsForm>(() => settingsForm(settings));
  const [errors, setErrors] = useState<ReturnType<typeof checkSettingsForm>>({});
  const act = useAct(tenantId, onClose);
  const set = (p: Partial<SettingsForm>) => setF((x) => ({ ...x, ...p }));
  return (
    <FormDialog title="Business Invoice Details" submit="Save Invoice Details" pending={act.isPending} onClose={onClose}
      description="These are printed on every final invoice created after you save. Invoices already created keep the details they were made with."
      onSubmit={() => { const e = checkSettingsForm(f); setErrors(e); if (Object.keys(e).length === 0) act.mutate({ run: () => saveInvoiceSettings(tenantId, settings?.version ?? null, f), ok: "Invoice details saved." }); }}>
      <TextField id="fi-legal" label="Legal Name" value={f.legalName} onChange={(v) => set({ legalName: v })} error={errors.legalName} maxLength={200} />
      <AreaField id="fi-address" label="Business Address" value={f.address} onChange={(v) => set({ address: v })} error={errors.address} maxLength={600} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="fi-company" label="Company Number (Optional)" value={f.companyNumber} onChange={(v) => set({ companyNumber: v })} error={errors.companyNumber} maxLength={40} />
        <TextField id="fi-vat" label="VAT Registration Number" value={f.vatNumber} onChange={(v) => set({ vatNumber: v })} error={errors.vatNumber} hint="Needed before any invoice can charge VAT. Leave empty if not registered." maxLength={40} />
      </div>
      <AreaField id="fi-pay" label="How To Pay (Optional)" value={f.paymentDetails} onChange={(v) => set({ paymentDetails: v })} error={errors.paymentDetails} hint="For example the bank account name, sort code and account number." maxLength={1000} />
      <AreaField id="fi-terms" label="Terms Wording (Optional)" value={f.terms} onChange={(v) => set({ terms: v })} error={errors.terms} hint="The due date and invoice number are always printed." maxLength={1000} />
    </FormDialog>
  );
}

function NumberingDialog({ tenantId, settings, onClose }: { tenantId: string; settings: InvoiceSettings; onClose: () => void }) {
  const [prefix, setPrefix] = useState(settings.number_prefix);
  const [next, setNext] = useState(String(settings.next_number));
  const [sure, setSure] = useState(false);
  const [errors, setErrors] = useState<ReturnType<typeof checkNumbering>>({});
  const act = useAct(tenantId, onClose);
  const ok = Object.keys(checkNumbering(prefix, next)).length === 0;
  return (
    <FormDialog title="Invoice Numbering" submit="Confirm Numbering" pending={act.isPending} onClose={onClose}
      description="Invoice numbers are their own sequence, separate from project and draft references. Each number is used once and never reused, even if the invoice is cancelled. Check your accounts for the last number you issued before confirming."
      onSubmit={() => { const e = checkNumbering(prefix, next); setErrors(e); if (Object.keys(e).length === 0 && sure) act.mutate({ run: () => confirmInvoiceNumbering(tenantId, settings.version, prefix, Number(next)), ok: "Invoice numbering confirmed." }); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="fi-prefix" label="Prefix" value={prefix} onChange={(v) => setPrefix(v.toUpperCase())} error={errors.prefix} maxLength={8} />
        <TextField id="fi-next" label="Next Number" value={next} onChange={setNext} error={errors.next} maxLength={7} />
      </div>
      <p className="text-sm text-foreground">The next invoice will be <span className="font-semibold tabular-nums">{ok ? invoiceNumber(prefix, Number(next)) : "…"}</span>.</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>I have checked that this number has not been used on any invoice already issued.</span></label>
      {!sure ? <p className="text-xs text-muted-foreground">Tick the box to confirm.</p> : null}
    </FormDialog>
  );
}

function FinalCard({ tenantId, f, timeZone }: { tenantId: string; f: Final; timeZone: string }) {
  const { ctx } = useTenant();
  const state = finalState(f);
  const [dialog, setDialog] = useState<"issue" | "cancel" | null>(null);
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState("");
  const request = useRef<string | null>(null);
  const act = useAct(tenantId, () => { setDialog(null); setSure(false); setReason(""); });
  const download = useMutation({
    mutationFn: async () => {
      const pdf = await buildFinalInvoicePdf(f.snapshot, { colour: ctx.tenant?.brandColour ?? "#2f8c6c", logo: await loadPageLogo(ctx.tenant?.logoPath), generatedAt: f.generated_at, cancelled: state === "cancelled" });
      savePdf(pdf.bytes, finalInvoiceFileName(f.invoice_number, state === "cancelled"));
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : friendlyError(e)),
  });
  return (
    <li className="space-y-3 rounded-lg border border-border bg-background p-4" aria-label={`Final invoice ${f.invoice_number}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0"><p className="break-words font-display text-base font-bold tabular-nums text-foreground">{f.invoice_number}</p>
          <p className="text-xs text-muted-foreground">Created {formatTimestamp(f.generated_at, timeZone)} for {f.snapshot.bill_to.client_name}</p></div>
        <StatusBadge tone={TONE[state]}>{FINAL_STATE_LABEL[state]}</StatusBadge>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-5">
        <div><dt className="text-xs text-muted-foreground">Invoice Date</dt><dd className="tabular-nums">{formatDateGB(f.issue_date)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Due</dt><dd className="tabular-nums">{formatDateGB(f.due_date)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Net</dt><dd className="tabular-nums">{gbp(f.net)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{`VAT At ${f.vat_rate}%`}</dt><dd className="tabular-nums">{gbp(f.vat)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Total Due</dt><dd className="font-semibold tabular-nums">{gbp(f.gross)}</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">
        {state === "created" ? "This invoice exists here only. It has not been sent, and it is not counted in Cash until you record it as issued."
          : state === "issued" ? "Recorded in Cash as issued. Receipts and follow-ups are handled there. Nothing was sent from this app."
          : state === "issue_cancelled" ? "The issued record was cancelled in Cash. This invoice can't be recorded as issued again; cancel it here to release the draft."
          : `Cancelled: ${f.cancel_reason ?? ""}. The number is kept and will not be used again.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={state === "created" ? "default" : "outline"} disabled={download.isPending} onClick={() => download.mutate()}>{download.isPending ? "Preparing…" : `Download ${finalInvoiceFileName(f.invoice_number, state === "cancelled")}`}</Button>
        {state === "created" ? <Button type="button" size="sm" variant="outline" onClick={() => { request.current = crypto.randomUUID(); setDialog("issue"); }}>Record As Issued In Cash…</Button> : null}
        {state === "issued" ? <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "cash" }}>Open Cash</Link></Button> : null}
        {state === "created" || state === "issue_cancelled" ? <Button type="button" size="sm" variant="outline" onClick={() => setDialog("cancel")}>Cancel This Invoice…</Button> : null}
      </div>
      {dialog === "issue" ? (
        <FormDialog title={`Record ${f.invoice_number} as issued?`} submit="Record As Issued" pending={act.isPending} onClose={() => { setDialog(null); setSure(false); }}
          description={`Only once you have sent this invoice to the client yourself. It is added to Cash as issued on ${formatDateGB(f.issue_date)} for ${gbp(f.gross)} including VAT, due ${formatDateGB(f.due_date)}. This can be done once and nothing is sent from here.`}
          onSubmit={() => { if (sure) act.mutate({ run: () => issueFinalInvoice(tenantId, f.id, request.current ?? crypto.randomUUID()), ok: `${f.invoice_number} recorded as issued. Nothing was sent.` }); }}>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            <span>I have sent {f.invoice_number} to {f.snapshot.bill_to.client_name}.</span></label>
          {!sure ? <p className="text-xs text-muted-foreground">Tick the box to record it.</p> : null}
        </FormDialog>
      ) : null}
      {dialog === "cancel" ? (
        <FormDialog title={`Cancel ${f.invoice_number}?`} submit="Cancel Invoice" destructive pending={act.isPending} onClose={() => { setDialog(null); setReason(""); }}
          description="The invoice is kept as cancelled with your reason, and its number is not used again. The draft can then be voided or used for a new invoice. If the client already has this invoice, deal with that outside this app."
          onSubmit={() => { if (reason.trim().length >= 3) act.mutate({ run: () => cancelFinalInvoice(tenantId, f.id, reason.trim()), ok: `${f.invoice_number} cancelled.` }); }}>
          <AreaField id="fi-cancel" label="Reason" value={reason} onChange={setReason} maxLength={500} {...(reason.trim().length < 3 ? { hint: "Say why, in at least 3 characters." } : {})} />
        </FormDialog>
      ) : null}
    </li>
  );
}

/**
 * The final invoice for a reviewed draft: the client-facing document with its own number, separate from the evidence pack.
 * Creating it, and recording it as issued, are two explicit steps; nothing is sent, and nothing reaches Cash by itself.
 */
export function FinalInvoice({ tenantId, draft: d, lines: _lines, expenses: _expenses, blocked }: { tenantId: string; draft: InvoiceDraft; lines: readonly DraftLine[]; expenses: readonly DraftExpense[]; blocked: boolean }) {
  const { ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const settings = useQuery(invoiceSettingsQuery(tenantId));
  const finals = useQuery(draftFinalsQuery(tenantId, d.id, d.client_id, d.client_name));
  const [dialog, setDialog] = useState<"settings" | "numbering" | null>(null);
  const [billTo, setBillTo] = useState<string | null>(null);
  const [vat, setVat] = useState(NO_VAT);
  const [sure, setSure] = useState(false);
  const request = useRef<string | null>(null);
  const act = useAct(tenantId, () => { setSure(false); request.current = null; });
  useEffect(() => { setSure(false); }, [billTo, vat]);

  const list = finals.data?.finals ?? [];
  const live = list.find((f) => !f.cancelled_at);
  const past = list.filter((f) => f.cancelled_at);
  if (d.status !== "reviewed" && list.length === 0) return null;
  const s = settings.data ?? null;
  const address = billTo ?? finals.data?.billTo ?? "";
  const money = draftMoneyAt(d, vat === NO_VAT ? null : Number(vat));
  const gaps = createGaps({ reviewed: d.status === "reviewed", settings: s, money, consistent: !blocked, billTo: address, issuedByHand: finals.data?.issuedByHand ?? false });
  const number = s ? invoiceNumber(s.number_prefix, s.next_number) : "";

  return (
    <section aria-labelledby="final-invoice" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="space-y-1">
        <h3 id="final-invoice" className="font-display text-base font-bold text-foreground">Final Invoice (PDF)</h3>
        <p className="text-sm text-muted-foreground">The invoice for the client, with its own invoice number, your business and VAT details, and the net, VAT and total due. It is separate from the evidence pack, which is supporting detail and not a tax invoice. Nothing is sent from here.</p>
      </div>
      {settings.isLoading || finals.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : settings.error || finals.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(settings.error ?? finals.error)}</p>
        : (
          <>
            {live ? <ul className="space-y-3"><FinalCard tenantId={tenantId} f={live} timeZone={timeZone} /></ul> : d.status === "reviewed" ? (
              <>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="space-y-1 rounded-lg border border-border bg-background p-3">
                    <dt className={HEAD}>Business Invoice Details</dt>
                    <dd className="break-words text-foreground">{s?.legal_name ? <>{s.legal_name}<span className="block whitespace-pre-line text-muted-foreground">{s.address}</span><span className="block text-muted-foreground">{s.vat_number ? `VAT ${s.vat_number}` : "No VAT number entered"}</span></> : "Not entered yet"}</dd>
                    <Button type="button" size="sm" variant="outline" onClick={() => setDialog("settings")}>{s?.legal_name ? "Change Invoice Details" : "Enter Invoice Details"}</Button>
                  </div>
                  <div className="space-y-1 rounded-lg border border-border bg-background p-3">
                    <dt className={HEAD}>Invoice Numbering</dt>
                    <dd className="text-foreground">{!s ? "Enter the invoice details first" : s.numbering_confirmed_at ? <>Next number <span className="font-semibold tabular-nums">{number}</span></> : "Not confirmed yet. No invoice number has been used."}</dd>
                    <Button type="button" size="sm" variant="outline" disabled={!s} onClick={() => setDialog("numbering")}>{s?.numbering_confirmed_at ? "Change Numbering" : "Confirm Numbering"}</Button>
                  </div>
                </dl>
                <form className="space-y-4" aria-label="Create final invoice" onSubmit={(e) => {
                  e.preventDefault();
                  if (gaps.length || !sure || money.gross === null) return;
                  request.current ??= crypto.randomUUID();
                  const requestId = request.current;
                  act.mutate({ run: async () => { const r = await createFinalInvoice(tenantId, { draftId: d.id, version: d.version, requestId, billTo: address.trim(), vatRate: d.vat_rate === null ? Number(vat) : null, gross: money.gross ?? 0 }); if (!r.id) throw new Error("The invoice wasn't created. Refresh and try again."); }, ok: "Final invoice created. It has not been sent or recorded as issued." });
                }}>
                  <AreaField id="fi-billto" label="Bill to: client's billing name and address" rows={4} maxLength={600} value={address} onChange={setBillTo}
                    hint={finals.data?.billTo && billTo === null ? "Taken from the client's profile. Check it before creating the invoice." : `Printed under ${d.client_name}. Nothing is saved to the client's profile.`} />
                  {d.vat_rate === null ? (
                    <div className="max-w-xs space-y-1.5">
                      <Label htmlFor="fi-vatrate">VAT Rate For This Invoice</Label>
                      <Select value={vat} onValueChange={setVat}>
                        <SelectTrigger id="fi-vatrate"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value={NO_VAT}>Choose a rate</SelectItem><SelectItem value="20">20% (standard rate)</SelectItem><SelectItem value="0">0% (no VAT charged)</SelectItem></SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">No rate was chosen when this draft was made. The draft itself is not changed.</p>
                    </div>
                  ) : null}
                  <dl aria-label="Invoice totals" className="grid max-w-md grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1.5 rounded-lg border border-border bg-background px-4 py-3 text-sm">
                    <dt className="text-muted-foreground">Time</dt><dd className="text-right tabular-nums">{gbp(money.labour)}</dd>
                    <dt className="text-muted-foreground">Recharged Expenses</dt><dd className="text-right tabular-nums">{gbp(money.expenses)}</dd>
                    {money.fees > 0 ? <><dt className="text-muted-foreground">Agreed Fee Charges</dt><dd className="text-right tabular-nums">{gbp(money.fees)}</dd></> : null}
                    <dt className="font-semibold text-foreground">Net</dt><dd className="text-right font-semibold tabular-nums">{gbp(money.net)}</dd>
                    <dt className="text-muted-foreground">{vatLabel(money)}</dt><dd className="text-right tabular-nums">{money.vat === null ? "Not chosen" : gbp(money.vat)}</dd>
                    <dt className="font-semibold text-foreground">Total Due</dt><dd className="text-right font-semibold tabular-nums">{money.gross === null ? "Not chosen" : gbp(money.gross)}</dd>
                  </dl>
                  <p className="text-xs text-muted-foreground">{`Invoice date ${formatDateGB(d.invoice_date)}, due ${formatDateGB(d.due_date)}, supply ${formatDateGB(d.period_from)} to ${formatDateGB(d.period_to)}, purchase order ${d.po_reference || "none given"}. These come from the draft and are frozen on the invoice.`}</p>
                  {gaps.length ? (
                    <div role="status" aria-label="Before an invoice can be created" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
                      <p className="font-semibold">Before an invoice can be created:</p><ul className="list-disc pl-5">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
                    </div>
                  ) : (
                    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4" checked={sure} onChange={(e) => setSure(e.target.checked)} />
                      <span>{`Create invoice ${number} for ${gbp(money.gross ?? 0)}. The number is used permanently and the invoice can't be edited afterwards, only cancelled.`}</span></label>
                  )}
                  <Button type="submit" size="sm" disabled={gaps.length > 0 || !sure || act.isPending}>{act.isPending ? "Creating…" : "Create Final Invoice"}</Button>
                </form>
              </>
            ) : null}
            {past.length ? (
              <div className="space-y-2"><h4 className={HEAD}>Cancelled Invoices From This Draft</h4><ul className="space-y-3">{past.map((f) => <FinalCard key={f.id} tenantId={tenantId} f={f} timeZone={timeZone} />)}</ul></div>
            ) : null}
          </>
        )}
      {dialog === "settings" ? <SettingsDialog tenantId={tenantId} settings={s} onClose={() => setDialog(null)} /> : null}
      {dialog === "numbering" && s ? <NumberingDialog tenantId={tenantId} settings={s} onClose={() => setDialog(null)} /> : null}
    </section>
  );
}
