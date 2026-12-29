import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { StatusBadge } from "@/components/app/status-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatGBP } from "@/lib/domain/commercial";
import { formatDateGB, formatTimestamp, todayIn } from "@/lib/domain/dates";
import { EMPTY_RATE_FORM, formFromRate, parseRateForm, previewDerived, rateSummary, type EmployeeRate, type RateForm } from "@/lib/domain/finance";
import { employeeRatesQuery, financeKey, rateHistoryQuery, removeRate, saveRate } from "@/lib/finance-data";
import { employeesQuery } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";

interface Person { id: string; full_name: string; job_title: string; active: boolean }
export interface Editing { person: Person; rate: EmployeeRate | null; form: RateForm }

const perHour = (n: number) => `${formatGBP(Math.round(n * 100) / 100)}/h`;
const hours = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })} h`;

const FIELDS: readonly { key: keyof RateForm; label: string; hint?: string }[] = [
  { key: "annual_salary", label: "Annual Salary (£)" },
  { key: "employer_ni", label: "Employer NI For The Year (£)", hint: "Your own figure. Nothing is calculated for you." },
  { key: "employer_pension", label: "Employer Pension For The Year (£)" },
  { key: "other_costs", label: "Benefits and other costs for the year (£)", hint: "Enter 0 if there are none." },
  { key: "annual_productive_hours", label: "Productive Hours In A Year", hint: "Hours you expect this person to work on jobs in a year." },
  { key: "charge_out_rate", label: "Charge-out rate per hour, excluding VAT (£)" },
];

/** Owner/Admin setup of dated cost and charge-out rates. The database refuses everyone else and keeps every change. */
export function Rates() {
  const { tenantId, ctx } = useTenant();
  const today = todayIn(ctx.tenant?.timezone ?? "Europe/London");
  const people = useQuery(employeesQuery(tenantId));
  const rates = useQuery(employeeRatesQuery(tenantId));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<{ person: Person; rate: EmployeeRate } | null>(null);
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (r: EmployeeRate) => removeRate(tenantId, r),
    onSuccess: () => { toast.success("Rate removed. It stays in the history."); setRemoving(null); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });

  if (people.isLoading || rates.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (people.error || rates.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(people.error ?? rates.error)}</p>;
  const all = rates.data ?? [];
  const list = (people.data ?? []).filter((p) => p.active || all.some((r) => r.employee_id === p.id));
  const without = list.filter((p) => p.active && !rateSummary(all.filter((r) => r.employee_id === p.id), today).current).length;

  return (
    <div className="space-y-5">
      <div className="max-w-3xl space-y-2 text-sm text-muted-foreground">
        <p>
          Set what each person costs the business and what their time is charged at. Each rate starts on a date and applies to work from that day until the next rate starts,
          so earlier work keeps the rate it was done at.
        </p>
        <p>Every figure is yours to enter. No tax, pension or working-hours figure is assumed or calculated for you. Only Owner/Admins can see this page.</p>
      </div>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">There are no people in this business yet. Add them in People first.</p> : null}
      {without > 0 ? (
        <p className="rounded-lg border border-warning/40 bg-warning-surface px-4 py-3 text-sm text-warning-foreground">
          {without === 1 ? "1 active person has" : `${without} active people have`} no rate for today. Their approved hours can't be valued or costed until one is set.
        </p>
      ) : null}
      <ul className="space-y-4" aria-label="People and their rates">
        {list.map((p) => (
          <PersonRates key={p.id} person={p} rates={all.filter((r) => r.employee_id === p.id)} today={today} tenantId={tenantId} timeZone={ctx.tenant?.timezone ?? "Europe/London"}
            onAdd={(seed) => setEditing({ person: p, rate: null, form: seed ? formFromRate(seed, false) : EMPTY_RATE_FORM })}
            onCorrect={(r) => setEditing({ person: p, rate: r, form: formFromRate(r, true) })}
            onRemove={(r) => setRemoving({ person: p, rate: r })} />
        ))}
      </ul>
      {editing ? <RateDialog key={`${editing.person.id}:${editing.rate?.id ?? "new"}`} editing={editing} tenantId={tenantId} onClose={() => setEditing(null)} /> : null}
      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this rate?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing ? `${removing.person.full_name}'s rate from ${formatDateGB(removing.rate.effective_from)} will stop applying. Work from that date falls back to the rate before it, or has no rate if there is none. The removal is kept in the history.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep It</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending} onClick={(e) => { e.preventDefault(); if (removing) remove.mutate(removing.rate); }}>Remove Rate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums text-foreground">{value}</dd></div>;
}

