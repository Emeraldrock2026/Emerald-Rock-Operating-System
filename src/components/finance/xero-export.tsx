import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { hrs } from "@/components/time/sheet-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import { buildXeroRows, checkExportForm, parseXeroTemplate, TEMPLATE_MAX_BYTES, xeroCsv, xeroFileName, type ExportForm, type XeroTemplate } from "@/lib/domain/xero-export";
import { financeKey } from "@/lib/finance-data";
import { recordInvoiceExport, type DraftExport, type DraftLine, type InvoiceDraft } from "@/lib/invoice-data";

const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";
const gbp = (n: number) => formatGBP(n).replace("-", "−");

/** Reads the chosen file in the browser only. It is never uploaded or kept. */
async function readTemplate(file: File): Promise<{ template: XeroTemplate } | { error: string }> {
  if (file.size > TEMPLATE_MAX_BYTES) return { error: "That file is too large to be a blank Xero template." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return { error: "That file couldn't be read as CSV. Download a fresh template from Xero." }; }
  const r = parseXeroTemplate(text, bom);
  return r.ok ? { template: r.template } : { error: r.error };
}

function download(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ExportHistory({ exports, timeZone }: { exports: readonly DraftExport[]; timeZone: string }) {
  if (exports.length === 0) return null;
  return (
    <section aria-label="Xero export history" className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <h3 className={HEAD}>Xero CSV Exports</h3>
      <ol className="mt-2 space-y-1.5 text-sm">
        {exports.map((x) => (
          <li key={x.id} className="break-words">
            <span className="tabular-nums text-muted-foreground">{formatTimestamp(x.exported_at, timeZone)}</span> · File prepared as Xero invoice {x.xero_invoice_number} for {x.xero_contact_name}, {gbp(x.total_value)} ex VAT, account {x.account_code}, tax "{x.tax_type}"{x.repeat ? " (repeat export)" : ""}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">This records that a file was prepared here. It doesn't show whether the file was imported into Xero.</p>
    </section>
  );
}

export function XeroExport({ tenantId, draft, lines, exports }: { tenantId: string; draft: InvoiceDraft; lines: readonly DraftLine[]; exports: readonly DraftExport[] }) {
  const last = exports[exports.length - 1];
  const [template, setTemplate] = useState<XeroTemplate | null>(null);
  const [templateName, setTemplateName] = useState("");
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [form, setForm] = useState<ExportForm>(() => ({
    contactName: last?.xero_contact_name ?? "", invoiceNumber: last?.xero_invoice_number ?? "", accountCode: last?.account_code ?? "",
    taxType: last?.tax_type ?? "", reference: last?.reference ?? draft.po_reference,
  }));
  const [touched, setTouched] = useState(false);
  const [again, setAgain] = useState(false);
  const [ready, setReady] = useState<{ csv: string; name: string; rows: number; total: number } | null>(null);
  const queryClient = useQueryClient();

  const built = useMemo(() => buildXeroRows(draft, lines), [draft, lines]);
  const errors = checkExportForm(form, draft.reference);
  const formOk = Object.keys(errors).length === 0;
  const repeat = exports.length > 0;
  const change = (k: keyof ExportForm, v: string) => { setForm({ ...form, [k]: v }); setReady(null); };

  const record = useMutation({
    mutationFn: async () => {
      if (!template) throw new Error("EXPORT_MISMATCH: no template");
      const checked = await recordInvoiceExport(tenantId, draft, form, built.rows.length, built.total, again);
      // The file is built from what the database just confirmed, not from what was on screen.
      const fresh = buildXeroRows(checked.draft, checked.lines);
      if (!fresh.reconciled || fresh.rows.length !== built.rows.length || fresh.total !== built.total) throw new Error("EXPORT_MISMATCH: figures changed");
      return { csv: xeroCsv(template, checked.draft, form, fresh.rows), name: xeroFileName(form.invoiceNumber), rows: fresh.rows.length, total: fresh.total };
    },
    onSuccess: (r) => { setReady(r); setAgain(false); toast.success("Export recorded. The file is ready to download. Nothing has been sent to Xero."); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });

  const field = (k: keyof ExportForm, label: string, hint: string, max: number) => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={`xero-${k}`}>{label}</Label>
      <Input id={`xero-${k}`} value={form[k]} maxLength={max} autoComplete="off" spellCheck={false} aria-invalid={touched && !!errors[k]} aria-describedby={`xero-${k}-hint`}
        onChange={(e) => change(k, e.target.value)} onBlur={() => setTouched(true)} />
      <p id={`xero-${k}-hint`} className={`text-xs ${touched && errors[k] ? "text-destructive" : "text-muted-foreground"}`}>{touched && errors[k] ? errors[k] : hint}</p>
    </div>
  );

  return (
    <section aria-labelledby="xero-export" className="space-y-5 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="space-y-1">
        <h3 id="xero-export" className="font-display text-base font-bold text-foreground">Export for Xero (CSV, manual import)</h3>
        <p className="text-sm text-muted-foreground">Prepares a file for you to import into Xero yourself. This app is not connected to Xero: nothing is sent, posted or synced, and the invoice arrives in Xero as a draft only after you import the file.</p>
      </div>

      {repeat ? (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
          <span className="font-semibold">Already exported{last ? ` as Xero invoice ${last.xero_invoice_number}` : ""}.</span> Importing a second file can create a duplicate invoice in Xero. Check Xero first; if the invoice is already there, don't import again.
        </p>
      ) : null}

      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-foreground">1. Choose your blank Xero template</h4>
        <p className="text-sm text-muted-foreground">In Xero: Sales, Invoices, Import, Download template file. Choose that file here without adding anything to it. It is read on this device only and is not uploaded or kept.</p>
        <Label htmlFor="xero-template" className="sr-only">Blank Xero Sales Invoice Template (CSV)</Label>
        <Input id="xero-template" type="file" accept=".csv,text/csv" className="max-w-md" aria-invalid={!!templateError} aria-describedby="xero-template-state"
          onChange={(e) => {
            const file = e.target.files?.[0];
            setReady(null);
            if (!file) { setTemplate(null); setTemplateName(""); setTemplateError(null); return; }
            void readTemplate(file).then((r) => {
              if ("error" in r) { setTemplate(null); setTemplateName(""); setTemplateError(r.error); }
              else { setTemplate(r.template); setTemplateName(file.name); setTemplateError(null); }
            });
          }} />
        <p id="xero-template-state" role="status" className={`text-sm ${templateError ? "text-destructive" : "text-muted-foreground"}`}>
          {templateError ?? (template ? `Template accepted: ${templateName}, ${template.headers.length} columns, headings kept exactly as they are.` : "No template chosen yet.")}
        </p>
        {template && !template.hasReference && form.reference ? <p className="text-sm text-warning-foreground">This template has no Reference column, so the purchase order reference will not be in the file.</p> : null}
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-foreground">2. Details exactly as they are in Xero</h4>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("contactName", "Xero contact name", `Must match the contact in Xero exactly, or Xero creates a new contact. Client here: ${draft.client_name}.`, 255)}
          {field("invoiceNumber", "Xero invoice number", `Your next unused invoice number in Xero. Not the internal reference ${draft.reference}.`, 50)}
          {field("accountCode", "Sales account code", "As shown in your Xero chart of accounts. Leading zeros are kept.", 20)}
          {field("taxType", "Tax rate name", "The full tax rate name as shown in Xero's tax settings. It is not chosen or worked out for you.", 100)}
          {field("reference", "Reference (purchase order)", "Optional. Taken from the draft; change it if Xero should show something else.", 255)}
        </div>
      </div>

      <div className="space-y-2">
        <h4 className="text-sm font-semibold text-foreground">3. Check the file against the draft</h4>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="File rows">
          <table className="w-full min-w-[38rem] text-left text-sm">
            <thead><tr className="border-b border-border text-xs text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-medium">Description</th><th scope="col" className="py-2 pr-3 text-right font-medium">Quantity (Hours)</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">UnitAmount (£/h Ex VAT)</th><th scope="col" className="py-2 text-right font-medium">Line Amount</th>
            </tr></thead>
            <tbody>
              {built.rows.map((r, i) => (
                <tr key={i} className="border-b border-border last:border-0">
                  <td className="py-2 pr-3 break-words">{r.description}</td><td className="py-2 pr-3 text-right tabular-nums">{r.quantity}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.unitAmount}</td><td className="py-2 text-right tabular-nums">{gbp(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">File Hours</dt><dd className="tabular-nums">{hrs(built.hours)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Draft Hours</dt><dd className="tabular-nums">{hrs(draft.total_hours)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">File Total Ex VAT</dt><dd className="font-semibold tabular-nums">{gbp(built.total)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Draft Total Ex VAT</dt><dd className="font-semibold tabular-nums">{gbp(draft.total_value)}</dd></div>
        </dl>
        <p role="status" className={`text-sm ${built.reconciled ? "text-muted-foreground" : "font-semibold text-destructive"}`}>
          {built.reconciled
            ? `The file agrees with the draft. Invoice date ${formatDateGB(draft.invoice_date)}, due ${formatDateGB(draft.due_date)}, GBP, amounts excluding VAT. No tax amount is included.`
            : "The file doesn't add up to the draft, so it can't be exported. Refresh the page; if it still doesn't agree, void this draft and create it again."}
        </p>
      </div>

      <div className="space-y-3">
        <h4 className="text-sm font-semibold text-foreground">4. Record the export and download</h4>
        {repeat ? (
          <label className="flex items-start gap-2 text-sm text-foreground">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={again} onChange={(e) => setAgain(e.target.checked)} />
            <span>I have checked Xero and want to prepare this draft's file again.</span>
          </label>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" className="h-auto min-h-9 max-w-full whitespace-normal py-2 text-left" disabled={!template || !formOk || !built.reconciled || (repeat && !again) || record.isPending}
            onClick={() => { setTouched(true); record.mutate(); }}>{record.isPending ? "Checking…" : repeat ? "Record Repeat Export And Prepare File" : "Record Export And Prepare File"}</Button>
          {ready ? <Button type="button" variant="outline" className="h-auto min-h-9 max-w-full whitespace-normal break-all py-2 text-left" onClick={() => download(ready.csv, ready.name)}>{`Download ${ready.name}`}</Button> : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {ready ? `File ready: ${ready.rows} ${ready.rows === 1 ? "row" : "rows"}, ${gbp(ready.total)} ex VAT. Nothing has been sent to Xero.`
            : !template ? "Choose the blank Xero template first."
            : !formOk ? "Fill in the Xero details above."
            : "The draft is checked again when you press the button, and the export is recorded in this draft's history."}
        </p>
      </div>

      <div className="space-y-2 border-t border-border pt-4 text-sm text-muted-foreground">
        <h4 className="font-semibold text-foreground">Importing Into Xero</h4>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Don't open and re-save the file in a spreadsheet: that can drop leading zeros and change dates.</li>
          <li>In Xero: Sales, Invoices, Import, then browse to the downloaded file.</li>
          <li>When asked about the UnitAmount column, choose <span className="font-semibold text-foreground">Tax Exclusive</span>.</li>
          <li>Import, read Xero's message, and complete the import only if it reports no errors.</li>
          <li>The invoice arrives in Xero as a draft. Check the contact, tax and total there before approving it.</li>
        </ol>
        <p>If you void this draft or bill these hours again after exporting, Xero is not changed. Remove or correct the invoice in Xero separately.</p>
      </div>
    </section>
  );
}
