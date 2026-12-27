import { useState } from "react";
import { StatusBadge } from "@/components/app/status-badge";
import { formatDateGB } from "@/lib/domain/dates";
import type { Receipts, Receivables } from "@/lib/domain/xero-receivables";
import { gbp, HEAD } from "../cash-parts";
import { CARD, customerName, EMPTY, H2, PAGE, plural, ShowMore, type OpenInvoices } from "./parts";

/** Payments Xero recorded against the invoices in the copy. Shown for checking only: never added to a bank balance here. */
export function XeroReceipts({ receipts, r, paidSince, onInvoices }: { receipts: Receipts; r: Receivables; paidSince: string | null; onInvoices: OpenInvoices }) {
  const [limit, setLimit] = useState(PAGE);
  const page = receipts.rows.slice(0, limit);
  return (
    <div>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div className={`${CARD} min-w-0 p-4`}><dt className={HEAD}>Received In Last 30 Days</dt><dd className="mt-2 font-display text-2xl font-bold tabular-nums text-foreground">{gbp(receipts.last30)}</dd><dd className="mt-1 text-xs text-muted-foreground">{plural(receipts.last30Count, "payment")} dated in the last 30 days</dd></div>
        <div className={`${CARD} min-w-0 p-4`}><dt className={HEAD}>Part-Paid Invoices</dt><dd className="mt-2 font-display text-2xl font-bold tabular-nums text-foreground">{r.partPaidCount}</dd><dd className="mt-1 text-xs text-muted-foreground">{r.partPaidCount ? <button type="button" className="underline underline-offset-2" onClick={() => onInvoices({ filter: "part_paid" })}>{gbp(r.partPaidReceived)} received so far, still owed more</button> : "No invoice is part paid"}</dd></div>
        <div className={`${CARD} min-w-0 p-4`}><dt className={HEAD}>Credited In Xero</dt><dd className="mt-2 font-display text-2xl font-bold tabular-nums text-foreground">{gbp(r.credited)}</dd><dd className="mt-1 text-xs text-muted-foreground">{r.creditedCount ? <button type="button" className="underline underline-offset-2" onClick={() => onInvoices({ filter: "credited" })}>On {plural(r.creditedCount, "invoice")}; a credit is not a payment</button> : "No credits applied"}</dd></div>
      </dl>
      <h2 className={`${H2} mt-6`}>Payments In This Copy</h2>
      {page.length ? (
        <div className={`${CARD} mt-3`}>
          <ul aria-label="Payments recorded in Xero" className="divide-y divide-border">
            {page.map(({ payment: p, invoice: x, partPayment }) => (
              <li key={p.xero_payment_id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 px-4 py-2.5 text-sm md:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <span className="hidden tabular-nums text-muted-foreground md:block">{p.payment_date ? formatDateGB(p.payment_date) : "No date"}</span>
                <div className="min-w-0">
                  <button type="button" onClick={() => onInvoices({ filter: "all", search: x?.invoice_number.trim() ?? "" })} disabled={!x?.invoice_number.trim()} className="max-w-full truncate text-left font-medium text-foreground underline-offset-2 enabled:hover:underline" aria-label={`Show invoice ${x?.invoice_number.trim() || "with no number"}`}>{x?.invoice_number.trim() || "No Number"}</button>
                  <p className="break-words text-xs text-muted-foreground">{customerName(x?.contact_name.trim() ?? "")}<span className="md:hidden"> · {p.payment_date ? formatDateGB(p.payment_date) : "no date"}</span></p>
                </div>
                <span className="hidden min-w-0 break-words text-xs text-muted-foreground md:block">{p.reference}</span>
                <div className="text-right"><p className="font-semibold tabular-nums text-foreground">{gbp(p.amount)}</p>{partPayment ? <StatusBadge tone="pending">Part Payment</StatusBadge> : null}</div>
              </li>
            ))}
          </ul>
          <ShowMore shown={page.length} total={receipts.rows.length} onMore={() => setLimit((n) => n + PAGE)} />
        </div>
      ) : <p className={`${EMPTY} mt-3`}>This copy holds no payments against its invoices.</p>}
      <p className="mt-2 text-xs text-muted-foreground">Only payments Xero changed {paidSince ? `since ${formatDateGB(paidSince)}` : "in its request window"} are in the copy, so this is not a full payment history. Xero payments are never added to your bank balance here; update the balance in Cash Flow And Payments yourself.</p>
    </div>
  );
}
