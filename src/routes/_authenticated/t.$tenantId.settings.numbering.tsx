import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { RequireModule } from "@/components/app/require-module";
import { StatusBadge } from "@/components/app/status-badge";
import { CHECK_FORM, FormDialog, HEAD, TextField } from "@/components/finance/cash-parts";
import { CodeFields } from "@/components/numbering/code-fields";
import { AreaField, SelectField } from "@/components/opportunities/parts";
import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { friendlyError } from "@/lib/db-errors";
import { formatTimestamp } from "@/lib/domain/dates";
import { can } from "@/lib/domain/permissions";
import { checkHistoric, checkNextNumber, codeLabel, formatProjectReference, fourDigits, highestKnown, numberingState, reviewItems, SECTORS, SERVICES, type HistoricForm, type NumberingSettings, type RegisterEntry } from "@/lib/domain/project-numbering";
import { confirmNextNumber, numberingQuery, assignProjectNumber, registerHistoric, registerQuery, removeHistoric } from "@/lib/numbering-data";
import { opportunitiesQuery } from "@/lib/opportunities-data";
import { projectsQuery, type ProjectRow } from "@/lib/projects-data";
import { canSeeOpportunities } from "@/lib/domain/navigation";
import { useTenant } from "@/lib/use-tenant";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/numbering")({
  head: () => ({
    meta: [
      { title: "Project numbering — Emerald Rock OS" },
      { name: "description", content: "Review the project number register and confirm the next number to issue." },
      { property: "og:title", content: "Project numbering — Emerald Rock OS" },
      { property: "og:description", content: "Review the project number register and confirm the next number to issue." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NumberingGate,
});

function NumberingGate() {
  const { ctx } = useTenant();
  if (!ctx.access || !can(ctx.access, "tenant.settings.manage")) {
    return <NotPermitted title="Project Numbering Is For Owner/Admins">Only an Owner/Admin can review the number register and confirm the next project number.</NotPermitted>;
  }
  return <RequireModule module="clients_projects"><NumberingPage /></RequireModule>;
}

const CARD = "rounded-lg border border-border bg-card p-5 shadow-card";
const H2 = "font-display text-lg font-bold text-foreground";
const TH = `${HEAD} px-3 py-2 text-left font-normal`;
const TD = "px-3 py-2 align-top text-sm";

/** Runs one numbering action and re-reads the business's lists so the register on screen is never stale. */
function useNumberingAction(tenantId: string, run: () => Promise<void>, done: string, onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => { toast.success(done); onDone(); },
    onError: (e) => { if (!(e instanceof Error && e.message === CHECK_FORM)) toast.error(friendlyError(e)); },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId] }),
  });
}

