import { useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateGB, type DateOnly } from "@/lib/domain/dates";
import { CASH_CHOICE_LABEL, cashChoice, type Match, type ReconRow, type XeroPayment } from "@/lib/domain/xero-sync";
import { customerKey, filterRows, INVOICE_FILTERS, isOpen, type InvoiceFilter } from "@/lib/domain/xero-receivables";
import { gbp } from "../cash-parts";
import { CARD, customerName, daysLate, EMPTY, PAGE, plural, ShowMore } from "./parts";

const MATCH: Record<Match, { label: string; tone: "ok" | "paused" | "pending" }> = {
  agrees: { label: "Agrees With Your Record", tone: "ok" },
  differs: { label: "Differs From Your Record", tone: "paused" },
  not_recorded: { label: "Not Recorded Here", tone: "pending" },
};
const COLS = "grid grid-cols-[1.25rem_minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-3 py-2.5 md:grid-cols-[1.25rem_minmax(0,1.2fr)_minmax(0,1.1fr)_6.5rem_8.5rem_minmax(0,1.3fr)_2rem] md:items-start";

export interface InvoiceView { filter: InvoiceFilter; search: string; customer: string | null }

/**
 * The invoice list: narrowed by status, customer and search, each row opening to its payments and the record held
 * here. Ticking is offered only for invoices the cash forecast may follow; the database checks the same rules again.
 */
