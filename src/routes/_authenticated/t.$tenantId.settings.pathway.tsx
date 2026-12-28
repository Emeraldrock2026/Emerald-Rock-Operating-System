import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { NotSwitchedOn } from "@/components/my-space/career";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { assignLevel, pathwayAdminQuery, removeLevel, reorderLevels, saveLevel, type PathwayAdmin } from "@/lib/career-data";
import { friendlyError } from "@/lib/db-errors";
import { CAREER_LIMITS, ERC_PATHWAY_TEMPLATE, missingTemplateLevels, moveLevel, type PathwayLevel } from "@/lib/domain/career";
import { can } from "@/lib/domain/permissions";
import { employeesQuery } from "@/lib/people";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/pathway")({
  head: () => ({
    meta: [
      { title: "Development Pathway — Emerald Rock OS" },
      { name: "description", content: "Define this business's career levels and set each person's current level." },
      { property: "og:title", content: "Development Pathway — Emerald Rock OS" },
      { property: "og:description", content: "Define this business's career levels and set each person's current level." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PathwayGate,
});

function PathwayGate() {
  const { ctx } = useTenant();
  if (!ctx.access || !can(ctx.access, "tenant.settings.manage")) {
    return <NotPermitted title="The Development Pathway Is Set Up By Owner/Admins">Only an Owner/Admin can define levels and set people's current level. Your own level shows in My Space under Professional Profile.</NotPermitted>;
  }
  return <PathwayPage />;
}

const CARD = "rounded-lg border border-border bg-card p-5 shadow-card";
const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

function PathwayPage() {
  const { tenantId } = useTenant();
  const q = useQuery(pathwayAdminQuery(tenantId));
  return (
    <div className="max-w-5xl">
      <PageHeader title="Development Pathway" description="The career levels people in this business move through, and where each person is now."
        breadcrumb={<><Link to="/t/$tenantId/settings" params={{ tenantId }} className="underline-offset-4 hover:underline">Settings</Link> / Development Pathway</>} />
      {q.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
          <span>The pathway didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try Again</Button>
        </div>
      ) : !q.data ? <p role="status" className="text-sm text-muted-foreground">Loading the pathway…</p>
        : !q.data.available ? <NotSwitchedOn what="The Development Pathway" /> : <Pathway tenantId={tenantId} data={q.data} />}
    </div>
  );
}

function Pathway({ tenantId, data }: { tenantId: string; data: PathwayAdmin }) {
  const qc = useQueryClient();
  const people = useQuery(employeesQuery(tenantId));
  const [editing, setEditing] = useState<string | null>(null);   // level id, or "new"
  const write = <A,>(fn: (a: A) => Promise<void>, done: string) => ({
    mutationFn: fn,
    onSuccess: () => { toast.success(done); setEditing(null); },
    onError: (e: unknown) => toast.error(friendlyError(e)),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "pathway-admin"] }); void qc.invalidateQueries({ queryKey: ["tenant", tenantId, "space"] }); },
  });
  const save = useMutation(write(async (a: { row: { name: string; role_summary: string; responsibilities: string }; level: PathwayLevel | null }) =>
    saveLevel(tenantId, a.row, a.level ? { id: a.level.id, version: a.level.version } : null, Math.max(0, ...data.levels.map((l) => l.position)) + 1), "Level saved."));
  const move = useMutation(write(async (a: { id: string; by: -1 | 1 }) => { const moves = moveLevel(data.levels, a.id, a.by); if (moves) await reorderLevels(tenantId, moves); }, "Order saved."));
  const remove = useMutation(write(async (id: string) => removeLevel(tenantId, id), "Level removed."));
  const assign = useMutation(write(async (a: { employeeId: string; levelId: string | null }) => assignLevel(tenantId, a.employeeId, a.levelId, data.assigned[a.employeeId]), "Current level saved."));
  const missing = missingTemplateLevels(data.levels);
  const template = useMutation(write(async () => { let position = Math.max(0, ...data.levels.map((l) => l.position)); for (const name of missing) await saveLevel(tenantId, { name, role_summary: "", responsibilities: "" }, null, ++position); }, "ERC levels added. Add each level's role and requirements."));
  const busy = save.isPending || move.isPending || remove.isPending || template.isPending;
  const inUse = (id: string) => Object.values(data.assigned).filter((a) => a.level_id === id).length;
  const active = (people.data ?? []).filter((e) => e.active).sort((a, b) => a.full_name.localeCompare(b.full_name, "en-GB", { sensitivity: "base" }) || a.id.localeCompare(b.id));

  const form = (level: PathwayLevel | null) => (
    <form aria-label={level ? `Edit ${level.name}` : "Add level"} className="space-y-3 rounded-md border border-border bg-muted/30 p-4" onSubmit={(e) => {
      e.preventDefault(); const f = new FormData(e.currentTarget); const t = (k: string) => String(f.get(k) ?? "").trim();
      if (t("name")) save.mutate({ level, row: { name: t("name"), role_summary: t("role_summary"), responsibilities: t("responsibilities") } });
    }}>
      <div className="space-y-1.5"><Label htmlFor="lv-name">Level Name</Label><Input id="lv-name" name="name" required maxLength={CAREER_LIMITS.level} defaultValue={level?.name ?? ""} autoComplete="off" /></div>
      <div className="space-y-1.5"><Label htmlFor="lv-role">Role</Label><Textarea id="lv-role" name="role_summary" rows={3} maxLength={CAREER_LIMITS.role} defaultValue={level?.role_summary ?? ""} /><p className="text-xs text-muted-foreground">What this level is for. Can be filled in later.</p></div>
      <div className="space-y-1.5"><Label htmlFor="lv-duties">Responsibilities</Label><Textarea id="lv-duties" name="responsibilities" rows={5} maxLength={CAREER_LIMITS.duties} defaultValue={level?.responsibilities ?? ""} /><p className="text-xs text-muted-foreground">One per line reads best. Can be filled in later.</p></div>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : level ? "Save Level" : "Add Level"}</Button><Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button></div>
    </form>
  );

  return (
    <div className="space-y-6">
      <section aria-labelledby="lv-h" className={CARD}>
        <h2 id="lv-h" className="font-display text-lg font-bold text-foreground">Levels</h2>
        <p className="mt-1 text-sm text-muted-foreground">Listed from the first level to the highest. People see their current level and the next one down this list. Levels are information only: they never change anyone's role or access in the OS, and nobody is moved automatically.</p>
        {data.levels.length === 0 && editing !== "new" ? <p className="mt-3 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">No levels have been defined yet. Add the first one; none are supplied for you.</p> : null}
        <ol className="mt-3 space-y-3">
          {data.levels.map((l, i) => editing === l.id ? <li key={l.id}>{form(l)}</li> : (
            <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-md border border-border p-4">
              <div className="min-w-0">
                <p className="font-display text-base font-bold text-foreground"><span className="mr-2 tabular-nums text-muted-foreground">{i + 1}.</span>{l.name}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{l.role_summary || <span className="text-muted-foreground">Role not written yet.</span>}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{l.responsibilities || "Responsibilities not written yet."}</p>
                <p className="mt-2 text-xs text-muted-foreground">{inUse(l.id) ? `Current level of ${inUse(l.id)} ${inUse(l.id) === 1 ? "person" : "people"}.` : "Nobody is at this level."}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-1">
                <Button type="button" variant="ghost" size="icon" disabled={busy || i === 0} aria-label={`Move ${l.name} up`} onClick={() => move.mutate({ id: l.id, by: -1 })}><ArrowUp className="size-4" aria-hidden /></Button>
                <Button type="button" variant="ghost" size="icon" disabled={busy || i === data.levels.length - 1} aria-label={`Move ${l.name} down`} onClick={() => move.mutate({ id: l.id, by: 1 })}><ArrowDown className="size-4" aria-hidden /></Button>
                <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${l.name}`} onClick={() => setEditing(l.id)}><Pencil className="size-4" aria-hidden /> Edit</Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy || inUse(l.id) > 0} aria-label={`Remove ${l.name}`} title={inUse(l.id) ? "Move the people at this level first" : undefined}
                  onClick={() => window.confirm(`Remove the level ${l.name}? This can't be undone.`) && remove.mutate(l.id)}><Trash2 className="size-4" aria-hidden /> Remove</Button>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-3">{editing === "new" ? form(null) : <Button type="button" variant="outline" onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden /> Add Level</Button>}
          {editing !== "new" && missing.length ? <Button type="button" variant="ghost" className="ml-2" disabled={busy} title={missing.join(", ")}
            onClick={() => window.confirm(`Add ${missing.length === ERC_PATHWAY_TEMPLATE.length ? "the eight ERC levels" : `the ${missing.length} ERC levels not yet listed`}, from Graduate Planning Consultant to Partner? You can edit, reorder or remove them afterwards.`) && template.mutate(undefined)}>Add ERC Standard Levels</Button> : null}</div>
      </section>

      <section aria-labelledby="as-h" className={CARD}>
        <h2 id="as-h" className="font-display text-lg font-bold text-foreground">Current Levels</h2>
        <p className="mt-1 text-sm text-muted-foreground">Set where each active person is now. Each person sees only their own level; nothing else about them changes.</p>
        {people.error ? <p role="alert" className="mt-3 text-sm text-destructive">People didn't load. Nothing has been changed.</p>
          : !people.data ? <p className="mt-3 text-sm text-muted-foreground">Loading people…</p>
          : active.length === 0 ? <p className="mt-3 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">There are no active people yet.</p>
          : data.levels.length === 0 ? <p className="mt-3 rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">Add a level above before setting anyone's current level.</p> : (
            <ul className="mt-3 divide-y divide-border">
              {active.map((e) => (
                <li key={e.id} className="grid grid-cols-[minmax(0,1fr)] items-center gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_16rem]">
                  <label htmlFor={`as-${e.id}`} className="min-w-0"><span className="block truncate text-sm font-medium text-foreground">{e.full_name}</span><span className="block truncate text-xs text-muted-foreground">{e.job_title || "No job title set"}</span></label>
                  <select id={`as-${e.id}`} className={SELECT} disabled={assign.isPending} value={data.assigned[e.id]?.level_id ?? ""} onChange={(ev) => assign.mutate({ employeeId: e.id, levelId: ev.target.value || null })}>
                    <option value="">No Level Assigned</option>
                    {data.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
