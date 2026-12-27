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
import { careerQuery, photoQuery } from "@/lib/career-data";
import { levelLabel, SKILL_CATEGORY_LABEL, sortSkills, spanLabel } from "@/lib/domain/career";
import { CV_LIMITS, cvDocument, cvExperience, cvFileName, cvIsEmpty, defaultChoices, periodLabel, type CvCareer, type CvChoices, type CvSource } from "@/lib/domain/cv";
import { toGreyJpeg } from "@/lib/grey-photo";
import { formatDateGB } from "@/lib/domain/dates";
import { cvSourceQuery } from "@/lib/my-space-data";
import { useTenant } from "@/lib/use-tenant";
import { ProfilePhoto } from "./career";
import { CARD, H3, HINT, Load, type Viewer } from "./shared";

/** CV for one person. The editor is keyed by business and person, so choices never carry over to anyone else. */
export function CvSection({ v }: { v: Viewer }) {
  const q = useQuery(cvSourceQuery(v.tenantId, v.employee.id));
  // The saved Professional Profile, when this business has it. Without it the CV works exactly as before.
  const saved = useQuery(careerQuery(v.tenantId, v.employee.id));
  return <Load q={q} what="The CV details">{(source) => <Load q={saved} what="The saved professional profile">{(career) =>
    <CvEditor key={`${v.tenantId}:${v.employee.id}`} v={v} source={source} career={career.available ? career : null} />}</Load>}</Load>;
}

