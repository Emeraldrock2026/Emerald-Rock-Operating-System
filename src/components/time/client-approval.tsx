import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { gbp } from "@/components/finance/cash-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { candidatesQuery, clientKey, createClientReview, reviewsQuery, revokeClientReview, setClientApproval, type Review } from "@/lib/client-review-data";
import { friendlyError } from "@/lib/db-errors";
import { REVIEW_DAYS, REVIEW_STATUS_LABEL, reviewLink, reviewStatus, reviewTotals, selectable } from "@/lib/domain/client-review";
import { formatDateGB, formatTimestamp, isDateOnly, todayIn } from "@/lib/domain/dates";
import { categoryLabel } from "@/lib/domain/expenses";
import { lastMonthRange } from "@/lib/domain/invoicing";
import { projectsQuery } from "@/lib/projects-data";
import { useTenant } from "@/lib/use-tenant";
import { hrs } from "./sheet-view";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground";
const TONE = { open: "paused", approved: "ok", returned: "paused", revoked: "pending", expired: "pending" } as const;
const STATE = { free: "Not yet sent", in_review: "With the client", approved: "Approved by the client" } as const;

/** Per-project client approval: the rule, what can be sent, the one-time link, and every review with its outcome. */
export function ClientApproval() {
  const { ctx, tenantId } = useTenant();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const qc = useQueryClient();
  const projects = useQuery(projectsQuery(tenantId));
  const range = lastMonthRange(todayIn(tz));
  const [project, setProject] = useState("");
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [days, setDays] = useState(String(REVIEW_DAYS));
  const [note, setNote] = useState("");
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const ready = !!project && isDateOnly(from) && isDateOnly(to) && from <= to;
  const cand = useQuery({ ...candidatesQuery(tenantId, project, from, to), enabled: ready });
  const reviews = useQuery({ ...reviewsQuery(tenantId, project), enabled: !!project });
  const refresh = () => qc.invalidateQueries({ queryKey: clientKey(tenantId) });
  const rule = useMutation({
    mutationFn: (v: { time: boolean; expenses: boolean }) => setClientApproval(tenantId, project, v.time, v.expenses),
    onSuccess: () => toast.success("Client approval rule saved."), onError: (e) => toast.error(friendlyError(e)), onSettled: refresh,
  });
  const time = selectable(cand.data?.time ?? []);
  const expenses = selectable(cand.data?.expenses ?? []);
  const chosenTime = time.filter((t) => picked.has(t.id));
  const chosenExp = expenses.filter((e) => picked.has(e.id));
  const totals = reviewTotals(chosenTime, chosenExp);
  const create = useMutation({
    mutationFn: async () => {
      const d = Number(days);
      if (!Number.isInteger(d) || d < 1 || d > 30) throw new Error("A link lasts between 1 and 30 days.");
      if (!chosenTime.length && !chosenExp.length) throw new Error("Tick the time or expenses to send.");
      return createClientReview(tenantId, project, from, to, chosenTime.map((t) => t.id), chosenExp.map((e) => e.id), d, note.trim());
    },
    onSuccess: (r) => { setLink({ url: reviewLink(window.location.origin, r.token), expiresAt: r.expiresAt }); setPicked(new Set()); setNote(""); toast.success("Review link created. Copy it now: it can't be shown again."); },
    onError: (e) => toast.error(friendlyError(e)), onSettled: refresh,
  });
  const toggle = (id: string) => setPicked((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = [...time.map((t) => t.id), ...expenses.map((e) => e.id)];
  const open = (projects.data ?? []).filter((p) => p.status !== "draft" && p.status !== "archived");

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-lg border bg-card p-4 sm:p-5" aria-label="Project and period">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem]">
          <div className="grid gap-1">
            <Label htmlFor="ca-project">Project</Label>
            <select id="ca-project" className={SELECT} value={project} onChange={(e) => { setProject(e.target.value); setPicked(new Set()); setLink(null); }}>
              <option value="">Choose a project…</option>
              {open.map((p) => <option key={p.id} value={p.id}>{p.reference} {p.name}</option>)}
            </select>
          </div>
          <div className="grid gap-1"><Label htmlFor="ca-from">From</Label><Input id="ca-from" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPicked(new Set()); }} /></div>
          <div className="grid gap-1"><Label htmlFor="ca-to">To</Label><Input id="ca-to" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPicked(new Set()); }} /></div>
        </div>
        {cand.data ? (
          <fieldset disabled={rule.isPending} className="space-y-2 border-t pt-3">
            <legend className="sr-only">Client Approval Rule</legend>
            <p className="text-sm text-muted-foreground">By default, approval inside the business is enough. Switch these on only if this client must also approve before invoicing. While on, items the client hasn't approved are held back from invoice drafts.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={cand.data.timeRequired} onChange={(e) => rule.mutate({ time: e.target.checked, expenses: cand.data.expensesRequired })} />The client must approve time on this project</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={cand.data.expensesRequired} onChange={(e) => rule.mutate({ time: cand.data.timeRequired, expenses: e.target.checked })} />The client must approve recharged expenses on this project</label>
          </fieldset>
        ) : null}
      </section>
      {!project ? <p className="text-sm text-muted-foreground">Choose a project to see what can be sent to its client.</p>
        : cand.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : cand.error ? <p role="alert" className="text-sm text-destructive">{friendlyError(cand.error)}</p>
        : cand.data ? (
          <section className="space-y-3" aria-labelledby="ca-items">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="ca-items" className="text-sm font-semibold text-foreground">Approved time and recharged expenses in this period</h2>
              {all.length ? <Button variant="outline" size="sm" onClick={() => setPicked(picked.size === all.length ? new Set() : new Set(all))}>{picked.size === all.length ? "Untick All" : "Tick All Not Yet Sent"}</Button> : null}
            </div>
            {!cand.data.time.length && !cand.data.expenses.length ? <p className="rounded-lg border border-dashed bg-card p-5 text-sm text-muted-foreground">Nothing approved inside the business for this project in these dates.</p> : (
              <ul className="divide-y rounded-lg border bg-card">
                {cand.data.time.map((t) => (
                  <li key={t.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-3 text-sm">
                    <input type="checkbox" className="mt-1 size-4" aria-label={`Send ${formatDateGB(t.date)} ${t.person}`} disabled={(t.state ?? "free") !== "free"} checked={picked.has(t.id)} onChange={() => toggle(t.id)} />
                    <div className="min-w-0"><p className="font-medium text-foreground">{formatDateGB(t.date)} · {t.person}{t.activity ? ` · ${t.activity}` : ""}</p><p className="break-words text-muted-foreground">{t.narrative || "No client note"}</p><p className="text-xs text-muted-foreground">{STATE[t.state ?? "free"]}</p></div>
                    <span className="tabular-nums">{hrs(t.hours)}</span>
                  </li>
                ))}
                {cand.data.expenses.map((e) => (
                  <li key={e.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 p-3 text-sm">
                    <input type="checkbox" className="mt-1 size-4" aria-label={`Send expense ${formatDateGB(e.date)}`} disabled={(e.state ?? "free") !== "free"} checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                    <div className="min-w-0"><p className="font-medium text-foreground">{formatDateGB(e.date)} · {categoryLabel(e.category)} expense · {e.person}</p><p className="break-words text-muted-foreground">{e.details}</p><p className="text-xs text-muted-foreground">{STATE[e.state ?? "free"]}</p></div>
                    <span className="tabular-nums">{gbp(e.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="space-y-3 rounded-lg border bg-card p-4">
              <p className="text-sm text-foreground">Selected: {hrs(totals.hours)} and {gbp(totals.expenses)} of expenses (excl. VAT). The client sees dates, names, hours, activities, client notes and recharge amounts only: never rates, costs or private notes.</p>
              <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <div className="grid gap-1"><Label htmlFor="ca-days">Link Lasts (Days)</Label><Input id="ca-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></div>
                <div className="grid gap-1"><Label htmlFor="ca-note">Note To The Client (Optional)</Label><Textarea id="ca-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
              </div>
              <Button disabled={create.isPending || (!chosenTime.length && !chosenExp.length)} onClick={() => create.mutate()}>Create Review Link</Button>
              <p className="text-xs text-muted-foreground">Nothing is emailed. You share the link yourself. It works once, and anyone holding it can answer, so send it only to the client.</p>
            </div>
            {link ? (
              <div role="status" className="space-y-2 rounded-lg border border-primary bg-card p-4 text-sm">
                <p className="font-medium text-foreground">Copy this link now. It can't be shown again.</p>
                <p className="break-all rounded-md bg-muted p-2 font-mono text-xs">{link.url}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => void navigator.clipboard.writeText(link.url).then(() => toast.success("Link copied."), () => toast.error("Couldn't copy. Select the link and copy it by hand."))}><Copy className="size-4" aria-hidden />Copy Link</Button>
                  <span className="text-xs text-muted-foreground">Expires {formatTimestamp(link.expiresAt, tz)}</span>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
      {project && reviews.data?.length ? (
        <section className="space-y-3" aria-labelledby="ca-reviews">
          <h2 id="ca-reviews" className="text-sm font-semibold text-foreground">Reviews For This Project</h2>
          <ul className="space-y-3">{reviews.data.map((r) => <ReviewRow key={r.id} r={r} tz={tz} onChanged={refresh} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}

function ReviewRow({ r, tz, onChanged }: { r: Review; tz: string; onChanged: () => void }) {
  const { tenantId } = useTenant();
  const status = reviewStatus(r.status, r.expires_at);
  const [reason, setReason] = useState("");
  const revoke = useMutation({
    mutationFn: () => revokeClientReview(tenantId, r.id, reason.trim()),
    onSuccess: () => toast.success("Review withdrawn. The link no longer works."), onError: (e) => toast.error(friendlyError(e)), onSettled: onChanged,
  });
  return (
    <li className="space-y-2 rounded-lg border bg-card p-4 text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <p className="font-medium text-foreground">{formatDateGB(r.period_from)} to {formatDateGB(r.period_to)} · {hrs(r.total_hours)}{r.expense_total ? ` · ${gbp(r.expense_total)} expenses` : ""}</p>
        <StatusBadge tone={TONE[status]}>{REVIEW_STATUS_LABEL[status]}</StatusBadge>
      </div>
      <p className="text-xs text-muted-foreground">Created {formatTimestamp(r.created_at, tz)} · {status === "open" ? `link expires ${formatTimestamp(r.expires_at, tz)}` : r.decided_at ? `answered ${formatTimestamp(r.decided_at, tz)} by ${r.decided_name ?? "the client"}` : r.revoke_reason ? `withdrawn: ${r.revoke_reason}` : "no answer was given"}</p>
      {r.decision_note ? <p className="rounded-md border border-warning bg-warning-surface p-3 text-warning-foreground">{status === "returned" ? "The client asked for a correction: " : "Client's note: "}{r.decision_note}</p> : null}
      {status === "returned" ? <p className="text-xs text-muted-foreground">These items are free again. Approved time can't be rewritten, so agree the correction with the client, then send a new review (leave out anything disputed and add a note). Until a review is approved, they stay held back from invoice drafts.</p> : null}
      {status === "open" ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="grid min-w-0 flex-1 gap-1"><Label htmlFor={`rv-${r.id}`}>Reason For Withdrawing (Optional)</Label><Input id={`rv-${r.id}`} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate()}>Withdraw Link</Button>
        </div>
      ) : null}
    </li>
  );
}
