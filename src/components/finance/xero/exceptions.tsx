import { useState } from "react";
import { StatusBadge } from "@/components/app/status-badge";
import { EXCEPTION_LABEL, type ExceptionKind, type Exceptions } from "@/lib/domain/xero-receivables";
import { gbp } from "../cash-parts";
import { CARD, customerName, EMPTY, PAGE, plural, ShowMore, type OpenInvoices } from "./parts";

const WHAT: Record<ExceptionKind, string> = {
  duplicate_in_xero: "Matching is by invoice number, so these cannot be told apart. Check them in Xero.",
  total_differs: "The invoice total in Xero is not the total recorded here.",
  outstanding_differs: "Xero and your record disagree about how much is still owed, often a receipt recorded in one and not the other.",
  missing_here: "Money is owed on these in Xero and no invoice is recorded here under the same number.",
  missing_in_xero: "Recorded here, with no authorised or paid GBP invoice under that number in this copy. It may be a draft, voided, in another currency, or paid before the copy's reach.",
  no_number: "These have no invoice number in Xero, so they can never be matched to a record here.",
};
const figure = (n: number | null) => (n === null ? "—" : gbp(n));

/** Where Xero and the invoices recorded here do not line up. A list to act on by hand: nothing is changed in either. */
export function XeroExceptions({ e, manualDuplicates, compared, onInvoices }: { e: Exceptions; manualDuplicates: string[]; compared: { xero: number; here: number }; onInvoices: OpenInvoices }) {
  const [kind, setKind] = useState<ExceptionKind | "all">("all");
  const [limit, setLimit] = useState(PAGE);
  const kinds = (Object.keys(e.counts) as ExceptionKind[]).filter((k) => e.counts[k] > 0);
  const rows = e.rows.filter((x) => kind === "all" || x.kind === kind);
  const page = rows.slice(0, limit);
  if (!e.total) {
    return <p className={EMPTY}>{compared.xero === 0 && compared.here === 0 ? "There is nothing to compare yet: this Xero copy has no invoices and none are recorded here." : compared.here === 0 ? "No invoices are recorded here, and nothing in this Xero copy is outstanding, duplicated or unnumbered." : `No differences found between ${plural(compared.xero, "Xero invoice")} in this copy and ${plural(compared.here, "invoice")} recorded here.`}</p>;
  }
  return (
    <div>
      <p className="text-sm text-muted-foreground">{plural(e.total, "difference")} to check. These are shown, never applied: correct the record in Xero or here yourself.</p>
      {manualDuplicates.length ? <p role="alert" className="mt-2 text-sm text-warning-foreground">More than one invoice is recorded here under the same number ({manualDuplicates.slice(0, 5).join(", ")}), so matching for those is unreliable.</p> : null}
      <div role="group" aria-label="Kind of exception" className="mt-3 flex flex-wrap gap-1.5">
        {(["all", ...kinds] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setLimit(PAGE); }}
            className={`rounded-full border px-3 py-1 text-xs font-semibold outline-hidden focus-visible:ring-3 focus-visible:ring-ring ${kind === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>{k === "all" ? `All (${e.total})` : `${EXCEPTION_LABEL[k]} (${e.counts[k]})`}</button>
        ))}
      </div>
      {kind !== "all" ? <p className="mt-2 text-sm text-muted-foreground">{WHAT[kind]}</p> : null}
      <div className={`${CARD} mt-3`}>
        <ul aria-label="Exceptions" className="divide-y divide-border">
          {page.map((x) => (
            <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1.3fr)]">
              <div className="min-w-0">
                {x.invoiceNumber ? <button type="button" onClick={() => onInvoices({ filter: "all", search: x.invoiceNumber })} disabled={x.kind === "missing_in_xero"} className="max-w-full truncate text-left font-medium text-foreground underline-offset-2 enabled:hover:underline" aria-label={x.kind === "missing_in_xero" ? x.invoiceNumber : `Show invoice ${x.invoiceNumber}`}>{x.invoiceNumber}</button> : <span className="font-medium text-foreground">No Number</span>}
                <p className="break-words text-xs text-muted-foreground">{x.kind === "missing_in_xero" ? "Recorded in this app" : customerName(x.contact)}</p>
              </div>
              <div className="col-span-full min-w-0 md:col-span-1"><StatusBadge tone={x.kind === "missing_here" || x.kind === "missing_in_xero" ? "pending" : "paused"}>{EXCEPTION_LABEL[x.kind]}</StatusBadge></div>
              <dl className="col-span-full grid grid-cols-3 gap-2 text-xs md:col-span-1">
                <div><dt className="text-muted-foreground">Xero</dt><dd className="font-medium tabular-nums text-foreground">{figure(x.xero)}</dd></div>
                <div><dt className="text-muted-foreground">Here</dt><dd className="font-medium tabular-nums text-foreground">{figure(x.here)}</dd></div>
                <div><dt className="text-muted-foreground">Difference</dt><dd className="font-medium tabular-nums text-foreground">{x.difference === null ? "—" : `${x.difference > 0 ? "+" : ""}${gbp(x.difference)}`}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
        <ShowMore shown={page.length} total={rows.length} onMore={() => setLimit((n) => n + PAGE)} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Xero and Here show the figure being compared: the invoice total for a total difference or a duplicate, otherwise the amount outstanding. Difference is Xero less here. A paid Xero invoice with no record here is not listed.</p>
    </div>
  );
}