function NumberingPage() {
  const { ctx, tenantId } = useTenant();
  const numbering = useQuery(numberingQuery(tenantId));
  const register = useQuery(registerQuery(tenantId));
  const projects = useQuery(projectsQuery(tenantId));
  const seeOpps = canSeeOpportunities(ctx.access);
  const opps = useQuery({ ...opportunitiesQuery(tenantId), enabled: seeOpps });
  const [adding, setAdding] = useState<{ project?: ProjectRow } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState<RegisterEntry | null>(null);
  const [linking, setLinking] = useState<RegisterEntry | null>(null);
  const [q, setQ] = useState("");

  const error = numbering.error ?? register.error ?? projects.error;
  if (error) return <p role="alert" className="text-sm text-destructive">{friendlyError(error)}</p>;
  if (!numbering.data || !register.data || !projects.data) return <p className="text-sm text-muted-foreground">Loading project numbering…</p>;
  const s = numbering.data.settings;
  const company = numbering.data.company;
  if (!s) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Project Numbering" description="How project references are given in this business." />
        <section className={CARD}>
          <h2 className={H2}>Simple Sequential References</h2>
          <p className="mt-2 text-sm text-muted-foreground">This business gives each new project the next reference in the form <span className="font-mono">{company}-0001</span>. The numbering standard with year, sector and service is not set up for it, so there is nothing to review here.</p>
        </section>
      </div>
    );
  }
  const rows = register.data;
  const all = projects.data;
  const state = numberingState(s);
  const top = highestKnown(s, rows);
  const review = reviewItems(s, rows, all);
  const unnumbered = all.filter((p) => !p.number_id);
  const projectOf = (id: string | null) => all.find((p) => p.id === id) ?? null;
  const oppOf = (id: string | null) => (opps.data ?? []).find((o) => o.id === id) ?? null;
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => !needle || [r.reference, r.title, r.note, projectOf(r.project_id)?.name ?? "", oppOf(r.opportunity_id)?.title ?? "", ...(projectOf(r.project_id)?.aliases ?? [])].some((t) => t.toLowerCase().includes(needle)));

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Project Numbering" description={<>Format <span className="font-mono">{company}-YY-NNNN-SECTOR-SERVICE</span>. The four-digit number runs on permanently: it never resets with the year and is never reused, even for lost or cancelled work.</>} />

      <section className={CARD} aria-label="Numbering status">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className={H2}>Next Number</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {state === "live" ? <StatusBadge tone="ok">{`Confirmed: next is ${fourDigits(s.next_number ?? 0)}`}</StatusBadge> : <StatusBadge tone="paused">Not confirmed: nothing is issued automatically</StatusBadge>}
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {state === "live"
                ? <>New projects and reserved opportunity numbers take {fourDigits(s.next_number ?? 0)} onwards. Confirmed {s.confirmed_at ? formatTimestamp(s.confirmed_at, ctx.tenant?.timezone ?? "Europe/London") : ""}.</>
                : <>Numbers up to {fourDigits(s.reserved_through)} are treated as already used. Review the register below, add any references that are missing, then confirm the next number yourself. Until then you can still log unnumbered enquiries and give existing projects their verified references.</>}
            </p>
          </div>
          <Button onClick={() => setConfirming(true)} variant={state === "live" ? "outline" : "default"}>{state === "live" ? "Raise Next Number" : "Confirm Next Number"}</Button>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          <div><dt className={HEAD}>Treated As Used Up To</dt><dd className="mt-1 font-mono text-lg font-semibold text-foreground">{fourDigits(s.reserved_through)}</dd></div>
          <div><dt className={HEAD}>Highest Number Known</dt><dd className="mt-1 font-mono text-lg font-semibold text-foreground">{fourDigits(top)}</dd></div>
          <div><dt className={HEAD}>In The Register</dt><dd className="mt-1 font-mono text-lg font-semibold text-foreground">{rows.length}</dd></div>
        </dl>
        {review.length ? (
          <ul className="mt-4 space-y-1.5 rounded-md border px-3 py-2 text-sm text-warning-foreground" style={{ borderColor: "var(--warning)", background: "var(--warning-surface)" }} aria-label="To review">
            {review.map((r) => <li key={r.kind} className="break-words">{r.text}</li>)}
          </ul>
        ) : <p className="mt-4 text-sm text-muted-foreground">Nothing is waiting for review.</p>}
      </section>

      <section className={CARD} aria-label="Existing projects">
        <h2 className={H2}>Existing Projects</h2>
        <p className="mt-1 text-sm text-muted-foreground">Check each project's name and details. A reference can't be edited once it is under the standard; the old reference stays searchable.</p>
        {all.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead><tr className="border-b border-border"><th className={TH}>Reference</th><th className={TH}>Project</th><th className={TH}>Status</th><th className={TH} aria-label="Actions" /></tr></thead>
              <tbody>
                {all.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className={TD}><span className="font-mono">{p.reference}</span>{p.aliases.length ? <span className="block text-xs text-muted-foreground">Formerly {p.aliases.join(", ")}</span> : null}
                      {!p.number_id ? <span className="mt-1 block"><StatusBadge tone="paused">No reference under the standard</StatusBadge></span> : null}</td>
                    <td className={`${TD} break-words`}>{p.name}<span className="block text-xs text-muted-foreground">{p.client_name ?? "No client (internal)"}</span></td>
                    <td className={TD}><ProjectStatusBadge status={p.status} /></td>
                    <td className={`${TD} text-right`}>
                      <div className="flex flex-wrap justify-end gap-2">
                        {!p.number_id ? <Button size="sm" onClick={() => setAdding({ project: p })}>Give Verified Reference</Button> : null}
                        <Button asChild size="sm" variant="outline"><Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: p.id }}>Open To Edit</Link></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">No projects yet.</p>}
      </section>

      <section className={CARD} aria-label="Number register">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className={H2}>Number Register</h2>
            <p className="mt-1 text-sm text-muted-foreground">Every number issued here or registered as historic. Registering an earlier number never moves the automatic sequence.</p>
          </div>
          <Button variant="outline" onClick={() => setAdding({})}><Plus className="size-4" aria-hidden />Register Historic Reference</Button>
        </div>
        <Input aria-label="Search the register" placeholder="Search reference, former reference or name" className="mt-3 max-w-sm" value={q} onChange={(e) => setQ(e.target.value)} />
        {shown.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead><tr className="border-b border-border"><th className={TH}>Reference</th><th className={TH}>Sector And Service</th><th className={TH}>Used For</th><th className={TH}>Source</th><th className={TH} aria-label="Actions" /></tr></thead>
              <tbody>
                {shown.map((r) => {
                  const p = projectOf(r.project_id), o = oppOf(r.opportunity_id);
                  return (
                    <tr key={r.id} className="border-b border-border last:border-0">
                      <td className={`${TD} font-mono`}>{r.reference}</td>
                      <td className={TD}>{codeLabel(SECTORS, r.sector)}<span className="block text-xs text-muted-foreground">{codeLabel(SERVICES, r.service)}</span></td>
                      <td className={`${TD} break-words`}>
                        {p ? <Link to="/t/$tenantId/projects/$projectId" params={{ tenantId, projectId: p.id }} className="font-medium underline underline-offset-4">{p.name}</Link>
                          : r.project_id ? "A project you can't open" : r.opportunity_id ? (o ? `Opportunity: ${o.title}` : "Reserved for an opportunity") : r.title || "Not linked"}
                        {p && r.opportunity_id ? <span className="block text-xs text-muted-foreground">Reserved at proposal stage, carried to the project</span> : null}
                        {!r.project_id && !r.opportunity_id ? <span className="block text-xs text-muted-foreground">Not linked to a project or opportunity</span> : null}
                        {r.note ? <span className="block text-xs text-muted-foreground">{r.note}</span> : null}
                      </td>
                      <td className={TD}>{r.source === "issued" ? "Issued here" : "Historic, typed"}</td>
                      <td className={`${TD} text-right`}>{r.source === "historic" && !r.project_id && !r.opportunity_id ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          {unnumbered.length ? <Button size="sm" onClick={() => setLinking(r)}>Give To A Project</Button> : null}
                          <Button size="sm" variant="outline" onClick={() => setRemoving(r)}>Remove</Button>
                        </div>
                      ) : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-3 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{rows.length ? "Nothing in the register matches that search." : "The register is empty."}</p>}
      </section>

      {adding ? <HistoricDialog tenantId={tenantId} company={company} settings={s} register={rows} project={adding.project ?? null} unnumbered={unnumbered} onClose={() => setAdding(null)} /> : null}
      {linking ? <LinkDialog tenantId={tenantId} entry={linking} unnumbered={unnumbered} onClose={() => setLinking(null)} /> : null}
      {confirming ? <ConfirmNextDialog tenantId={tenantId} settings={s} register={rows} onClose={() => setConfirming(false)} /> : null}
      {removing ? <RemoveDialog tenantId={tenantId} entry={removing} onClose={() => setRemoving(null)} /> : null}
    </div>
  );
}

function HistoricDialog({ tenantId, company, settings, register, project, unnumbered, onClose }: {
  tenantId: string; company: string; settings: NumberingSettings; register: RegisterEntry[]; project: ProjectRow | null; unnumbered: ProjectRow[]; onClose: () => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [f, setF] = useState<HistoricForm>({ year2: "", number: "", sector: "", service: "", title: "", note: "", project_id: project?.id ?? "" });
  const [errors, setErrors] = useState<Partial<Record<keyof HistoricForm, string>>>({});
  // The project's version is fixed when the form opens, so a change made elsewhere meanwhile is refused rather than overwritten.
  const [versions] = useState(() => new Map(unnumbered.map((p) => [p.id, p.version])));
  const set = (k: keyof HistoricForm) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const yy = /^\d{2}$/.test(f.year2) ? Number(f.year2) : null;
  const n = /^\d{1,4}$/.test(f.number) && Number(f.number) > 0 ? Number(f.number) : null;
  const preview = yy !== null && n !== null && f.sector && f.service ? formatProjectReference(company, yy, n, f.sector, f.service) : null;
  const clash = n !== null && register.some((r) => r.number === n);
  const save = useNumberingAction(tenantId, async () => {
    const r = checkHistoric(f, settings, register);
    if (!r.ok) { setErrors(r.errors); throw new Error(CHECK_FORM); }
    setErrors({});
    await registerHistoric(tenantId, r.value, requestId, r.value.project_id ? versions.get(r.value.project_id) ?? null : null);
  }, f.project_id ? "Reference given to the project. Its old reference stays searchable." : "Historic reference registered.", onClose);
  return (
    <FormDialog title={project ? `Give ${project.reference} Its Verified Reference` : "Register Historic Reference"}
      description="Type the reference exactly as it was issued. This never moves the automatic sequence, and a reference can't be changed once it is on a project."
      submit={f.project_id ? "Register And Give To Project" : "Register Reference"} pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="hist-year" label="Year (YY)" value={f.year2} onChange={set("year2")} maxLength={2} error={errors.year2} hint="The year the commission was opened." />
        <TextField id="hist-number" label="Number (NNNN)" value={f.number} onChange={set("number")} maxLength={4} error={errors.number} />
      </div>
      <CodeFields id="hist" sector={f.sector} service={f.service} onSector={set("sector")} onService={set("service")} errors={errors} />
      <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="status">
        {preview ? <>Reference: <span className="font-mono font-semibold">{preview}</span>{clash ? " · this number is already in the register" : " · no collision found in the register"}</> : "Fill in the four parts to see the reference."}
      </p>
      <SelectField id="hist-project" label="Existing Project (Optional)" value={f.project_id} onChange={set("project_id")} hint={unnumbered.length ? "Only projects without a reference under the standard are listed." : "Every existing project already has its reference."}>
        <option value="">Not linked to a project here</option>
        {unnumbered.map((p) => <option key={p.id} value={p.id}>{p.reference} · {p.name}</option>)}
      </SelectField>
      <TextField id="hist-title" label={f.project_id ? "Used For (Optional)" : "Used For"} value={f.title} onChange={set("title")} maxLength={200} error={errors.title} hint="For example the proposal or client name." />
      <AreaField id="hist-note" label="Note (Optional)" value={f.note} onChange={set("note")} maxLength={500} error={errors.note} rows={2} />
    </FormDialog>
  );
}

function LinkDialog({ tenantId, entry, unnumbered, onClose }: { tenantId: string; entry: RegisterEntry; unnumbered: ProjectRow[]; onClose: () => void }) {
  const [projectId, setProjectId] = useState("");
  const [error, setError] = useState<string>();
  // Versions are fixed when the form opens, so a change made elsewhere meanwhile is refused rather than overwritten.
  const [versions] = useState(() => new Map(unnumbered.map((p) => [p.id, p.version])));
  const save = useNumberingAction(tenantId, async () => {
    const version = versions.get(projectId);
    if (!projectId || version === undefined) { setError("Choose the project this reference was issued for."); throw new Error(CHECK_FORM); }
    setError(undefined);
    await assignProjectNumber(tenantId, projectId, entry.id, version);
  }, "Reference given to the project. Its old reference stays searchable.", onClose);
  return (
    <FormDialog title={`Give ${entry.reference} To A Project`} description="The project takes this reference exactly as registered. It can't be changed afterwards, and the project's old reference stays searchable."
      submit="Give To Project" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <SelectField id="link-project" label="Existing Project" value={projectId} onChange={setProjectId} error={error} hint="Only projects without a reference under the standard are listed.">
        <option value="">Choose a project</option>
        {unnumbered.map((p) => <option key={p.id} value={p.id}>{p.reference} · {p.name}</option>)}
      </SelectField>
    </FormDialog>
  );
}

function ConfirmNextDialog({ tenantId, settings, register, onClose }: { tenantId: string; settings: NumberingSettings; register: RegisterEntry[]; onClose: () => void }) {
  const [version] = useState(settings.version);
  const [next, setNext] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<"next" | "confirmed", string>>>({});
  const floor = Math.max(highestKnown(settings, register), (settings.next_number ?? 1) - 1);
  const save = useNumberingAction(tenantId, async () => {
    const r = checkNextNumber({ next, confirmed }, settings, register);
    if (!r.ok) { setErrors(r.errors); throw new Error(CHECK_FORM); }
    setErrors({});
    await confirmNextNumber(tenantId, r.value, version);
  }, "Next number confirmed.", onClose);
  return (
    <FormDialog title={settings.next_number === null ? "Confirm Next Number" : "Raise Next Number"}
      description={`Type the next number to issue. It must be above ${fourDigits(floor)}, the highest known or issued. It is not filled in for you, and it can only be raised afterwards, never lowered.`}
      submit="Confirm Next Number" pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <TextField id="next-number" label="Next Number To Issue" value={next} onChange={setNext} maxLength={4} error={errors.next} />
      <div className="space-y-1.5">
        <div className="flex items-start gap-2">
          <Checkbox id="next-confirm" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} aria-invalid={!!errors.confirmed} className="mt-0.5" />
          <Label htmlFor="next-confirm" className="font-normal leading-snug">I have reviewed the register and no earlier number is missing from it. New numbers start from the one above.</Label>
        </div>
        {errors.confirmed ? <p className="text-xs text-destructive">{errors.confirmed}</p> : null}
      </div>
    </FormDialog>
  );
}

function RemoveDialog({ tenantId, entry, onClose }: { tenantId: string; entry: RegisterEntry; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const save = useNumberingAction(tenantId, async () => {
    if (reason.trim().length < 3) { setError("Say why, in a few words."); throw new Error(CHECK_FORM); }
    setError(undefined);
    await removeHistoric(tenantId, entry.id, reason.trim());
  }, "Entry removed. The removal is kept in the audit trail.", onClose);
  return (
    <FormDialog title={`Remove ${entry.reference}`} description="Only for a historic entry typed by mistake that isn't linked to anything. The removal and your reason are kept in the audit trail." submit="Remove Entry" destructive
      pending={save.isPending} onClose={onClose} onSubmit={() => save.mutate()}>
      <AreaField id="remove-reason" label="Reason" value={reason} onChange={setReason} maxLength={300} error={error} rows={2} />
    </FormDialog>
  );
}
