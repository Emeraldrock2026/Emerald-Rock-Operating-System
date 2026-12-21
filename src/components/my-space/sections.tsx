import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Award, GraduationCap, Plus, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatDateGB, isDateOnly } from "@/lib/domain/dates";
import { quarterOf, reviewRights } from "@/lib/domain/my-space";
import { can } from "@/lib/domain/permissions";
import { checkInsQuery, diaryQuery, privateProfileQuery, reviewsQuery, trainingQuery } from "@/lib/my-space-data";
import { useTenant } from "@/lib/use-tenant";
import { DiaryWeek } from "@/components/diary/diary-week";
import { FlagPanel } from "@/components/diary/flags";
import { CARD, checked, dateOrNull, Empty, Field, H3, HINT, Load, sent, text, useSpaceWrite, type Viewer } from "./shared";

// ============ 1. My diary ============
type Draft = { id?: string; version?: number; entry_date: string; title: string; body: string };

export function DiarySection({ v }: { v: Viewer }) {
  const { ctx } = useTenant();
  const q = useQuery(diaryQuery(v.tenantId, v.employee.id));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [flagDay, setFlagDay] = useState<string | null>(null);
  const save = useSpaceWrite(v, async (d: Draft) => {
    const row = { entry_date: d.entry_date, title: d.title.trim(), body: d.body.trim() };
    if (d.id) checked(await supabase.from("diary_entries").update(row).eq("id", d.id).eq("version", d.version!).select("id"));
    else sent(await supabase.from("diary_entries").insert({ ...row, tenant_id: v.tenantId, employee_id: v.employee.id }));
  }, "Diary entry saved.", () => setDraft(null));
  const remove = useSpaceWrite(v, async (id: string) => checked(await supabase.from("diary_entries").delete().eq("id", id).select("id")), "Diary entry removed.");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft && isDateOnly(draft.entry_date) && draft.body.trim()) save.mutate(draft);
  };
  const canPlan = ctx.access ? can(ctx.access, "allocations.view_own") : false;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Your week from the Planner, where you are working, and your private notes. Notes are private to you: nobody else, including Owner/Admins and your line manager, can read them.</p>
      {draft ? (
        <form onSubmit={submit} className={`${CARD} space-y-3`} aria-label={draft.id ? "Edit private note" : "New private note"}>
          <div className="grid gap-3 sm:grid-cols-[11rem_minmax(0,1fr)]">
            <Field id="d-date" label="Date"><Input id="d-date" type="date" required value={draft.entry_date} onChange={(e) => setDraft({ ...draft, entry_date: e.target.value })} /></Field>
            <Field id="d-title" label="Title (optional)"><Input id="d-title" maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          </div>
          <Field id="d-body" label="Entry"><Textarea id="d-body" required rows={5} maxLength={10000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save entry"}</Button>
            <Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : <Button type="button" className="h-11 px-5 text-[15px]" onClick={() => setDraft({ entry_date: v.today, title: "", body: "" })}><Plus aria-hidden /> New private note</Button>}

      <DiaryWeek tenantId={v.tenantId} employeeId={v.employee.id} today={v.today} can={{ plan: canPlan, projects: ctx.access ? can(ctx.access, "projects.view_allocated") : false }} notes={q.data ?? []}
        onNewNote={(d) => setDraft({ entry_date: d, title: "", body: "" })} onEditNote={(r) => setDraft({ id: r.id, version: r.version, entry_date: r.entry_date, title: r.title, body: r.body })} onFlag={setFlagDay} />

      <FlagPanel tenantId={v.tenantId} employeeId={v.employee.id} today={v.today} timezone={ctx.tenant?.timezone ?? "Europe/London"} ask={flagDay} onAsked={() => setFlagDay(null)} />

      <h3 className="pt-2 font-display text-lg font-bold text-foreground">Private notes</h3>
      <Load q={q} what="Your diary">{(rows) => rows.length === 0 ? <Empty>No diary entries yet.</Empty> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className={CARD}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-foreground"><span className="font-mono text-xs text-muted-foreground">{formatDateGB(r.entry_date)}</span>{r.title ? ` · ${r.title}` : ""}</p>
                <span className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDraft({ id: r.id, version: r.version, entry_date: r.entry_date, title: r.title, body: r.body })}>Edit</Button>
                  <Button type="button" variant="ghost" size="sm" disabled={remove.isPending} onClick={() => window.confirm("Remove this diary entry? This can't be undone.") && remove.mutate(r.id)}>Remove</Button>
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-foreground">{r.body}</p>
            </li>
          ))}
        </ul>
      )}</Load>
    </div>
  );
}