export function XeroInvoices({ rows, payments, today, view, onView, chosen, blocked, ticked, onTick, onAdd, duplicates }: {
  rows: ReconRow[]; payments: XeroPayment[]; today: DateOnly; view: InvoiceView; onView: (v: InvoiceView) => void;
  chosen: ReadonlySet<string>; blocked: string | null; ticked: ReadonlySet<string>; onTick: (id: string, on: boolean) => void; onAdd: () => void; duplicates: ReadonlySet<string>;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const shown = filterRows(rows, view, today);
  const page = shown.slice(0, limit);
  const shownOutstanding = Math.round(shown.filter((r) => isOpen(r.xero)).reduce((a, r) => a + Math.round(r.xero.amount_due * 100), 0)) / 100;
  const eligible = rows.filter((r) => cashChoice(r, chosen) === "eligible");
  const picked = eligible.filter((r) => ticked.has(r.xero.xero_invoice_id));
  const pickedTotal = Math.round(picked.reduce((a, r) => a + Math.round(r.xero.amount_due * 100), 0)) / 100;
  const customer = view.customer === null ? null : rows.find((r) => customerKey(r.xero.contact_name) === view.customer)?.xero.contact_name.trim() ?? "";
  const set = (patch: Partial<InvoiceView>) => { setLimit(PAGE); onView({ ...view, ...patch }); };
  const toggle = (id: string) => setOpen((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_18rem] md:items-start">
        <div role="group" aria-label="Show" className="-mx-1 flex flex-wrap gap-1.5 px-1">
          {INVOICE_FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={view.filter === f.key} onClick={() => set({ filter: f.key })}
              className={`rounded-full border px-3 py-1 text-xs font-semibold outline-hidden focus-visible:ring-3 focus-visible:ring-ring ${view.filter === f.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>{f.label}</button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={view.search} onChange={(e) => set({ search: e.target.value })} placeholder="Invoice number or contact" aria-label="Search invoices by number or contact" className="pl-8" maxLength={100} />
        </div>
      </div>
      {customer !== null ? (
        <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-sm">
          <span className="min-w-0 truncate">Customer: <span className="font-semibold text-foreground">{customerName(customer)}</span></span>
          <button type="button" onClick={() => set({ customer: null })} aria-label="Show every customer" className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-3.5" aria-hidden /></button>
        </p>
      ) : null}
      <p role="status" className="mt-3 text-sm text-muted-foreground">{shown.length ? `${plural(shown.length, "invoice")} shown, ${gbp(shownOutstanding)} outstanding in Xero.` : "No invoice in this copy matches."}</p>

      <div className={`${CARD} mt-3 grid grid-cols-1 items-center gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto]`}>
        <p className="min-w-0 text-sm text-muted-foreground">{blocked ?? (picked.length ? `${picked.length} ticked, ${gbp(pickedTotal)} outstanding in Xero.` : eligible.length ? `${plural(eligible.length, "invoice")} can be added to the cash forecast. Tick the ones to follow.` : "No invoice in this copy can be added to the cash forecast.")}</p>
        <Button size="sm" disabled={!!blocked || !picked.length} onClick={onAdd}>Add Ticked To Cash Forecast</Button>
      </div>

      {page.length ? (
        <div className={`${CARD} mt-3`}>
          <div aria-hidden className={`${COLS} hidden border-b border-border text-xs font-medium text-muted-foreground md:grid`}>
            <span /><span>Invoice</span><span>Contact</span><span>Due</span><span className="text-right">Outstanding</span><span>Against Your Records</span><span />
          </div>
          <ul aria-label="Sales invoices in Xero" className="divide-y divide-border">
            {page.map((row) => {
              const { xero: x, match, manual: m, differences } = row;
              const choice = cashChoice(row, chosen);
              const id = x.xero_invoice_id;
              const name = x.invoice_number.trim() || "No Number";
              const isOpenRow = open.has(id);
              const late = x.due_date && isOpen(x) && x.due_date < today ? daysLate(x.due_date, today) : 0;
              const pays = isOpenRow ? payments.filter((p) => p.xero_invoice_id === id) : [];
              const duplicate = !!x.invoice_number.trim() && duplicates.has(x.invoice_number.trim().toLowerCase());
              return (
                <li key={id} className={`${COLS} text-sm`}>
                  <div className="pt-0.5">{choice === "eligible" ? <input type="checkbox" className="size-4 accent-primary" disabled={!!blocked} checked={ticked.has(id)} onChange={(e) => onTick(id, e.target.checked)} aria-label={`Add ${x.invoice_number.trim() || "invoice with no number"} to the cash forecast`} /> : null}</div>
                  <div className="min-w-0">
                    <p className="break-words font-medium text-foreground">{name}</p>
                    <p className={`text-xs ${late ? "font-semibold text-warning-foreground" : "text-muted-foreground"}`}>{x.status === "PAID" ? "Paid in Xero" : !isOpen(x) ? "Nothing outstanding" : late ? `Overdue by ${plural(late, "day")}` : "Awaiting payment"}</p>
                    <p className="mt-0.5 break-words text-xs text-muted-foreground md:hidden">{customerName(x.contact_name.trim())} · {x.due_date ? `due ${formatDateGB(x.due_date)}` : "no due date"}</p>
                  </div>
                  <div className="hidden min-w-0 break-words md:block">{customerName(x.contact_name.trim())}</div>
                  <div className="hidden tabular-nums md:block">{x.due_date ? formatDateGB(x.due_date) : "No due date"}</div>
                  <div className="text-right"><p className="font-semibold tabular-nums text-foreground">{gbp(x.amount_due)}</p><p className="text-xs tabular-nums text-muted-foreground">of {gbp(x.total)}</p></div>
                  <div className="col-start-2 min-w-0 md:col-start-auto">
                    <StatusBadge tone={MATCH[match].tone}>{MATCH[match].label}</StatusBadge>
                    {duplicate ? <span className="mt-1 block text-xs text-warning-foreground">This number is on more than one Xero invoice</span> : null}
                    {m && differences.length ? <span className="mt-1 block text-xs text-muted-foreground">{[differences.includes("total") ? `total here ${gbp(m.gross_total)}` : "", differences.includes("outstanding") ? `outstanding here ${gbp(m.outstanding)}` : ""].filter(Boolean).join("; ")}</span> : null}
                  </div>
                  <div className="col-start-3 row-start-2 justify-self-end md:col-start-auto md:row-start-auto">
                    <button type="button" onClick={() => toggle(id)} aria-expanded={isOpenRow} aria-label={`${isOpenRow ? "Hide" : "Show"} details for ${name}`} className="rounded-md p-1 text-muted-foreground outline-hidden hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring"><ChevronDown className={`size-4 transition-transform ${isOpenRow ? "rotate-180" : ""}`} aria-hidden /></button>
                  </div>
                  {isOpenRow ? (
                    <div className="col-span-full rounded-md bg-muted/50 p-3">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
                        {([["Invoice Date", x.issue_date ? formatDateGB(x.issue_date) : "Not given"], ["Due Date", x.due_date ? formatDateGB(x.due_date) : "Not given"], ["Total", gbp(x.total)], ["Paid", gbp(x.amount_paid)], ["Credited", x.amount_credited ? gbp(x.amount_credited) : "None"], ["Outstanding", gbp(x.amount_due)]] as const).map(([k, v]) => (
                          <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tabular-nums text-foreground">{v}</dd></div>
                        ))}
                      </dl>
                      <p className="mt-3 text-xs font-semibold text-foreground">Payments In This Copy</p>
                      {pays.length ? (
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          {pays.map((p) => <li key={p.xero_payment_id} className="grid grid-cols-[6rem_auto_minmax(0,1fr)] gap-3"><span className="tabular-nums">{p.payment_date ? formatDateGB(p.payment_date) : "No date"}</span><span className="font-medium tabular-nums text-foreground">{gbp(p.amount)}</span><span className="min-w-0 break-words">{p.reference}</span></li>)}
                        </ul>
                      ) : <p className="mt-1 text-xs text-muted-foreground">{x.amount_paid > 0 ? "None listed: the payment may be older than this copy reaches, or a credit applied in Xero." : "None."}</p>}
                      <p className="mt-3 text-xs text-muted-foreground"><span className="font-semibold text-foreground">Your record: </span>{m ? `${m.invoice_number}, total ${gbp(m.gross_total)}, outstanding ${gbp(m.outstanding)}.` : "No invoice recorded here under this number."} <span className="font-semibold text-foreground">Cash forecast: </span>{CASH_CHOICE_LABEL[choice]}.</p>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <ShowMore shown={page.length} total={shown.length} onMore={() => setLimit((n) => n + PAGE)} />
        </div>
      ) : <p className={`${EMPTY} mt-3`}>{rows.length ? "Nothing matches. Choose another filter or clear the search." : "Xero returned no authorised or paid GBP sales invoices."}</p>}
    </div>
  );
}