function PersonRates({ person, rates, today, tenantId, timeZone, onAdd, onCorrect, onRemove }: {
  person: Person; rates: EmployeeRate[]; today: string; tenantId: string; timeZone: string;
  onAdd: (seed: EmployeeRate | null) => void; onCorrect: (r: EmployeeRate) => void; onRemove: (r: EmployeeRate) => void;
}) {
  const s = rateSummary(rates, today);
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-bold text-foreground">{person.full_name}</h3>
          <p className="truncate text-sm text-muted-foreground">{person.job_title || "No job title"}{person.active ? "" : " · Inactive"}</p>
        </div>
        <Button type="button" size="sm" variant={s.current ? "outline" : "default"} onClick={() => onAdd(s.all[0] ?? null)} aria-label={`Add a rate for ${person.full_name}`}>
          <Plus className="size-4" aria-hidden /> {s.all.length ? "New Rate" : "Set Rate"}
        </Button>
      </div>
      <div className="mt-3">
        {s.current ? (
          <>
            <StatusBadge tone="ok">{`Rate from ${formatDateGB(s.current.effective_from)}`}</StatusBadge>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
              <Figure label="Charge-out, ex VAT" value={perHour(s.current.charge_out_rate)} />
              <Figure label="Loaded Labour Rate" value={perHour(s.current.loaded_hourly_rate)} />
              <Figure label="Annual Cost" value={formatGBP(s.current.annual_cost)} />
              <Figure label="Productive Hours A Year" value={hours(s.current.annual_productive_hours)} />
            </dl>
          </>
        ) : <StatusBadge tone="paused">{s.next ? `No rate until ${formatDateGB(s.next.effective_from)}` : "No rate set"}</StatusBadge>}
        {s.current && s.next ? <p className="mt-3 text-sm text-muted-foreground">A new rate starts on {formatDateGB(s.next.effective_from)}.</p> : null}
      </div>
      {s.all.length || open ? (
        <div className="mt-4 border-t border-border pt-3">
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="rounded text-sm font-medium text-primary underline underline-offset-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            {open ? "Hide Rates And History" : `All Rates And History (${s.all.length})`}
          </button>
          {open ? (
            <div className="mt-3 space-y-4">
              <ul className="space-y-3" aria-label={`Rates for ${person.full_name}`}>
                {s.all.map((r) => (
                  <li key={r.id} className="rounded-md border border-border p-3 text-sm">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <p className="font-medium text-foreground">From {formatDateGB(r.effective_from)}{r.id === s.current?.id ? " · in force today" : r.effective_from > today ? " · not started" : ""}</p>
                      <div className="flex shrink-0 gap-1">
                        <Button type="button" size="sm" variant="ghost" onClick={() => onCorrect(r)} aria-label={`Correct the rate from ${formatDateGB(r.effective_from)}`}><Pencil className="size-4" aria-hidden /> Correct</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => onRemove(r)} aria-label={`Remove the rate from ${formatDateGB(r.effective_from)}`}><Trash2 className="size-4" aria-hidden /> Remove</Button>
                      </div>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                      <Figure label="Salary" value={formatGBP(r.annual_salary)} />
                      <Figure label="Employer NI" value={formatGBP(r.employer_ni)} />
                      <Figure label="Employer Pension" value={formatGBP(r.employer_pension)} />
                      <Figure label="Benefits And Other" value={formatGBP(r.other_costs)} />
                      <Figure label="Annual Cost" value={formatGBP(r.annual_cost)} />
                      <Figure label="Productive Hours" value={hours(r.annual_productive_hours)} />
                      <Figure label="Loaded Labour Rate" value={perHour(r.loaded_hourly_rate)} />
                      <Figure label="Charge-out, ex VAT" value={perHour(r.charge_out_rate)} />
                    </dl>
                    {r.note ? <p className="mt-2 text-muted-foreground">Note: {r.note}</p> : null}
                  </li>
                ))}
              </ul>
              <History tenantId={tenantId} employeeId={person.id} timeZone={timeZone} />
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

const ACTION = { added: "Added", corrected: "Corrected", removed: "Removed" } as const;
const money = (v: unknown) => (v === null || v === undefined ? "" : formatGBP(Number(v)));

function History({ tenantId, employeeId, timeZone }: { tenantId: string; employeeId: string; timeZone: string }) {
  const q = useQuery(rateHistoryQuery(tenantId, employeeId));
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading history…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{friendlyError(q.error)}</p>;
  const rows = q.data ?? [];
  if (!rows.length) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-foreground">Change History</h4>
      <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
        {rows.map((c) => {
          const v = c.new_values ?? c.old_values ?? {};
          const start = typeof v["effective_from"] === "string" ? formatDateGB(v["effective_from"] as string) : "";
          const was = c.action === "corrected" && c.old_values ? ` (was ${money(c.old_values["annual_cost"])} a year, ${money(c.old_values["charge_out_rate"])}/h charge-out${c.old_values["effective_from"] !== v["effective_from"] && typeof c.old_values["effective_from"] === "string" ? `, from ${formatDateGB(c.old_values["effective_from"] as string)}` : ""})` : "";
          return <li key={c.id}>{formatTimestamp(c.changed_at, timeZone)}: {ACTION[c.action]} the rate from {start}: {money(v["annual_cost"])} a year, {money(v["charge_out_rate"])}/h charge-out{was}.</li>;
        })}
      </ul>
    </div>
  );
}

export function RateDialog({ editing, tenantId, onClose }: { editing: Editing; tenantId: string; onClose: () => void }) {
  const [form, setForm] = useState<RateForm>(editing.form);
  const [errors, setErrors] = useState<Partial<Record<keyof RateForm, string>>>({});
  const queryClient = useQueryClient();
  const derived = previewDerived(form);
  const save = useMutation({
    mutationFn: async () => {
      const parsed = parseRateForm(form);
      setErrors(parsed.errors);
      if (!parsed.value) throw new Error("CHECK_FORM");
      await saveRate(tenantId, editing.person.id, parsed.value, editing.rate);
    },
    onSuccess: () => { toast.success(editing.rate ? "Rate corrected." : "Rate saved."); onClose(); },
    onError: (e) => { if (!(e instanceof Error && e.message === "CHECK_FORM")) toast.error(friendlyError(e)); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: financeKey(tenantId) }),
  });
  const field = (key: keyof RateForm, label: string, hint?: string, type = "text") => (
    <div key={key} className="min-w-0">
      <Label htmlFor={`rate-${key}`}>{label}</Label>
      <Input id={`rate-${key}`} type={type} inputMode={type === "text" && key !== "note" ? "decimal" : undefined} value={form[key]} autoComplete="off"
        aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `rate-${key}-error` : hint ? `rate-${key}-hint` : undefined}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className="mt-1.5" />
      {errors[key] ? <p id={`rate-${key}-error`} role="alert" className="mt-1 text-sm text-destructive">{errors[key]}</p>
        : hint ? <p id={`rate-${key}-hint`} className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing.rate ? "Correct Rate" : "New Rate"} For {editing.person.full_name}</DialogTitle>
          <DialogDescription>
            {editing.rate ? "Correcting changes the figures used for all work from this rate's start date. The earlier figures are kept in the history."
              : "The rate applies to work from its start date until a later rate starts. Earlier work keeps its own rate."}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-4">
          {field("effective_from", "Starts on", undefined, "date")}
          <div className="grid gap-4 sm:grid-cols-2">{FIELDS.map((f) => field(f.key, f.label, f.hint))}</div>
          <dl className="grid grid-cols-2 gap-4 rounded-md border border-border bg-muted/40 p-3 text-sm" aria-live="polite">
            <Figure label="Annual Cost" value={derived ? formatGBP(derived.annualCost) : "Fill in the costs"} />
            <Figure label="Loaded Labour Rate" value={derived ? perHour(derived.loadedHourly) : "Fill in costs and hours"} />
            <p className="col-span-2 text-xs text-muted-foreground">Annual cost = salary + employer NI + employer pension + benefits and other. Loaded labour rate = annual cost ÷ productive hours.</p>
          </dl>
          {field("note", "Note (optional)")}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : editing.rate ? "Save Correction" : "Save Rate"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
