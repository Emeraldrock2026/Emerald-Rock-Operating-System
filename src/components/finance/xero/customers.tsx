import { formatDateGB } from "@/lib/domain/dates";
import { sharePercent, type Receivables } from "@/lib/domain/xero-receivables";
import { gbp } from "../cash-parts";
import { Bar, CARD, customerName, EMPTY, plural, type OpenInvoices } from "./parts";

/** Who owes what, largest first. Grouped by the contact name Xero gave, because the copy holds no contact identifier. */
export function XeroCustomers({ r, onInvoices }: { r: Receivables; onInvoices: OpenInvoices }) {
  if (!r.customers.length) return <p className={EMPTY}>Nothing is outstanding in this Xero copy, so no customer has a balance.</p>;
  return (
    <div>
      <p className="text-sm text-muted-foreground">{plural(r.customers.length, "customer")} with {gbp(r.outstanding)} outstanding in Xero. {r.customers.length > 1 ? `The largest owes ${sharePercent(r.largestShare)}${r.customers.length > 3 ? ` and the largest three ${sharePercent(r.topThreeShare)}` : ""} of it.` : ""}</p>
      <ul aria-label="Customer balances in Xero" className={`${CARD} mt-3 divide-y divide-border`}>
        {r.customers.map((c) => (
          <li key={c.key} className="px-4 py-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="min-w-0">
                <button type="button" onClick={() => onInvoices({ filter: "open", customer: c.key })} className="max-w-full truncate text-left font-medium text-foreground underline-offset-2 hover:underline" aria-label={`Show outstanding invoices for ${customerName(c.name)}`}>{customerName(c.name)}</button>
                <p className="text-xs text-muted-foreground">{plural(c.invoices, "invoice")}{c.oldestDue ? ` · earliest due ${formatDateGB(c.oldestDue)}` : ""}</p>
              </div>
              <div className="text-right">
                <p className="font-semibold tabular-nums text-foreground">{gbp(c.outstanding)}<span className="ml-2 text-xs font-normal text-muted-foreground">{sharePercent(c.share)}</span></p>
                <p className={`text-xs tabular-nums ${c.overdue ? "font-semibold text-warning-foreground" : "text-muted-foreground"}`}>{c.overdue ? `${gbp(c.overdue)} overdue on ${plural(c.overdueInvoices, "invoice")}` : "Nothing overdue"}</p>
              </div>
            </div>
            <div className="mt-2"><Bar share={c.share} /></div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">Customers are grouped by the contact name on each invoice, ignoring capital letters. Two Xero contacts with the same name appear as one, and one contact renamed between invoices appears as two.</p>
    </div>
  );
}
