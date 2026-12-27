import { ChevronRight } from "lucide-react";
import type { Reconciliation } from "@/lib/domain/xero-sync";
import { sharePercent, type Exceptions, type Receivables } from "@/lib/domain/xero-receivables";
import { gbp, HEAD } from "../cash-parts";
import { Bar, CARD, customerName, EMPTY, H2, plural, type OpenInvoices } from "./parts";

/** What Xero says is owed, at a glance. Every card opens the invoices behind its figure. */
export function XeroSummary({ r, recon, exceptions, onInvoices, onTab }: { r: Receivables; recon: Reconciliation; exceptions: Exceptions; onInvoices: OpenInvoices; onTab: (tab: "customers" | "exceptions" | "receipts") => void }) {
  const cards: { label: string; value: string; note: string; filter: "open" | "overdue" | "due7" | "due30"; warn?: boolean }[] = [
    { label: "Outstanding In Xero", value: gbp(r.outstanding), note: plural(r.openCount, "invoice"), filter: "open" },
    { label: "Overdue", value: gbp(r.overdue), note: r.overdueCount ? `${plural(r.overdueCount, "invoice")} past the due date` : "Nothing past its due date", filter: "overdue", warn: r.overdueCount > 0 },
    { label: "Due In Next 7 Days", value: gbp(r.dueIn7), note: `${plural(r.dueIn7Count, "invoice")}, today included`, filter: "due7" },
    { label: "Due In Next 30 Days", value: gbp(r.dueIn30), note: `${plural(r.dueIn30Count, "invoice")}, includes the next 7 days`, filter: "due30" },
  ];
  const top = r.customers.slice(0, 5);
  return (
    <div className="space-y-6">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Receivables in Xero">
        {cards.map((c) => (
          <li key={c.label} className="min-w-0">
            <button type="button" onClick={() => onInvoices({ filter: c.filter })} aria-label={`${c.label}: ${c.value}. Show these invoices`}
              className={`${CARD} group h-full w-full p-4 text-left outline-hidden transition-colors hover:border-primary focus-visible:ring-3 focus-visible:ring-ring`}>
              <span className={`${HEAD} block`}>{c.label}</span>
              <span className={`mt-2 block break-words font-display text-2xl font-bold tabular-nums ${c.warn ? "text-warning-foreground" : "text-foreground"}`}>{c.value}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{c.note}</span>
            </button>
          </li>
        ))}
      </ul>

      {r.openCount === 0 ? <p className={EMPTY}>Nothing is outstanding in this Xero copy, so there is no ageing or customer breakdown to show.</p> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-label="Ageing of outstanding invoices">
            <h2 className={H2}>Ageing</h2>
            <p className="mt-1 text-sm text-muted-foreground">Outstanding amounts by how far past the due date they are today.</p>
            <ul className={`${CARD} mt-3 divide-y divide-border`}>
              {r.ageing.filter((b) => b.key !== "no_due_date" || b.count > 0).map((b) => (
                <li key={b.key} className="px-4 py-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-sm">
                    <span className="min-w-0 text-foreground">{b.label}<span className="ml-2 text-xs text-muted-foreground">{plural(b.count, "invoice")}</span></span>
                    <span className="font-semibold tabular-nums text-foreground">{gbp(b.amount)}<span className="ml-2 inline-block w-9 text-right text-xs font-normal text-muted-foreground">{sharePercent(b.share)}</span></span>
                  </div>
                  <div className="mt-1.5"><Bar share={b.share} tone={b.key === "not_due" || b.key === "no_due_date" ? "primary" : "warning"} /></div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Customer concentration">
            <h2 className={H2}>Customer Balances</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {r.customers.length === 1 ? "One customer owes the whole outstanding amount." : `The largest customer owes ${sharePercent(r.largestShare)} of the outstanding amount${r.customers.length > 3 ? `; the largest three owe ${sharePercent(r.topThreeShare)}` : ""}.`}
            </p>
            <ul className={`${CARD} mt-3 divide-y divide-border`}>
              {top.map((c) => (
                <li key={c.key} className="px-4 py-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 text-sm">
                    <button type="button" onClick={() => onInvoices({ filter: "open", customer: c.key })} className="min-w-0 truncate text-left font-medium text-foreground underline-offset-2 hover:underline" aria-label={`Show outstanding invoices for ${customerName(c.name)}`}>{customerName(c.name)}</button>
                    <span className="font-semibold tabular-nums text-foreground">{gbp(c.outstanding)}<span className="ml-2 inline-block w-9 text-right text-xs font-normal text-muted-foreground">{sharePercent(c.share)}</span></span>
                  </div>
                  <div className="mt-1.5"><Bar share={c.share} /></div>
                </li>
              ))}
            </ul>
            {r.customers.length > top.length ? <button type="button" onClick={() => onTab("customers")} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary underline underline-offset-2">All {r.customers.length} Customers<ChevronRight className="size-4" aria-hidden /></button> : null}
          </section>
        </div>
      )}

      <section aria-label="Against your records">
        <h2 className={H2}>Against Your Records</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {([["Agree With Your Records", recon.agree], ["Differ From Your Records", recon.differ], ["In Xero, Not Recorded Here", recon.notRecorded], ["Recorded Here, Not In Xero", recon.onlyHere.length]] as const).map(([label, n]) => (
            <div key={label} className={`${CARD} min-w-0 p-4`}><dt className={HEAD}>{label}</dt><dd className="mt-2 font-display text-2xl font-bold tabular-nums text-foreground">{n}</dd></div>
          ))}
        </dl>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          <button type="button" onClick={() => onTab("exceptions")} className="font-semibold text-primary underline underline-offset-2">{exceptions.total ? `Review ${plural(exceptions.total, "Exception")}` : "No Exceptions To Review"}</button>
          {r.partPaidCount ? <button type="button" onClick={() => onInvoices({ filter: "part_paid" })} className="underline underline-offset-2">{plural(r.partPaidCount, "invoice")} part paid ({gbp(r.partPaidReceived)} received so far)</button> : null}
          {r.creditedCount ? <button type="button" onClick={() => onInvoices({ filter: "credited" })} className="underline underline-offset-2">{gbp(r.credited)} credited on {plural(r.creditedCount, "invoice")}</button> : null}
          {r.noDueDateCount ? <span>{gbp(r.noDueDate)} has no due date in Xero</span> : null}
        </div>
      </section>
    </div>
  );
}