function CvEditor({ v, source, career }: { v: Viewer; source: CvSource; career: CvCareer | null }) {
  const { ctx } = useTenant();
  const [choices, setChoices] = useState<CvChoices>(() => defaultChoices(source, career));
  const [busy, setBusy] = useState(false);
  const cv = useMemo(() => cvDocument(source, choices, v.today, career), [source, choices, v.today, career]);
  const photoPath = career?.profile?.photo_path ?? null;
  const photo = useQuery(photoQuery(v.tenantId, v.employee.id, photoPath));
  // One list for the editor whether or not the saved profile exists: linked projects once each, then typed entries.
  const offered = career
    ? cvExperience(source, career).map((x) => ({ key: x.key, name: x.name, ongoing: x.ongoing, saved: !!x.responsibilities.trim(),
        sub: [x.client, x.role, spanLabel(x.started_on, x.ended_on, x.ongoing), x.contract_type ? `Contract: ${x.contract_type}` : ""].filter(Boolean).join(" · ") }))
    : source.projects.map((p) => ({ key: p.project_id, name: p.name, ongoing: p.ongoing, saved: false, sub: [p.client, periodLabel(p)].filter(Boolean).join(" · ") }));
  const tick = (group: "history" | "memberships" | "skills", id: string, on: boolean) => setChoices((c) => ({ ...c, [group]: { ...c[group], [id]: on } }));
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
      // The stored photo is already black and white; it is converted again here so the PDF can never carry colour.
      const face = cv.photo && photo.data ? await (await toGreyJpeg(photo.data)).arrayBuffer() : null;
      const bytes = await buildCvPdf(cv, { businessName: brand.businessName, colour: brand.colour, logo }, formatDateGB(v.today), face);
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
        <span className="font-medium">Only real records are offered.</span> Projects come from work {who === "you" ? "you were" : `${who} was`} actually planned on up to today, and training from items marked completed. {career ? " The saved Professional Profile supplies the summary, skills, memberships, history and project details; change those there." : ""} Nothing is written for you, and what you choose or type on this page isn't saved: it clears when you leave.
      </p>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className={`${CARD} space-y-3`} aria-labelledby="cv-head">
            <h3 id="cv-head" className={H3}>Heading</h3>
            <div className="space-y-1.5">
              <Label htmlFor="cv-role">Role Shown On The CV</Label>
              <Input id="cv-role" value={choices.role} maxLength={CV_LIMITS.role} onChange={(e) => setChoices((c) => ({ ...c, role: e.target.value }))} placeholder="e.g. Senior Planner" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cv-summary">Professional Summary</Label>
              <Textarea id="cv-summary" rows={6} value={choices.summary} maxLength={CV_LIMITS.summary} onChange={(e) => setChoices((c) => ({ ...c, summary: e.target.value }))} />
              <p className={HINT}>{choices.summary.length} of {CV_LIMITS.summary} characters. Left out of the CV when empty.</p>
            </div>
            {photoPath ? (
              <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-3">
                <Checkbox id="cv-photo" checked={choices.photo} onCheckedChange={(on) => setChoices((c) => ({ ...c, photo: on === true }))} />
                <ProfilePhoto tenantId={v.tenantId} employeeId={v.employee.id} path={photoPath} name={v.employee.full_name} className="size-12" />
                <Label htmlFor="cv-photo" className="min-w-0 font-normal leading-snug"><span className="block font-medium text-foreground">Include Photo</span><span className="block text-xs text-muted-foreground">Always printed in black and white. Untick to leave it off this CV.</span></Label>
              </div>
            ) : null}
          </section>

          {career && career.skills.length ? (
            <section className={`${CARD} space-y-3`} aria-labelledby="cv-skills">
              <h3 id="cv-skills" className={H3}>Skills And Competencies</h3>
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {sortSkills(career.skills).map((k) => { const cid = `cv-k-${k.id}`; return (
                  <li key={k.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 py-1.5">
                    <Checkbox id={cid} className="mt-0.5" checked={choices.skills[k.id] === true} onCheckedChange={(on) => tick("skills", k.id, on === true)} />
                    <Label htmlFor={cid} className="min-w-0 font-normal leading-snug"><span className="block font-medium text-foreground">{k.name}</span><span className="block text-xs text-muted-foreground">{SKILL_CATEGORY_LABEL[k.category]} · {levelLabel(k.level)}</span></Label>
                  </li>
                ); })}
              </ul>
            </section>
          ) : null}

          <section className={`${CARD} space-y-3`} aria-labelledby="cv-projects">
            <h3 id="cv-projects" className={H3}>Project Experience</h3>
            {offered.length === 0 ? <p className="text-sm text-muted-foreground">{!source.projectHistory && !career ? "Project history isn't available because Projects or Resource planning is switched off for this business." : "No project experience was found to offer."}</p> : (
                <ul className="divide-y divide-border">
                  {offered.map((p) => {
                    const mine = choices.projects[p.key] ?? { include: false, bullets: [] };
                    const cid = `cv-p-${p.key}`;
                    return (
                      <li key={p.key} className="py-3">
                        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
                          <Checkbox id={cid} className="mt-0.5" checked={mine.include} onCheckedChange={(on) => setProject(p.key, (x) => ({ ...x, include: on === true }))} />
                          <Label htmlFor={cid} className="min-w-0 font-normal leading-snug">
                            <span className="block font-medium text-foreground">{p.name}</span>
                            <span className="block text-xs text-muted-foreground">{p.sub}{p.ongoing ? " (still planned, shown as ongoing)" : ""}{p.saved ? " · saved responsibilities included" : ""}</span>
                          </Label>
                        </div>
                        {mine.include ? (
                          <div className="mt-2 space-y-2 pl-7">
                            {mine.bullets.map((b, i) => (
                              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                                <Input aria-label={`Contribution ${i + 1} for ${p.name}`} value={b} maxLength={CV_LIMITS.bullet} placeholder="What was actually done"
                                  onChange={(e) => setProject(p.key, (x) => ({ ...x, bullets: x.bullets.map((y, j) => (j === i ? e.target.value : y)) }))} />
                                <Button type="button" variant="ghost" size="icon" aria-label={`Remove contribution ${i + 1} for ${p.name}`} onClick={() => setProject(p.key, (x) => ({ ...x, bullets: x.bullets.filter((_, j) => j !== i) }))}><X className="size-4" aria-hidden /></Button>
                              </div>
                            ))}
                            {mine.bullets.length < CV_LIMITS.bullets ? (
                              <Button type="button" variant="outline" size="sm" aria-label={`Add contribution for ${p.name}`} onClick={() => setProject(p.key, (x) => ({ ...x, bullets: [...x.bullets, ""] }))}><Plus className="size-4" aria-hidden /> Add Contribution</Button>
                            ) : <p className={HINT}>Up to {CV_LIMITS.bullets} contributions per project.</p>}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
          </section>

          {career && (career.history.length || career.memberships.length) ? (
            <section className={`${CARD} space-y-3`} aria-labelledby="cv-background">
              <h3 id="cv-background" className={H3}>Employment History And Memberships</h3>
              <ul className="divide-y divide-border">
                {career.history.map((h) => { const cid = `cv-h-${h.id}`; return (
                  <li key={h.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 py-2.5">
                    <Checkbox id={cid} className="mt-0.5" checked={choices.history[h.id] === true} onCheckedChange={(on) => tick("history", h.id, on === true)} />
                    <Label htmlFor={cid} className="min-w-0 font-normal leading-snug"><span className="block font-medium text-foreground">{h.employer}</span><span className="block text-xs text-muted-foreground">{["Employer", h.role, spanLabel(h.started_on, h.ended_on)].filter(Boolean).join(" · ")}</span></Label>
                  </li>
                ); })}
                {career.memberships.map((m) => { const cid = `cv-m-${m.id}`; return (
                  <li key={m.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 py-2.5">
                    <Checkbox id={cid} className="mt-0.5" checked={choices.memberships[m.id] === true} onCheckedChange={(on) => tick("memberships", m.id, on === true)} />
                    <Label htmlFor={cid} className="min-w-0 font-normal leading-snug"><span className="block font-medium text-foreground">{m.body}</span><span className="block text-xs text-muted-foreground">{["Membership", m.grade, m.postnominals].filter(Boolean).join(" · ")}</span></Label>
                  </li>
                ); })}
              </ul>
            </section>
          ) : null}

          <section className={`${CARD} space-y-3`} aria-labelledby="cv-training">
            <h3 id="cv-training" className={H3}>Training And Qualifications</h3>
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
              <Button type="button" variant="outline" size="sm" onClick={() => setChoices(defaultChoices(source, career))}><RotateCcw className="size-4" aria-hidden /> Start Again</Button>
              <Button type="button" size="sm" disabled={busy} onClick={() => void download()}><Download className="size-4" aria-hidden /> {busy ? "Preparing…" : "Download PDF"}</Button>
            </div>
          </div>
          {cvIsEmpty(cv) ? <p role="status" className={HINT}>Nothing is selected or written yet, so the CV would show only the name and role.</p> : null}
          <article aria-label="CV preview" className="overflow-hidden rounded-md border border-border bg-card shadow-card">
            <div className="h-2" style={{ backgroundColor: brand.colour }} aria-hidden />
            <div className="space-y-5 p-6 sm:p-8">
              <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
                <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
                  {cv.photo ? <ProfilePhoto tenantId={v.tenantId} employeeId={v.employee.id} path={photoPath} name={v.employee.full_name} className="size-16 rounded-none" /> : <span aria-hidden />}
                  <div className="min-w-0">
                    <p className="break-words font-display text-2xl font-semibold text-foreground">{cv.name || "Name not set"}{cv.postnominals ? ` ${cv.postnominals}` : ""}</p>
                    {cv.role ? <p className="break-words text-sm font-medium" style={{ color: brand.colour }}>{cv.role}</p> : null}
                    {cv.years ? <p className="text-xs text-muted-foreground">{cv.years}</p> : null}
                  </div>
                </div>
                <p className="max-w-[9rem] text-right text-xs font-semibold" style={{ color: brand.colour }}>{brand.businessName}</p>
              </header>
              {cv.summary ? <PreviewBlock title="Profile" colour={brand.colour}><p className="whitespace-pre-wrap break-words text-sm text-foreground">{cv.summary}</p></PreviewBlock> : null}
              {cv.skills.length ? (
                <PreviewBlock title="Skills And Competencies" colour={brand.colour}>
                  <dl className="space-y-1.5 text-sm">{cv.skills.map((g) => <div key={g.group}><dt className="font-semibold text-foreground">{g.group}</dt><dd className="break-words text-foreground">{g.items.join(" · ")}</dd></div>)}</dl>
                </PreviewBlock>
              ) : null}
              {cv.experience.length ? (
                <PreviewBlock title="Project Experience" colour={brand.colour}>
                  <ul className="space-y-3">
                    {cv.experience.map((e, i) => (
                      <li key={i}>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                          <p className="break-words text-sm font-semibold text-foreground">{e.title}</p>
                          <p className="shrink-0 text-xs text-muted-foreground">{e.period}</p>
                        </div>
                        {e.client ? <p className="text-xs text-muted-foreground">{e.client}</p> : null}
                        {e.meta ? <p className="break-words text-xs text-muted-foreground">{e.meta}</p> : null}
                        {e.bullets.length ? <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-foreground">{e.bullets.map((b, j) => <li key={j} className="break-words">{b}</li>)}</ul> : null}
                      </li>
                    ))}
                  </ul>
                </PreviewBlock>
              ) : null}
              {cv.employment.length ? (
                <PreviewBlock title="Employment History" colour={brand.colour}>
                  <ul className="space-y-2">{cv.employment.map((e, i) => (
                    <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                      <div className="min-w-0"><p className="break-words text-sm font-semibold text-foreground">{e.title}</p>{e.detail ? <p className="text-xs text-muted-foreground">{e.detail}</p> : null}</div>
                      <p className="shrink-0 text-xs text-muted-foreground">{e.period}</p>
                    </li>))}</ul>
                </PreviewBlock>
              ) : null}
              {cv.memberships.length ? (
                <PreviewBlock title="Professional Memberships" colour={brand.colour}>
                  <ul className="space-y-1.5">{cv.memberships.map((m, i) => <li key={i}><p className="break-words text-sm font-semibold text-foreground">{m.title}</p>{m.detail ? <p className="text-xs text-muted-foreground">{m.detail}</p> : null}</li>)}</ul>
                </PreviewBlock>
              ) : null}
              {cv.training.length ? (
                <PreviewBlock title="Training And Qualifications" colour={brand.colour}>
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