// ============ 4. Training and development ============
const KIND: Record<string, string> = { goal: "Development goal", course: "Course", certification: "Certificate" };
const TRAINING_STATUS: Record<string, string> = { planned: "Planned", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" };

export function TrainingSection({ v }: { v: Viewer }) {
  const q = useQuery(trainingQuery(v.tenantId, v.employee.id));
  const add = useSpaceWrite(v, async (a: { title: string; kind: string; provider: string; target_on: string | null }) =>
    sent(await supabase.from("training_records").insert({ ...a, tenant_id: v.tenantId, employee_id: v.employee.id })), "Added.");
  const save = useSpaceWrite(v, async (a: { id: string; version: number; status: string; target_on: string | null; completed_on: string | null; expires_on: string | null; notes: string }) => {
    const { id, version, ...row } = a;
    checked(await supabase.from("training_records").update(row).eq("id", id).eq("version", version).select("id"));
  }, "Saved.");
  return (
    <div className="space-y-4">
      <form className={`${CARD} grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_minmax(0,1fr)_11rem_auto] lg:items-end`} aria-label="Add training or goal" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget); const title = text(f, "title");
        if (title) { add.mutate({ title, kind: text(f, "kind") || "course", provider: text(f, "provider"), target_on: dateOrNull(f, "target_on") }); e.currentTarget.reset(); }
      }}>
        <Field id="tr-title" label="Goal or course"><Input id="tr-title" name="title" required maxLength={200} /></Field>
        <Field id="tr-kind" label="Type"><Select name="kind" defaultValue="course"><SelectTrigger id="tr-kind"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(KIND).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
        <Field id="tr-prov" label="Provider (optional)"><Input id="tr-prov" name="provider" maxLength={200} /></Field>
        <Field id="tr-target" label="Target date"><Input id="tr-target" name="target_on" type="date" /></Field>
        <Button type="submit" disabled={add.isPending}>Add</Button>
      </form>
      <Load q={q} what="Training">{(rows) => rows.length === 0 ? <Empty>No goals or courses yet.</Empty> : (
        <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => { const Icon = r.kind === "certification" ? Award : r.kind === "goal" ? Target : GraduationCap; const late = !!r.expires_on && r.expires_on < v.today; return (
            <li key={r.id} className={CARD}>
              <Icon className="size-12 text-primary" strokeWidth={1.4} aria-hidden />
              <p className="mt-3 break-words font-display text-xl font-bold text-foreground">{r.title}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">{KIND[r.kind]}{r.provider ? ` · ${r.provider}` : ""}</p>
              <p className="mt-3 flex flex-wrap gap-1.5">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.status === "completed" ? "bg-success-surface text-success" : r.status === "in_progress" ? "bg-chip-blue text-chip-fg" : "bg-muted text-muted-foreground"}`}>{TRAINING_STATUS[r.status]}</span>
                {r.expires_on ? <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${late ? "bg-destructive/10 text-destructive" : "bg-warning-surface text-warning-foreground"}`}>{late ? "Expired" : "Expires"} {formatDateGB(r.expires_on)}</span> : null}
                {r.target_on && r.status !== "completed" ? <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">Target {formatDateGB(r.target_on)}</span> : null}
              </p>
              <details className="group mt-4">
              <summary className="flex h-11 cursor-pointer list-none items-center justify-center rounded-lg border-2 border-primary/70 font-display text-[15px] font-semibold text-foreground hover:bg-accent [&::-webkit-details-marker]:hidden">Update</summary>
              <form key={r.version} className="mt-4 space-y-3" aria-label={r.title} onSubmit={(e) => {
                e.preventDefault(); const f = new FormData(e.currentTarget); const status = text(f, "status");
                save.mutate({ id: r.id, version: r.version, status, target_on: dateOrNull(f, "target_on"), completed_on: status === "completed" ? (dateOrNull(f, "completed_on") ?? v.today) : null, expires_on: dateOrNull(f, "expires_on"), notes: text(f, "notes") });
              }}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={`ts-${r.id}`} label="Status"><Select name="status" defaultValue={r.status}><SelectTrigger id={`ts-${r.id}`}><SelectValue /></SelectTrigger><SelectContent>{Object.entries(TRAINING_STATUS).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select></Field>
                  <Field id={`tt-${r.id}`} label="Target date"><Input id={`tt-${r.id}`} name="target_on" type="date" defaultValue={r.target_on ?? ""} /></Field>
                  <Field id={`tc-${r.id}`} label="Completed on"><Input id={`tc-${r.id}`} name="completed_on" type="date" defaultValue={r.completed_on ?? ""} /></Field>
                  <Field id={`te-${r.id}`} label="Expires on"><Input id={`te-${r.id}`} name="expires_on" type="date" defaultValue={r.expires_on ?? ""} /></Field>
                </div>
                <Field id={`tn-${r.id}`} label="Notes"><Textarea id={`tn-${r.id}`} name="notes" rows={2} maxLength={5000} defaultValue={r.notes} /></Field>
                <Button type="submit" variant="outline" size="sm" disabled={save.isPending}>Save</Button>
              </form>
              </details>
            </li>
          ); })}
        </ul>
      )}</Load>
    </div>
  );
}

