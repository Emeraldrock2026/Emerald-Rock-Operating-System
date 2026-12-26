import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Paperclip } from "lucide-react";
import { gbp } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { formatDateGB } from "@/lib/domain/dates";
import { categoryLabel, parseMoney } from "@/lib/domain/expenses";
import { decideExpense, expenseInboxQuery, type InboxExpense } from "@/lib/expenses-data";
import { openReceipt } from "./expenses";

/** Expenses awaiting the signed-in person's decision: an Owner/Admin sees all, a line manager only their direct reports'. */
export function ExpenseApprovals({ tenantId, admin }: { tenantId: string; admin: boolean }) {
  const inbox = useQuery(expenseInboxQuery(tenantId));
  const items = inbox.data ?? [];
  return (
    <section aria-labelledby="expenses-h" className="space-y-3">
      <h2 id="expenses-h" className="text-sm font-semibold text-foreground">Expenses To Decide ({items.length})</h2>
      {inbox.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(inbox.error)}</p>
        : items.length === 0 ? <p className="text-sm text-muted-foreground">No expenses are waiting.</p>
        : <ul className="space-y-3">{items.map((e) => <li key={`${e.id}:${e.version}`}><Item tenantId={tenantId} e={e} admin={admin} /></li>)}</ul>}
      <p className="text-xs text-muted-foreground">An approved expense can be reimbursed and, if marked for recharge, invoiced. A returned expense goes back to the person with your reason. Private notes are never shown here.</p>
    </section>
  );
}

function Item({ tenantId, e, admin }: { tenantId: string; e: InboxExpense; admin: boolean }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [recharge, setRecharge] = useState("");
  const [self, setSelf] = useState(false);
  const decide = useMutation({
    mutationFn: async (approve: boolean) => {
      if (!approve && !reason.trim()) throw new Error("Say what needs changing before returning it.");
      const r = approve && admin && e.rechargeable && recharge.trim() !== "" ? parseMoney(recharge) : null;
      if (approve && recharge.trim() !== "" && r === null) throw new Error("Enter the recharge in pounds and pence.");
      await decideExpense(tenantId, e, approve, reason.trim(), r, e.own && self);
      return approve;
    },
    onSuccess: (approve) => toast.success(approve ? "Expense approved." : "Expense returned."),
    onError: (err) => toast.error(friendlyError(err)),
    onSettled: () => Promise.all(["approvals", "time"].map((k) => qc.invalidateQueries({ queryKey: ["tenant", tenantId, k] }))),
  });
  return (
    <article className="rounded-lg border bg-card">
      <div className="space-y-2 px-4 py-3 text-sm">
        <p className="font-medium text-foreground">{e.person} · {categoryLabel(e.category)} · {formatDateGB(e.expense_date)}</p>
        <p className="break-words text-foreground">{e.details}</p>
        <p className="text-xs text-muted-foreground">{e.project ?? "Internal (no project)"}{e.miles !== null ? ` · ${e.from_place} to ${e.to_place}, ${e.miles} miles` : ""}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">{e.paid_by === "company" ? "Company Paid" : "Person Paid"}</dt><dd className="tabular-nums">{gbp(e.cost_amount)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">VAT In That</dt><dd className="tabular-nums">{e.vat_amount === null ? "Not stated" : gbp(e.vat_amount)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">To Reimburse</dt><dd className="tabular-nums">{e.paid_by === "company" ? "Nothing" : gbp(e.reimburse_amount)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Client Recharge</dt><dd className="tabular-nums">{!e.rechargeable ? "Not recharged" : e.recharge_amount === null ? "Amount not set" : gbp(e.recharge_amount)}</dd></div>
        </dl>
        {e.receipt_path ? <Button variant="outline" size="sm" onClick={() => void openReceipt(e.receipt_path!)}><Paperclip className="size-4" aria-hidden />Open Receipt</Button> : <p className="text-xs text-warning-foreground">No receipt attached.</p>}
      </div>
      <form className="space-y-2 border-t px-4 py-3" onSubmit={(ev) => ev.preventDefault()}>
        {admin && e.rechargeable ? (
          <div className="grid max-w-xs gap-1">
            <Label htmlFor={`rech-${e.id}`}>Recharge to the client (£, excl. VAT)</Label>
            <Input id={`rech-${e.id}`} inputMode="decimal" value={recharge} placeholder={e.recharge_amount === null ? "Not set" : e.recharge_amount.toFixed(2)} onChange={(ev) => setRecharge(ev.target.value)} />
          </div>
        ) : null}
        <div className="grid gap-1">
          <Label htmlFor={`exr-${e.id}`}>Reason (needed to return{e.own ? " Or To Approve Your Own" : ""}; optional otherwise)</Label>
          <Textarea id={`exr-${e.id}`} rows={2} maxLength={1000} value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </div>
        {e.own ? <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4" checked={self} onChange={(ev) => setSelf(ev.target.checked)} />This is my own expense. I am approving it myself because there is no other Owner/Admin.</label> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={decide.isPending} onClick={() => decide.mutate(true)}>Approve</Button>
          <Button type="button" size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate(false)}>Return</Button>
        </div>
      </form>
    </article>
  );
}
