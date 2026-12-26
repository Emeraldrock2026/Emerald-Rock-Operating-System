import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { categoryLabel } from "@/lib/domain/expenses";
import { gbp } from "@/lib/domain/invoice-money";
import { receiptBytes } from "@/lib/expenses-data";
import type { DraftCharge, DraftExpense, DraftLine, InvoiceDraft } from "@/lib/invoice-data";
import { buildInvoicePack } from "@/lib/invoice-pack-pdf";
import { loadPageLogo, savePdf } from "@/lib/pdf-brand";
import { useTenant } from "@/lib/use-tenant";

const HEAD = "font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground";
interface Built { bytes: Uint8Array; pages: number; included: string[]; skipped: string[]; left: number; name: string }
const label = (x: DraftExpense) => `${categoryLabel(x.category)}, ${formatDateGB(x.expense_date)}, ${gbp(x.amount)}: ${x.details}`;

/**
 * The backing pack for a reviewed draft. It is built on this device from the draft's frozen, client-safe copy only: approved
 * time with its client narrative, and recharged expenses. A receipt goes in only if it is ticked here; nothing is ticked to
 * start with. Internal notes, pay and costs are not part of the frozen copy and never reach the pack. Nothing is sent or stored.
 */
export function EvidencePack({ tenantId: _tenantId, draft: d, lines, expenses, charges = [], blocked }: { tenantId: string; draft: InvoiceDraft; lines: readonly DraftLine[]; expenses: readonly DraftExpense[]; charges?: readonly DraftCharge[]; blocked: boolean }) {
  const { ctx } = useTenant();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [safe, setSafe] = useState(false);
  const [built, setBuilt] = useState<Built | null>(null);
  const withReceipt = expenses.filter((x) => x.receipt_path);
  const toggle = (id: string, on: boolean) => { setBuilt(null); setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; }); };
  const build = useMutation({
    mutationFn: async (): Promise<Built> => {
      const chosen = withReceipt.filter((x) => picked.has(x.id));
      const receipts: { label: string; bytes: ArrayBuffer; mime: string }[] = [];
      const unopened: string[] = [];
      for (const x of chosen) {
        const file = await receiptBytes(x.receipt_path ?? "");
        if (file) receipts.push({ label: label(x), ...file }); else unopened.push(`${label(x)} (the file couldn't be opened)`);
      }
      const pack = await buildInvoicePack({
        business: ctx.tenant?.businessName ?? "", colour: ctx.tenant?.brandColour ?? "#2f8c6c", logo: await loadPageLogo(ctx.tenant?.logoPath),
        reference: d.reference, status: d.status, projectReference: d.project_reference, projectName: d.project_name, clientName: d.client_name, poReference: d.po_reference,
        periodFrom: d.period_from, periodTo: d.period_to, invoiceDate: d.invoice_date, dueDate: d.due_date, vatRate: d.vat_rate,
        lines: lines.map((l) => ({ date: l.work_date, person: l.employee_name, hours: l.hours, rate: l.rate, value: l.value, narrative: l.narrative, rate_basis: l.rate_basis, day_rate: l.day_rate, hours_per_day: l.hours_per_day })),
        charges: charges.map((c) => ({ label: c.label, amount: c.amount })),
        expenses: expenses.map((x) => ({ date: x.expense_date, category: x.category, details: x.details, person: x.person, amount: x.amount })),
        receipts,
      });
      const skipped = [...unopened, ...pack.skipped.map((s) => `${s} (not a PDF, PNG or JPEG that can be read)`)];
      return { bytes: pack.bytes, pages: pack.pages, included: receipts.map((r) => r.label).filter((l) => !pack.skipped.includes(l)), skipped, left: withReceipt.length - chosen.length, name: `${d.reference}-evidence-pack.pdf` };
    },
    onSuccess: (b) => { setBuilt(b); toast.success(b.skipped.length ? "Pack built, but some receipts could not be included." : "Evidence pack built. Nothing was sent."); },
    onError: (e) => toast.error(friendlyError(e)),
  });

  if (d.status !== "reviewed") return <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">Mark this draft as reviewed to build its evidence pack or a final invoice.</p>;
  return (
    <section aria-labelledby="evidence-pack" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="space-y-1">
        <h3 id="evidence-pack" className="font-display text-base font-bold text-foreground">Evidence Pack (PDF)</h3>
        <p className="text-sm text-muted-foreground">A supporting document for the client: the approved time with its client description, any agreed fee charges, the recharged expenses, the totals, and only the receipts you tick. Internal notes, pay and costs are never included. It is built on this device and is not sent or stored.</p>
      </div>
      {blocked ? <p role="alert" className="text-sm text-destructive">This draft's amounts don't add up, so no pack can be built from it.</p> : (
        <>
          <fieldset className="space-y-2">
            <legend className={HEAD}>Receipts To Include</legend>
            {expenses.length === 0 ? <p className="text-sm text-muted-foreground">This draft has no expenses, so there are no receipts to choose.</p> : (
              <ul className="space-y-1.5 text-sm">
                {expenses.map((x) => (
                  <li key={x.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
                    <input id={`rc-${x.id}`} type="checkbox" className="mt-1 size-4" disabled={!x.receipt_path || build.isPending} checked={picked.has(x.id)} onChange={(e) => toggle(x.id, e.target.checked)} />
                    <label htmlFor={`rc-${x.id}`} className="min-w-0 break-words">{label(x)}{x.receipt_path ? "" : <span className="block text-xs text-muted-foreground">No receipt on file. The expense line is still listed in the pack.</span>}</label>
                  </li>
                ))}
              </ul>
            )}
            {withReceipt.length ? <p className="text-xs text-muted-foreground">Receipts are private. Open each one in Expenses first and tick only those that are suitable for the client to see.</p> : null}
          </fieldset>
          {picked.size > 0 ? (
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4" checked={safe} onChange={(e) => setSafe(e.target.checked)} />
              <span>I have checked that each ticked receipt is suitable to share with {d.client_name}.</span></label>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={build.isPending || (picked.size > 0 && !safe)} onClick={() => build.mutate()}>{build.isPending ? "Building…" : picked.size ? `Build Pack With ${picked.size} ${picked.size === 1 ? "receipt" : "receipts"}` : "Build Pack Without Receipts"}</Button>
            {built ? <Button type="button" size="sm" variant="outline" onClick={() => savePdf(built.bytes, built.name)}>Download {built.name}</Button> : null}
          </div>
          {built ? (
            <div role="status" aria-label="Evidence pack result" className="space-y-2 rounded-lg border border-border bg-background px-4 py-3 text-sm">
              <p className="font-medium text-foreground">{`Pack ready: ${built.pages} ${built.pages === 1 ? "page" : "pages"}, ${lines.length} time ${lines.length === 1 ? "entry" : "entries"}, ${expenses.length} ${expenses.length === 1 ? "expense" : "expenses"}, ${built.included.length} ${built.included.length === 1 ? "receipt" : "receipts"} included.`}</p>
              {built.skipped.length ? (
                <div className="text-warning-foreground"><p className="font-semibold">Skipped files, not in the pack:</p><ul className="list-disc pl-5">{built.skipped.map((s) => <li key={s} className="break-words">{s}</li>)}</ul></div>
              ) : null}
              {built.left > 0 ? <p className="text-muted-foreground">{`${built.left} ${built.left === 1 ? "receipt was" : "receipts were"} left out because ${built.left === 1 ? "it was" : "they were"} not ticked.`}</p> : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