// ============ 6. Personal profile ============
const PRIVATE_FIELDS = [
  ["personal_email", "Personal email", "email"], ["personal_phone", "Personal phone", "tel"], ["home_address", "Home address", "text"],
  ["emergency_name", "Emergency contact name", "text"], ["emergency_relationship", "Relationship", "text"], ["emergency_phone", "Emergency contact phone", "tel"],
] as const;

export function ProfileSection({ v }: { v: Viewer }) {
  const q = useQuery(privateProfileQuery(v.tenantId, v.employee.id));
  const save = useSpaceWrite(v, async (a: { version: number | null; row: Record<(typeof PRIVATE_FIELDS)[number][0], string> }) => {
    if (a.version === null) sent(await supabase.from("employee_private_profiles").insert({ ...a.row, tenant_id: v.tenantId, employee_id: v.employee.id }));
    else checked(await supabase.from("employee_private_profiles").update(a.row).eq("tenant_id", v.tenantId).eq("employee_id", v.employee.id).eq("version", a.version).select("employee_id"));
  }, "Private contact details saved.");
  const e = v.employee;
  return (
    <div className="space-y-4">
      <section aria-labelledby="dir-h" className={CARD}>
        <h3 id="dir-h" className={H3}>Directory details</h3>
        <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className={HINT}>Name</dt><dd>{e.full_name}</dd></div>
          <div><dt className={HINT}>Job title</dt><dd>{e.job_title || "Not recorded"}</dd></div>
          <div className="min-w-0"><dt className={HINT}>Work email</dt><dd className="truncate">{e.email ?? "Not recorded"}</dd></div>
          <div><dt className={HINT}>Status</dt><dd>{e.active ? "Active" : "Inactive"}</dd></div>
        </dl>
        <p className={`mt-3 ${HINT}`}>These are visible in People to managers and are changed there by an Owner/Admin or Resource Manager.</p>
      </section>
      <section aria-labelledby="priv-h" className={CARD}>
        <h3 id="priv-h" className={H3}>Private contact details</h3>
        <p className={`mt-1 ${HINT}`}>{v.isSelf ? "Only you can change these. They are visible to you and Owner/Admins, and never appear in the directory." : "Only the person themselves can change these. Visible to them and Owner/Admins only."}</p>
        <Load q={q} what="Private contact details">{(p) => (
          <form key={p?.version ?? 0} className="mt-3 space-y-3" aria-label="Private contact details" onSubmit={(ev) => {
            ev.preventDefault(); const f = new FormData(ev.currentTarget);
            save.mutate({ version: p?.version ?? null, row: Object.fromEntries(PRIVATE_FIELDS.map(([k]) => [k, text(f, k)])) as Record<(typeof PRIVATE_FIELDS)[number][0], string> });
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              {PRIVATE_FIELDS.map(([k, label, type]) => (
                <Field key={k} id={`pp-${k}`} label={label}><Input id={`pp-${k}`} name={k} type={type} maxLength={k === "home_address" ? 1000 : 200} defaultValue={p?.[k] ?? ""} readOnly={!v.isSelf} placeholder={v.isSelf ? "" : "Not recorded"} /></Field>
              ))}
            </div>
            {v.isSelf ? <Button type="submit" disabled={save.isPending}>Save private details</Button> : null}
          </form>
        )}</Load>
      </section>
    </div>
  );
}
