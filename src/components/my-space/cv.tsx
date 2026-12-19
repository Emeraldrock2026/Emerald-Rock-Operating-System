import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Download, Plus, RotateCcw, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { BRANDING_BUCKET } from "@/lib/branding";
import { buildCvPdf } from "@/lib/cv-pdf";
import { CV_LIMITS, cvDocument, cvFileName, cvIsEmpty, defaultChoices, periodLabel, type CvChoices, type CvSource } from "@/lib/domain/cv";
import { formatDateGB } from "@/lib/domain/dates";
import { cvSourceQuery } from "@/lib/my-space-data";
import { useTenant } from "@/lib/use-tenant";
import { CARD, H3, HINT, Load, type Viewer } from "./shared";

/** CV for one person. The editor is keyed by business and person, so choices never carry over to anyone else. */
export function CvSection({ v }: { v: Viewer }) {
  const q = useQuery(cvSourceQuery(v.tenantId, v.employee.id));
  return <Load q={q} what="The CV details">{(source) => <CvEditor key={`${v.tenantId}:${v.employee.id}`} v={v} source={source} />}</Load>;
}

function CvEditor({ v, source }: { v: Viewer; source: CvSource }) {
  const { ctx } = useTenant();
  const [choices, setChoices] = useState<CvChoices>(() => defaultChoices(source));
  const [busy, setBusy] = useState(false);
  const cv = useMemo(() => cvDocument(source, choices, v.today), [source, choices, v.today]);
  const brand = { businessName: ctx.tenant?.businessName ?? "", colour: ctx.tenant?.brandColour ?? "#0F6B4F", logoPath: ctx.tenant?.logoPath ?? null };
  const who = v.isSelf ? "you" : v.employee.full_name;

  const setProject = (id: string, change: (p: { include: boolean; bullets: string[] }) => { include: boolean; bullets: string[] }) =>
    setChoices((c) => ({ ...c, projects: { ...c.projects, [id]: change(c.projects[id] ?? { include: false, bullets: [] }) } }));

  const download = async () => {
    setBusy(true);
    try {
      let logo: { bytes: ArrayBuffer; mime: string } | null = null;
      if (brand.logoPath) {
        const dl = await supabase.storage.from(BRANDING_BUCKET).download(brand.logoPath);
        if (dl.data) logo = { bytes: await dl.data.arrayBuffer(), mime: dl.data.type };
      }
      const bytes = await buildCvPdf(cv, { businessName: brand.businessName, colour: brand.colour, logo }, formatDateGB(v.today));
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url; a.download = cvFileName(cv.name, v.today);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success("CV downloaded. It hasn't been saved anywhere else.");
    } catch {
      toast.error("The CV couldn't be made into a PDF. Nothing has been changed; try again.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">
        <span className="font-medium">Only real records are offered.</span> Projects come from work {who === "you" ? "you were" : `${who} was`} actually planned on up to today, and training from items marked completed. Nothing is written for you, and what you choose or type here isn't saved: it clears when you leave this page.
      </p>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className={`${CARD} space-y-3`} aria-labelledby="cv-head">
            <h3 id="cv-head" className={H3}>Heading</h3>
            <div className="space-y-1.5">
              <Label htmlFor="cv-role">Role shown on the CV</Label>
              <Input id="cv-role" value={choices.role} maxLength={CV_LIMITS.role} onChange={(e) => setChoices((c) => ({ ...c, role: e.target.value }))} placeholder="e.g. Senior Planner" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cv-summary">Professional summary</Label>
              <Textarea id="cv-summary" rows={6} value={choices.summary} maxLength={CV_LIMITS.summary} onChange={(e) => setChoices((c) => ({ ...c, summary: e.target.value }))} />
              <p className={HINT}>{choices.summary.length} of {CV_LIMITS.summary} characters. Left out of the CV when empty.</p>
            </div>
          </section>

          <section className={`${CARD} space-y-3`} aria-labelledby="cv-projects">
            <h3 id="cv-projects" className={H3}>Project experience</h3>
            {!source.projectHistory ? <p className="text-sm text-muted-foreground">Project history isn't available because Projects or Resource planning is switched off for this business.</p>
              : source.projects.length === 0 ? <p className="text-sm text-muted-foreground">No planned work up to today was found, so there is no project experience to offer.</p> : (
                <ul className="divide-y divide-border">
                  {source.projects.map((p) => {
                    const mine = choices.projects[p.project_id] ?? { include: false, bullets: [] };
                    const cid = `cv-p-${p.project_id}`;
                    return (
                      <li key={p.project_id} className="py-3">
                        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
                          <Checkbox id={cid} className="mt-0.5" checked={mine.include} onCheckedChange={(on) => setProject(p.project_id, (x) => ({ ...x, include: on === true }))} />
                          <Label htmlFor={cid} className="min-w-0 font-normal leading-snug">
                            <span className="block font-medium text-foreground">{p.name}</span>
                            <span className="block text-xs text-muted-foreground">{[p.client, periodLabel(p)].filter(Boolean).join(" · ")}{p.ongoing ? " (still planned, shown as ongoing)" : ""}</span>
                          </Label>
                        </div>
                        {mine.include ? (
                          <div className="mt-2 space-y-2 pl-7">
                            {mine.bullets.map((b, i) => (
                              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                                <Input aria-label={`Contribution ${i + 1} for ${p.name}`} value={b} maxLength={CV_LIMITS.bullet} placeholder="What was actually done"
                                  onChange={(e) => setProject(p.project_id, (x) => ({ ...x, bullets: x.bullets.map((y, j) => (j === i ? e.target.value : y)) }))} />
                                <Button type="button" variant="ghost" size="icon" aria-label={`Remove contribution ${i + 1} for ${p.name}`} onClick={() => setProject(p.project_id, (x) => ({ ...x, bullets: x.bullets.filter((_, j) => j !== i) }))}><X className="size-4" aria-hidden /></Button>
                              </div>
                            ))}
                            {mine.bullets.length < CV_LIMITS.bullets ? (
                              <Button type="button" variant="outline" size="sm" aria-label={`Add contribution for ${p.name}`} onClick={() => setProject(p.project_id, (x) => ({ ...x, bullets: [...x.bullets, ""] }))}><Plus className="size-4" aria-hidden /> Add contribution</Button>
                            ) : <p className={HINT}>Up to {CV_LIMITS.bullets} contributions per project.</p>}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
          </section>

          <section className={`${CARD} space-y-3`} aria-labelledby="cv-training">
            <h3 id="cv-training" className={H3}>Training and qualifications</h3>
            {source.training.length === 0 ? <p className="text-sm text-muted-foreground">No completed courses or certificates are recorded. Items still planned or in progress are never offered.</p> : (
              <ul className="divide-y divide-border">
                {source.training.map((t) => {
                  const cid = `cv-t-${t.id}`;
                  return (
                    <li key={t.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 py-2.5">
                      <Checkbox id={cid} className="mt-0.5" checked={choices.training[t.id] === true} onCheckedChange={(on) => setChoices((c) => ({ ...c, training: { ...c.training, [t.id]: on === true } }))} />
                      <Label htmlFor={cid} className="min-w-0 font-normal leading-snug">
                        <span className="block font-medium text-foreground">{t.title}</span>
                        <span className="block text-xs text-muted-foreground">{[t.kind === "certification" ? "Certificate" : "Course", t.provider, `completed ${formatDateGB(t.completed_on)}`, t.expires_on ? `${t.expires_on < v.today ? "expired" : "valid to"} ${formatDateGB(t.expires_on)}` : ""].filter(Boolean).join(" · ")}</span>
                      </Label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={H3}>Preview</h3>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setChoices(defaultChoices(source))}><RotateCcw className="size-4" aria-hidden /> Start again</Button>
              <Button type="button" size="sm" disabled={busy} onClick={() => void download()}><Download className="size-4" aria-hidden /> {busy ? "Preparing…" : "Download PDF"}</Button>
            </div>
          </div>
          {cvIsEmpty(cv) ? <p role="status" className={HINT}>Nothing is selected or written yet, so the CV would show only the name and role.</p> : null}
          <article aria-label="CV preview" className="overflow-hidden rounded-md border border-border bg-card shadow-card">
            <div className="h-2" style={{ backgroundColor: brand.colour }} aria-hidden />
            <div className="space-y-5 p-6 sm:p-8">
              <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
                <div className="min-w-0">
                  <p className="break-words font-display text-2xl font-semibold text-foreground">{cv.name || "Name not set"}</p>
                  {cv.role ? <p className="break-words text-sm font-medium" style={{ color: brand.colour }}>{cv.role}</p> : null}
                </div>
                <p className="max-w-[9rem] text-right text-xs font-semibold" style={{ color: brand.colour }}>{brand.businessName}</p>
              </header>
              {cv.summary ? <PreviewBlock title="Profile" colour={brand.colour}><p className="whitespace-pre-wrap break-words text-sm text-foreground">{cv.summary}</p></PreviewBlock> : null}
              {cv.experience.length ? (
                <PreviewBlock title="Project experience" colour={brand.colour}>
                  <ul className="space-y-3">
                    {cv.experience.map((e, i) => (
                      <li key={i}>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                          <p className="break-words text-sm font-semibold text-foreground">{e.title}</p>
                          <p className="shrink-0 text-xs text-muted-foreground">{e.period}</p>
                        </div>
                        {e.client ? <p className="text-xs text-muted-foreground">{e.client}</p> : null}
                        {e.bullets.length ? <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-foreground">{e.bullets.map((b, j) => <li key={j} className="break-words">{b}</li>)}</ul> : null}
                      </li>
                    ))}
                  </ul>
                </PreviewBlock>
              ) : null}
              {cv.training.length ? (
                <PreviewBlock title="Training and qualifications" colour={brand.colour}>
                  <ul className="space-y-2">
                    {cv.training.map((t, i) => (
                      <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                        <div className="min-w-0"><p className="break-words text-sm font-semibold text-foreground">{t.title}</p>{t.detail ? <p className="text-xs text-muted-foreground">{t.detail}</p> : null}</div>
                        <p className="shrink-0 text-xs text-muted-foreground">{t.date}</p>
                      </li>
                    ))}
                  </ul>
                </PreviewBlock>
              ) : null}
            </div>
          </article>
          <p className={HINT}>The PDF is A4 in {brand.businessName || "the business"}'s colours{brand.logoPath ? " with its logo" : ""}, runs onto further pages when needed, and is made on this device only.</p>
        </div>
      </div>
    </div>
  );
}

function PreviewBlock({ title, colour, children }: { title: string; colour: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-2 border-b pb-1 text-xs font-semibold uppercase tracking-[0.08em]" style={{ color: colour, borderColor: colour }}>{title}</h4>
      {children}
    </section>
  );
}
