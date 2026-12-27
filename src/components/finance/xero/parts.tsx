import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { DateOnly } from "@/lib/domain/dates";
import type { InvoiceFilter } from "@/lib/domain/xero-receivables";

/** Shared pieces of Xero Reconciliation. Presentation only: every figure comes from domain/xero-receivables.ts. */
export type XeroTab = "summary" | "invoices" | "customers" | "receipts" | "exceptions";
export const XERO_TABS: { key: XeroTab; label: string }[] = [
  { key: "summary", label: "Summary" }, { key: "invoices", label: "Invoices" }, { key: "customers", label: "Customers" }, { key: "receipts", label: "Receipts" }, { key: "exceptions", label: "Exceptions" },
];
export const isXeroTab = (v: unknown): v is XeroTab => XERO_TABS.some((t) => t.key === v);

/** How the sections ask the page to show a narrowed invoice list. */
export interface Drill { filter?: InvoiceFilter; search?: string; customer?: string | null }
export type OpenInvoices = (d: Drill) => void;

export const CARD = "rounded-lg border border-border bg-card";
export const EMPTY = "rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground";
export const H2 = "font-display text-lg font-bold text-foreground";
export const PAGE = 100;

export function TabLink({ tenantId, tab, current, children }: { tenantId: string; tab: XeroTab; current: XeroTab; children: ReactNode }) {
  const on = tab === current;
  return (
    <Link to="/t/$tenantId/finance" params={{ tenantId }} search={tab === "summary" ? { view: "xero" } : { view: "xero", tab }} resetScroll={false} role="tab" aria-selected={on}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold outline-hidden focus-visible:ring-3 focus-visible:ring-ring ${on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
      {children}
    </Link>
  );
}

/** A proportion drawn as a bar. Decorative: the figure beside it is the information. */
export function Bar({ share, tone = "primary" }: { share: number | null; tone?: "primary" | "warning" }) {
  const width = share === null ? 0 : Math.max(share > 0 ? 2 : 0, Math.min(100, Math.round(share * 100)));
  return <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${tone === "warning" ? "bg-warning-foreground" : "bg-primary"}`} style={{ width: `${width}%` }} /></div>;
}

export const customerName = (name: string) => name || "No Contact Name In Xero";
export const daysLate = (due: DateOnly, today: DateOnly) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null;
  return <div className="border-t border-border p-3 text-center"><button type="button" onClick={onMore} className="text-sm font-semibold text-primary underline underline-offset-2">Show {Math.min(PAGE, total - shown)} More ({shown} Of {total} Shown)</button></div>;
}
