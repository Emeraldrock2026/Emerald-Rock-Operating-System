import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { gbp } from "@/lib/domain/invoice-money";
import { BURN_LABEL, checkLevels, commissionControl, worstFlag, type BurnLevel, type ControlFlag, type LevelsForm, type WarningLevels } from "@/lib/domain/labour-control";
import { percent, type ProjectFacts, type ProjectFinancials as Fin } from "@/lib/domain/project-financials";
import { financeKey } from "@/lib/finance-data";
import { labourSignalsQuery, saveWarningLevels } from "@/lib/labour-data";
import { HEAD } from "./cash-parts";

const money = (n: number | null, missing = "Withheld") => (n === null ? missing : gbp(n));
const hrs = (n: number | null, missing = "Not set") => (n === null ? missing : `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`);
const pc = (n: number | null, missing = "Not available") => (n === null ? missing : `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%`);
const TONE: Record<BurnLevel, "ok" | "pending" | "paused" | "off"> = { none: "ok", watch: "pending", warn: "paused", limit: "off", over: "off" };
const LINK = "font-medium text-primary underline-offset-2 hover:underline";

function Fig({ label, value, note, tone }: { label: string; value: string; note?: string | undefined; tone?: "bad" | undefined }) {
  return <div className="min-w-0"><dt className={HEAD}>{label}</dt><dd className={`mt-1 text-sm font-medium tabular-nums ${tone === "bad" ? "text-destructive" : "text-foreground"}`}>{value}</dd>{note ? <dd className="mt-0.5 text-xs text-muted-foreground">{note}</dd> : null}</div>;
}
/** Each flag opens the place it is dealt with. */
function Go({ tenantId, projectId, flag }: { tenantId: string; projectId: string; flag: ControlFlag }): ReactNode {
  if (flag.go === "rates") return <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className={LINK}>Set Rates</Link>;
  if (flag.go === "planner") return <Link to="/t/$tenantId/planner" params={{ tenantId }} className={LINK}>Open Planner</Link>;
  if (flag.go === "approvals") return <Link to="/t/$tenantId/approvals" params={{ tenantId }} className={LINK}>Open Approvals</Link>;
  if (flag.go === "fees") return <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId }} className={LINK}>Open Project Fees</Link>;
  if (flag.go === "estimate") return <span className="text-muted-foreground">Use Update Estimate below</span>;
  return null;
}

