import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { bookingClashesQuery, calendarSettingsQuery, closuresQuery, leaveConflictsQuery } from "@/lib/calendar-data";
import { confirmBankHolidays, previewBankHolidays, type HolidayCheck } from "@/lib/calendar.functions";
import { friendlyError } from "@/lib/db-errors";
import { HOLIDAY_REGIONS, regionLabel, shutdownProblem, type HolidayEvent, type HolidayRegion } from "@/lib/domain/calendar";
import { addDays, formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { dayLabelGB } from "@/lib/domain/home";
import { can } from "@/lib/domain/permissions";
import { useTenant } from "@/lib/use-tenant";
import { LeavePolicyCard } from "@/components/people/leave-policy";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/calendar")({
  head: () => ({
    meta: [
      { title: "Working calendar — Emerald Rock OS" },
      { name: "description", content: "Bank holidays and company shutdowns for this business." },
      { property: "og:title", content: "Working calendar — Emerald Rock OS" },
      { property: "og:description", content: "Bank holidays and company shutdowns for this business." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalendarGate,
});

function CalendarGate() {
  const { ctx } = useTenant();
  if (!ctx.access || !can(ctx.access, "tenant.settings.manage")) {
    return <NotPermitted title="The Working Calendar Is For Owner/Admins">Only an Owner/Admin can set bank holidays and company shutdowns. Closure days still show in your own plan and leave.</NotPermitted>;
  }
  return <CalendarPage />;
}

const CARD = "rounded-lg border border-border bg-card p-5 shadow-card";
const H2 = "text-sm font-semibold text-foreground";
const SELECT = "h-9 rounded-md border bg-background px-2 text-sm";

function Failed({ what, retry }: { what: string; retry: () => void }) {
  return (
    <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
      <span>{what} didn't load. Nothing has been changed.</span>
      <Button type="button" variant="outline" size="sm" onClick={retry}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
    </div>
  );
}

const DayList = ({ items }: { items: HolidayEvent[] }) => (
  <ul className="mt-1 grid gap-x-6 text-sm sm:grid-cols-2">
    {items.map((e) => <li key={e.date} className="flex gap-2 py-0.5"><span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">{dayLabelGB(e.date)}/{e.date.slice(0, 4)}</span><span className="min-w-0 text-foreground">{e.title}</span></li>)}
  </ul>
);

function CalendarPage() {
  const { ctx, tenantId } = useTenant();
  const qc = useQueryClient();
  const tz = ctx.tenant?.timezone ?? "Europe/London";
  const today = todayIn(tz);
  const planOn = ctx.enabledModules.includes("resource_planning");
  const settings = useQuery(calendarSettingsQuery(tenantId));
  const closures = useQuery(closuresQuery(tenantId));
  const conflicts = useQuery(leaveConflictsQuery(tenantId));
  const clashes = useQuery({ ...bookingClashesQuery(tenantId), enabled: planOn });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "calendar"] });
    void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "space"] });
  };

  // ---- Bank holidays: check, preview, confirm ----
  const [region, setRegion] = useState<HolidayRegion | "">("");
  const chosen: HolidayRegion | "" = region || ((settings.data?.holiday_region ?? "") as HolidayRegion | "");
  const [check, setCheck] = useState<(HolidayCheck & { region: HolidayRegion }) | null>(null);
  const previewFn = useServerFn(previewBankHolidays);
  const confirmFn = useServerFn(confirmBankHolidays);
  const preview = useMutation({
    mutationFn: async (r: HolidayRegion) => ({ ...(await previewFn({ data: { tenantId, region: r } })), region: r }),
    onSuccess: setCheck,
    onError: (e) => { setCheck(null); toast.error(friendlyError(e)); },
  });
  const confirm = useMutation({
    mutationFn: async (c: { region: HolidayRegion; digest: string }) => confirmFn({ data: { tenantId, region: c.region, digest: c.digest } }),
    onSuccess: (r) => {
      if (!r.ok) { setCheck((c) => (c ? { ok: false, problem: r.problem, region: c.region } : c)); return; }
      toast.success(`Bank holidays saved: ${r.added} added, ${r.removed} removed, ${r.renamed} renamed.`);
      setCheck(null); setRegion("");
    },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });

  // ---- Company shutdowns ----
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc("add_shutdown", { _tenant: tenantId, _name: name.trim(), _from: from, _to: to }); if (error) throw error; },
    onSuccess: () => { toast.success("Shutdown added."); setName(""); setFrom(""); setTo(""); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.rpc("remove_shutdown", { _tenant: tenantId, _closure: id }); if (error) throw error; },
    onSuccess: () => toast.success("Shutdown removed. Those days are working days again."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });
  const reconcile = useMutation({
    mutationFn: async (r: { id: string; version: number }) => { const { error } = await supabase.rpc("reconcile_leave_closures", { _tenant: tenantId, _request: r.id, _version: r.version }); if (error) throw error; },
    onSuccess: () => toast.success("Closure days taken out of that leave request."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });

  const all = closures.data ?? [];
  const holidays = all.filter((c) => c.kind === "bank_holiday" && c.starts_on >= today).slice(0, 12);
  const shutdowns = all.filter((c) => c.kind === "shutdown" && c.ends_on >= addDays(today, -365));
  const s = settings.data;
  const coverageLow = !!s?.holidays_to && s.holidays_to < addDays(today, 120);
  const byRequest = new Map<string, NonNullable<typeof conflicts.data>>();
  for (const c of conflicts.data ?? []) byRequest.set(c.request_id, [...(byRequest.get(c.request_id) ?? []), c]);

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Working Calendar" description="Days the business is closed. Closure days are non-working for everyone: they take nothing from leave, can't be given new work and are left out of draft timesheets." />

      <section className={CARD} aria-labelledby="bh-h">
        <h2 id="bh-h" className={H2}>Bank Holidays</h2>
        {settings.error ? <Failed what="The bank holiday settings" retry={() => void settings.refetch()} /> : settings.isPending ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p> : (
          <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Region</dt><dd className="text-foreground">{regionLabel(s?.holiday_region)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Last Refreshed</dt><dd className="text-foreground">{s?.holidays_refreshed_at ? formatTimestamp(s.holidays_refreshed_at, tz) : "Never"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Covers</dt><dd className="font-mono text-foreground">{s?.holidays_from && s.holidays_to ? `${formatDateGB(s.holidays_from)} – ${formatDateGB(s.holidays_to)}` : "Nothing yet"}</dd></div>
          </dl>
        )}
        {!settings.isPending && !settings.error && !s?.holiday_region ? <p className="mt-2 text-sm text-muted-foreground">No bank holidays are held yet, so none are treated as closure days. Choose a region and check the official list.</p> : null}
        {coverageLow ? <p className="mt-2 flex items-center gap-1.5 text-sm text-warning-foreground"><AlertTriangle className="size-4 shrink-0" aria-hidden /> The saved list ends on {formatDateGB(s!.holidays_to!)}. Refresh it to cover later dates.</p> : null}

        <form className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4" aria-label="Check bank holidays" onSubmit={(e) => { e.preventDefault(); if (chosen) preview.mutate(chosen); }}>
          <div className="grid gap-1.5">
            <Label htmlFor="bh-region">UK Region</Label>
            <select id="bh-region" className={SELECT} value={chosen} onChange={(e) => { setRegion(e.target.value as HolidayRegion | ""); setCheck(null); }} required>
              <option value="">Choose a region</option>
              {HOLIDAY_REGIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <Button type="submit" variant="outline" disabled={!chosen || preview.isPending || confirm.isPending}>{preview.isPending ? "Checking GOV.UK…" : "Check GOV.UK For Bank Holidays"}</Button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">The list comes from the official GOV.UK bank holidays feed. Nothing is saved until you confirm.</p>

        {check && !check.ok ? <p role="alert" className="mt-3 text-sm text-destructive">{check.problem}</p> : null}
        {check?.ok ? (
          <div className="mt-3 rounded-md border border-border bg-muted/40 p-4" role="region" aria-label="Bank holiday preview">
            <p className="text-sm font-medium text-foreground">{regionLabel(check.region)}: official list to <span className="font-mono">{formatDateGB(check.preview.coveredTo)}</span></p>
            <p className="mt-1 text-sm text-muted-foreground">{check.preview.add.length} to add · {check.preview.rename.length} to rename · {check.preview.remove.length} to remove · {check.preview.unchanged} already held</p>
            {check.preview.add.length ? <><h3 className="mt-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">To Add</h3><DayList items={check.preview.add} /></> : null}
            {check.preview.rename.length ? <><h3 className="mt-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">To Rename</h3><DayList items={check.preview.rename} /></> : null}
            {check.preview.remove.length ? <><h3 className="mt-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">To remove (no longer bank holidays for this region)</h3><DayList items={check.preview.remove} /></> : null}
            <p className="mt-3 text-xs text-muted-foreground">Dates before 1 January this year aren't added, and past closure days are never removed. Leave already requested and work already booked aren't changed; anything affected is listed below for you to deal with.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" disabled={confirm.isPending} onClick={() => confirm.mutate({ region: check.region, digest: check.digest })}>{confirm.isPending ? "Saving…" : check.preview.add.length + check.preview.rename.length + check.preview.remove.length === 0 ? "Confirm (no changes, record the refresh)" : "Confirm And Save"}</Button>
              <Button type="button" variant="ghost" disabled={confirm.isPending} onClick={() => setCheck(null)}>Discard</Button>
            </div>
          </div>
        ) : null}

        {closures.error ? <Failed what="The closure days" retry={() => void closures.refetch()} /> : holidays.length ? (
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Next Bank Holidays Held</h3>
            <DayList items={holidays.map((h) => ({ date: h.starts_on, title: h.name }))} />
          </div>
        ) : null}
      </section>

      <LeavePolicyCard tenantId={tenantId} />

      <section className={CARD} aria-labelledby="sd-h">
        <h2 id="sd-h" className={H2}>Company Shutdowns</h2>
        <p className="mt-1 text-xs text-muted-foreground">Days or ranges when the whole business is closed, such as a Christmas shutdown. Weekends and bank holidays inside a range aren't counted twice.</p>
        {closures.isPending ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p> : closures.error ? null : shutdowns.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No company shutdowns have been added.</p> : (
          <ul className="mt-3 divide-y divide-border">
            {shutdowns.map((c) => (
              <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
                <span className="min-w-0"><span className="block truncate font-medium text-foreground">{c.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{formatDateGB(c.starts_on)}{c.ends_on !== c.starts_on ? ` – ${formatDateGB(c.ends_on)}` : ""}</span></span>
                <Button type="button" variant="outline" size="sm" disabled={remove.isPending} aria-label={`Remove ${c.name}`}
                  onClick={() => window.confirm(`Remove "${c.name}"? Those days become working days again. Leave and bookings aren't changed.`) && remove.mutate(c.id)}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
        <form className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-[minmax(0,1fr)_10.5rem_10.5rem_auto] sm:items-end" aria-label="Add shutdown" onSubmit={(e) => {
          e.preventDefault(); const p = shutdownProblem(name, from, to); setProblem(p); if (!p) add.mutate();
        }}>
          <div className="grid gap-1.5"><Label htmlFor="sd-n">Name</Label><Input id="sd-n" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Christmas shutdown" required /></div>
          <div className="grid gap-1.5"><Label htmlFor="sd-f">First Day</Label><Input id="sd-f" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (!to) setTo(e.target.value); }} required /></div>
          <div className="grid gap-1.5"><Label htmlFor="sd-t">Last Day</Label><Input id="sd-t" type="date" value={to} onChange={(e) => setTo(e.target.value)} required /></div>
          <Button type="submit" disabled={add.isPending}>{add.isPending ? "Adding…" : "Add Shutdown"}</Button>
        </form>
        {problem ? <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p> : null}
      </section>

      <section className={CARD} aria-labelledby="rc-h">
        <h2 id="rc-h" className={H2}>Needs Reconciling</h2>
        <p className="mt-1 text-xs text-muted-foreground">Leave and planned work that were in place before a closure day was added. Nothing here is changed automatically.</p>

        <h3 className="mt-4 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Leave counting hours on a closure day</h3>
        {conflicts.error ? <Failed what="The leave check" retry={() => void conflicts.refetch()} /> : !conflicts.data ? <p className="mt-2 text-sm text-muted-foreground">Checking leave…</p>
          : byRequest.size === 0 ? <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> No pending or booked leave counts hours on a closure day.</p> : (
            <ul className="mt-1 divide-y divide-border">
              {[...byRequest.entries()].map(([id, rows]) => {
                const r = rows[0]!;
                const hours = Math.round(rows.reduce((n, x) => n + x.hours, 0) * 100) / 100;
                return (
                  <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="text-foreground"><Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: r.employee_id }} search={{ section: "leave" }} className="font-medium underline-offset-4 hover:underline">{r.employee_name}</Link> · <span className="font-mono">{formatDateGB(r.starts_on)} – {formatDateGB(r.ends_on)}</span> · {r.status === "approved" ? "Booked" : "Pending"}</p>
                      <p className="text-xs text-muted-foreground">Counts <span className="font-mono">{hours} h</span> on {rows.map((x) => `${dayLabelGB(x.day)} (${x.closure})`).join(", ")}</p>
                    </div>
                    <Button type="button" variant="outline" size="sm" disabled={reconcile.isPending}
                      onClick={() => window.confirm(`Take ${hours} h of closure days out of this leave request? The person's remaining leave goes up by ${hours} h.`) && reconcile.mutate({ id, version: r.version })}>Take Closure Days Out</Button>
                  </li>
                );
              })}
            </ul>
          )}

        <h3 className="mt-4 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">Work booked on a closure day, from today</h3>
        {!planOn ? <p className="mt-2 text-sm text-muted-foreground">Resource planning isn't switched on for this business, so there is no planned work to check.</p>
          : clashes.error ? <Failed what="The planned work check" retry={() => void clashes.refetch()} /> : !clashes.data ? <p className="mt-2 text-sm text-muted-foreground">Checking planned work…</p>
          : clashes.data.length === 0 ? <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0" aria-hidden /> No work is booked on a closure day.</p> : (
            <>
              <ul className="mt-1 divide-y divide-border text-sm">
                {clashes.data.map((c) => (
                  <li key={c.day} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2">
                    <span className="min-w-0"><span className="font-mono text-xs text-muted-foreground">{dayLabelGB(c.day)}/{c.day.slice(0, 4)}</span> <span className="text-foreground">{c.closure}</span></span>
                    <span className="shrink-0 font-mono text-foreground">{c.bookings} {c.bookings === 1 ? "booking" : "bookings"} · {c.hours} h</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm"><Link to="/t/$tenantId/planner" params={{ tenantId }} className="font-medium text-primary underline-offset-4 hover:underline">Open the planner to move or remove this work</Link></p>
            </>
          )}
      </section>
    </div>
  );
}