/** One commission: fee and hours against approved burn, stated progress, cost to finish, what is waiting, and what to do next. */
export function CommissionControlBlock({ tenantId, p, f }: { tenantId: string; p: ProjectFacts; f: Fin }) {
  const q = useQuery(labourSignalsQuery(tenantId));
  if (q.error) return <p role="alert" className="rounded-lg border bg-card p-4 text-sm text-destructive">Commission control didn't load, so no figure is shown. {friendlyError(q.error)}</p>;
  if (!q.data) return <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Loading commission control…</p>;
  const c = commissionControl(p, f, q.data.projects.find((x) => x.project_id === p.project_id), q.data.levels), l = q.data.levels;
  return (
    <section aria-label="Commission control" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-sm font-semibold text-foreground">Commission Control</h3>
          <p className="mt-1 text-xs text-muted-foreground">Burn is approved project time only, chargeable or not. Time waiting for approval, drafts, bookings from today and pending requests are shown apart and never added to it. Warning levels: {pc(l.watch)}, {pc(l.warn)}, {pc(l.limit)} and over.</p></div>
        <StatusBadge tone={TONE[c.burn.level]}>{c.burn.percent === null ? "Burn not measurable" : `${BURN_LABEL[c.burn.level]} · ${pc(c.burn.percent)}`}</StatusBadge>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
        <Fig label="Agreed / Revised Fee" value={`${money(f.fee.original, "Not set")} / ${money(f.fee.revised, "Not set")}`} />
        <Fig label="Original / Revised Hours" value={`${hrs(f.hours.original)} / ${hrs(f.hours.revised)}`} />
        <Fig label="Approved Burn" value={hrs(c.burn.used, "Timesheets off")} note={c.burn.percent === null ? undefined : `${pc(c.burn.percent)} of revised hours`} tone={c.burn.level === "over" ? "bad" : undefined} />
        <Fig label="Physical Progress" value={pc(c.progress, "Not stated")} note={c.ahead === null ? "Stated on the estimate" : c.ahead > 0 ? `Burn is ${pc(c.ahead).replace("%", "")} points ahead` : `Burn is ${pc(-c.ahead).replace("%", "")} points behind`} tone={c.ahead !== null && c.ahead >= 10 ? "bad" : undefined} />
        <Fig label="Remaining Hours" value={hrs(c.hours.left, "Not known")} note={c.hours.unallocated === null ? undefined : `${hrs(c.hours.usableBooked)} booked and usable · ${hrs(c.hours.unallocated)} not yet booked`} tone={c.hours.left !== null && c.hours.left < 0 ? "bad" : undefined} />
        <Fig label="Waiting For Approval" value={hrs(c.hours.pending)} note={`${c.cost.pending === null ? "Cost withheld" : `${gbp(c.cost.pending)} at cost`} · ${hrs(c.hours.draft)} on drafts`} />
        <Fig label="Cost To Date" value={money(c.cost.toDate)} note="Approved time and expenses" />
        <Fig label="Estimate To Finish" value={money(c.cost.toComplete)} note={c.cost.source === "estimate" ? (c.etc === "stale" ? "Your estimate; out of date" : "Your estimate") : c.cost.source === "bookings" ? "From bookings; no estimate recorded" : "Not estimated"} tone={c.etc === "stale" ? "bad" : undefined} />
        <Fig label="Forecast Cost" value={money(c.cost.final)} />
        <Fig label="Forecast Profit / Margin" value={`${money(f.forecast.profit)} / ${percent(f.forecast.margin)}`} tone={f.forecast.profit !== null && f.forecast.profit < 0 ? "bad" : undefined} />
        <Fig label="Work In Progress" value={money(f.wip)} note="Earned, not yet invoiced" />
        <Fig label="Value Of Bookings From Today" value={c.valueMode === "blocked" ? "None" : money(c.bookedValue)} note={c.valueMode === "blocked" ? "This fee does not rise with hours" : c.valueMode === "employee" ? "At each person's charge-out rate" : "At the agreed rate"} />
        <Fig label="Submitted Changes" value={f.fee.pendingCount ? `${f.fee.pendingCount} not approved` : "None"} note={f.fee.pendingCount ? `${f.fee.pending === null ? "Not all priced" : gbp(f.fee.pending)} · ${hrs(f.hours.pending)}; not in the fee or hours` : undefined} />
        <Fig label="Non-chargeable Project Time" value={hrs(c.hours.unrecovered)} note="Approved; in burn and cost, earns nothing" />
      </dl>
      {c.flags.length ? (
        <ul aria-label="Commission actions" className="space-y-2">
          {c.flags.map((x) => (
            <li key={x.code} className={`rounded-md border px-3 py-2 text-sm ${x.level === "high" ? "border-destructive/40 bg-destructive/10 text-foreground" : x.level === "watch" ? "border-warning/40 bg-warning-surface text-warning-foreground" : "border-border bg-muted/40 text-foreground"}`}>
              <span className="font-semibold">{x.level === "high" ? "Act: " : x.level === "watch" ? "Watch: " : "Note: "}</span>{x.text} <Go tenantId={tenantId} projectId={p.project_id} flag={x} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">Nothing is flagged for this commission.</p>}
    </section>
  );
}

/** The portfolio view: who has no rate, every live commission's burn against its budget, and the warning levels. */
export function CommissionControlOverview({ tenantId, rows }: { tenantId: string; rows: readonly { facts: ProjectFacts; fin: Fin }[] }) {
  const q = useQuery(labourSignalsQuery(tenantId));
  if (q.error) return <p role="alert" className="rounded-lg border bg-card p-4 text-sm text-destructive">Commission control didn't load, so no figure is shown. {friendlyError(q.error)}</p>;
  if (!q.data) return null;
  const by = new Map(q.data.projects.map((x) => [x.project_id, x]));
  const live = rows.filter((r) => ["draft", "active", "on_hold"].includes(r.facts.status)).map((r) => ({ ...r, c: commissionControl(r.facts, r.fin, by.get(r.facts.project_id), q.data.levels) }));
  const flagged = live.filter((r) => r.c.flags.some((x) => x.level !== "info"));
  return (
    <section aria-label="Commission control" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
      <div><h2 className="text-sm font-semibold text-foreground">Commission Control</h2>
        <p className="mt-1 text-xs text-muted-foreground">Approved burn against revised hours on live projects. {flagged.length ? `${flagged.length} of ${live.length} need a look.` : live.length ? "Nothing is flagged." : "There are no live projects with figures yet."}</p></div>
      {q.data.people_without_rate > 0 ? (
        <p role="status" className="rounded-md border border-warning/40 bg-warning-surface px-3 py-2 text-sm text-warning-foreground">
          {q.data.people_without_rate === 1 ? "1 active person has" : `${q.data.people_without_rate} active people have`} no rate for today, so their bookings and time can't be costed. <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "rates" }} className={LINK}>Set Rates</Link>
        </p>
      ) : null}
      {flagged.length ? (
        <ul className="divide-y divide-border">
          {flagged.map((r) => { const top = worstFlag(r.c); return (
            <li key={r.facts.project_id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "dashboard", project: r.facts.project_id }} className={`${LINK} block truncate`}>{r.facts.reference} {r.facts.name}</Link>
                <p className="text-xs text-muted-foreground">{top?.text}{r.c.flags.length > 1 ? ` (+${r.c.flags.length - 1} more)` : ""}</p>
              </div>
              <StatusBadge tone={TONE[r.c.burn.level]}>{r.c.burn.percent === null ? "No budget" : pc(r.c.burn.percent)}</StatusBadge>
            </li>); })}
        </ul>
      ) : null}
      <WarningLevelsForm key={q.data.levels.version} tenantId={tenantId} levels={q.data.levels} />
    </section>
  );
}

function WarningLevelsForm({ tenantId, levels }: { tenantId: string; levels: WarningLevels }) {
  const [form, setForm] = useState<LevelsForm>({ watch: String(levels.watch), warn: String(levels.warn), limit: String(levels.limit) });
  const [errors, setErrors] = useState<Partial<Record<keyof LevelsForm, string>>>({});
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async () => { const r = checkLevels(form); setErrors(r.errors); if (!r.data) throw new Error("CHECK_FORM"); await saveWarningLevels(tenantId, r.data, levels.version); },
    onSuccess: () => toast.success("Warning levels saved."),
    onError: (e) => { if (!(e instanceof Error && e.message === "CHECK_FORM")) toast.error(friendlyError(e)); },
    onSettled: () => qc.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });
  const field = (k: keyof LevelsForm, label: string) => (
    <div className="min-w-0"><Label htmlFor={`wl-${k}`}>{label}</Label>
      <Input id={`wl-${k}`} inputMode="decimal" className="mt-1 w-24" value={form[k]} aria-invalid={errors[k] ? true : undefined} onChange={(e) => setForm((v) => ({ ...v, [k]: e.target.value }))} />
      {errors[k] ? <p role="alert" className="mt-1 text-xs text-destructive">{errors[k]}</p> : null}</div>
  );
  return (
    <details className="border-t pt-3 text-sm">
      <summary className="cursor-pointer font-medium text-foreground">Budget Warning Levels ({levels.watch}% / {levels.warn}% / {levels.limit}%{levels.version === 0 ? ", standard" : ""})</summary>
      <form noValidate className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {field("watch", "Watch At (%)")}{field("warn", "Warning At (%)")}{field("limit", "Budget Reached At (%)")}
        <Button type="submit" size="sm" variant="outline" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save Levels"}</Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Percent of revised hours used by approved time. Anything above the last level is over budget. They change what is flagged, never what is recorded.</p>
    </details>
  );
}
