import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, Circle, ImagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  careerQuery, photoQuery, removeCareerItem, removePhoto, saveCareerItem, saveCareerProfile, savePhoto, type CareerState, type CareerTable,
} from "@/lib/career-data";
import {
  CAREER_LIMITS, completion, CONTRACT_TYPES, experienceList, levelLabel, pathwayView, SKILL_CATEGORY_LABEL, SKILL_LEVELS, skillKey, skillProblem, SOFTWARE_SUGGESTIONS, sortSkills, spanLabel, valueLabel,
  type ExperienceItem, type Skill, type SkillCategory,
} from "@/lib/domain/career";
import { formatDateGB } from "@/lib/domain/dates";
import type { SpaceSection } from "@/lib/domain/my-space";
import { CARD, Empty, HINT, Load, useSpaceWrite, type Viewer } from "./shared";

const SELECT = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
const PILL = "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold";

export function NotSwitchedOn({ what }: { what: string }) {
  return (
    <div role="status" className="max-w-2xl rounded-lg border border-dashed border-border bg-card p-5 text-sm text-muted-foreground">
      <p className="font-display text-lg font-bold text-foreground">{what} Isn't Switched On Yet</p>
      <p className="mt-1">It needs a database update that is waiting for approval, so nothing can be saved here yet. Everything else is unaffected.</p>
    </div>
  );
}

/** One person's professional profile: compact sections that open one at a time, each saved on its own. */
export function CareerSection({ v, onSelect }: { v: Viewer; onSelect: (s: SpaceSection) => void }) {
  const q = useQuery(careerQuery(v.tenantId, v.employee.id));
  return <Load q={q} what="The professional profile">{(c) => (c.available ? <CareerBody v={v} c={c} onSelect={onSelect} /> : <NotSwitchedOn what="The Professional Profile" />)}</Load>;
}

function Panel({ title, status, done, children }: { title: string; status: string; done?: boolean | undefined; children: ReactNode }) {
  return (
    <details className={`${CARD} group`}>
      <summary className="grid cursor-pointer list-none grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {done === undefined ? <span className="size-5" aria-hidden /> : done ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : <Circle className="size-5 text-muted-foreground" aria-hidden />}
        <span className="min-w-0">
          <span className="block font-display text-lg font-bold text-foreground">{title}</span>
          <span className="block truncate text-sm text-muted-foreground">{status}</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-primary transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-4 space-y-3 border-t border-border pt-4">{children}</div>
    </details>
  );
}

type FieldDef = { name: string; label: string; type?: "text" | "date" | "number" | "area" | "choice"; required?: boolean; max?: number; list?: readonly string[]; choices?: readonly (readonly [string, string])[]; wide?: boolean; hint?: string; placeholder?: string };
type Values = Record<string, string>;

/** A small add/edit form. It only gathers what was typed; the caller decides what is saved. */
function ItemForm({ idp, label, fields, initial, pending, submit, onSubmit, onCancel, children }: { idp: string; label: string; fields: FieldDef[]; initial: Values; pending: boolean; submit: string; onSubmit: (v: Values) => void; onCancel: () => void; children?: ReactNode }) {
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    onSubmit(Object.fromEntries(fields.map((x) => [x.name, String(f.get(x.name) ?? "").trim()])));
  };
  return (
    <form onSubmit={send} aria-label={label} className="space-y-3 rounded-md border border-border bg-muted/30 p-4">
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((x) => { const id = `${idp}-${x.name}`; return (
          <div key={x.name} className={`min-w-0 space-y-1.5 ${x.wide ? "sm:col-span-2" : ""}`}>
            <Label htmlFor={id}>{x.label}</Label>
            {x.type === "area" ? <Textarea id={id} name={x.name} rows={4} maxLength={x.max} defaultValue={initial[x.name] ?? ""} placeholder={x.placeholder} />
              : x.type === "choice" ? <select id={id} name={x.name} defaultValue={initial[x.name] ?? ""} className={SELECT}>{(x.choices ?? []).map(([val, text]) => <option key={val} value={val}>{text}</option>)}</select>
              : <Input id={id} name={x.name} type={x.type === "number" ? "number" : x.type === "date" ? "date" : "text"} required={x.required} maxLength={x.max} min={x.type === "number" ? 0 : undefined} step={x.type === "number" ? "any" : undefined}
                  inputMode={x.type === "number" ? "decimal" : undefined} list={x.list ? `${id}-list` : undefined} defaultValue={initial[x.name] ?? ""} placeholder={x.placeholder} autoComplete="off" />}
            {x.list ? <datalist id={`${id}-list`}>{x.list.map((o) => <option key={o} value={o} />)}</datalist> : null}
            {x.hint ? <p className={HINT}>{x.hint}</p> : null}
          </div>
        ); })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : submit}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function RowActions({ name, onEdit, onRemove, busy, removeLabel }: { name: string; onEdit: () => void; onRemove?: (() => void) | undefined; busy: boolean; removeLabel?: string }) {
  return (
    <span className="flex shrink-0 gap-1">
      <Button type="button" variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${name}`}><Pencil className="size-4" aria-hidden /> Edit</Button>
      {onRemove ? <Button type="button" variant="ghost" size="sm" disabled={busy} aria-label={`${removeLabel ?? "Remove"} ${name}`} onClick={() => window.confirm(`${removeLabel ?? "Remove"} ${name}? This can't be undone.`) && onRemove()}><Trash2 className="size-4" aria-hidden /> {removeLabel ?? "Remove"}</Button> : null}
    </span>
  );
}

const dateOrNull = (s: string | undefined) => s || null;
const years = (s: string | undefined): number | null => { if (!s) return null; const n = Number(s); if (!Number.isInteger(n) || n < 0 || n > 70) throw new Error("Years of experience must be a whole number from 0 to 70."); return n; };
const money = (s: string | undefined): number | null => { if (!s) return null; const n = Number(s.replace(/[£,\s]/g, "")); if (!Number.isFinite(n) || n < 0) throw new Error("Enter the project value in pounds, such as 25000000, or leave it empty."); return Math.round(n * 100) / 100; };
const ordered = (from: string | null, to: string | null) => { if (from && to && to < from) throw new Error("The end date can't be before the start date."); };

function CareerBody({ v, c, onSelect }: { v: Viewer; c: CareerState; onSelect: (s: SpaceSection) => void }) {
  const who = { tenantId: v.tenantId, employeeId: v.employee.id };
  const done = completion(c);
  const [editing, setEditing] = useState<string | null>(null);   // "<panel>:<id or new>"
  const close = () => setEditing(null);
  const item = useSpaceWrite(v, async (a: { table: CareerTable; row: () => Record<string, unknown>; existing?: { id: string; version: number } | undefined }) => saveCareerItem(who, a.table, a.row(), a.existing), "Saved.", close);
  const remove = useSpaceWrite(v, async (a: { table: CareerTable; id: string }) => removeCareerItem(who, a.table, a.id), "Removed.", close);
  const your = v.isSelf ? "your" : `${v.employee.full_name}'s`;
  const mark = (key: string) => done.parts.find((p) => p.key === key)?.done;

  return (
    <div className="space-y-4">
      <section aria-label="Profile completion" className={`${CARD} grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center`}>
        <div className="min-w-0">
          <p className="text-sm text-foreground"><span className="font-semibold">{done.done} of {done.total} sections started.</span> <span className="text-muted-foreground">Everything is optional and saved as you go. It feeds {your} CV; only {v.isSelf ? "you" : "they"} and Owner/Admins can see it.</span></p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${done.done} of ${done.total} sections started`}><div className="h-full rounded-full bg-primary" style={{ width: `${(done.done / done.total) * 100}%` }} /></div>
        </div>
        <button type="button" onClick={() => onSelect("cv")} className="inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">Open The CV <ArrowRight className="size-4" aria-hidden /></button>
      </section>

      <ProfilePanel v={v} c={c} done={mark("profile")} />

      <Panel title="Employment History" done={mark("history")} status={c.history.length ? `${c.history.length} ${c.history.length === 1 ? "employer" : "employers"}` : "Nothing added yet"}>
        {c.history.length === 0 && editing !== "history:new" ? <Empty>No previous employers added yet.</Empty> : null}
        <ul className="divide-y divide-border">
          {c.history.map((h) => editing === `history:${h.id}` ? null : (
            <li key={h.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5 text-sm">
              <span className="min-w-0"><span className="block break-words font-medium text-foreground">{h.employer}</span><span className="block text-muted-foreground">{[h.role, spanLabel(h.started_on, h.ended_on)].filter(Boolean).join(" · ") || "No role or dates given"}</span></span>
              <RowActions name={h.employer} busy={remove.isPending} onEdit={() => setEditing(`history:${h.id}`)} onRemove={() => remove.mutate({ table: "employee_employment_history", id: h.id })} />
            </li>
          ))}
        </ul>
        {editing?.startsWith("history:") ? (() => { const h = c.history.find((x) => `history:${x.id}` === editing); return (
          <ItemForm key={editing} idp="eh" label={h ? `Edit ${h.employer}` : "Add employer"} submit={h ? "Save Employer" : "Add Employer"} pending={item.isPending} onCancel={close}
            initial={{ employer: h?.employer ?? "", role: h?.role ?? "", started_on: h?.started_on ?? "", ended_on: h?.ended_on ?? "" }}
            fields={[{ name: "employer", label: "Employer", required: true, max: CAREER_LIMITS.name }, { name: "role", label: "Role", max: CAREER_LIMITS.name }, { name: "started_on", label: "From", type: "date" }, { name: "ended_on", label: "To", type: "date", hint: "Leave empty if not known." }]}
            onSubmit={(f) => item.mutate({ table: "employee_employment_history", existing: h, row: () => { ordered(dateOrNull(f["started_on"]), dateOrNull(f["ended_on"])); return { employer: f["employer"], role: f["role"], started_on: dateOrNull(f["started_on"]), ended_on: dateOrNull(f["ended_on"]) }; } })} />
        ); })() : <Button type="button" variant="outline" size="sm" onClick={() => setEditing("history:new")}><Plus className="size-4" aria-hidden /> Add Employer</Button>}
      </Panel>

      <Panel title="Professional Memberships" done={mark("memberships")} status={c.memberships.length ? c.memberships.map((m) => m.postnominals || m.body).join(", ") : "Nothing added yet"}>
        {c.memberships.length === 0 && editing !== "member:new" ? <Empty>No professional memberships added yet.</Empty> : null}
        <ul className="divide-y divide-border">
          {c.memberships.map((m) => editing === `member:${m.id}` ? null : (
            <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-2.5 text-sm">
              <span className="min-w-0"><span className="block break-words font-medium text-foreground">{m.body}{m.postnominals ? ` (${m.postnominals})` : ""}</span>
                <span className="block text-muted-foreground">{[m.grade, m.renewal_on ? `${m.renewal_on < v.today ? "Renewal was due" : "Renews"} ${formatDateGB(m.renewal_on)}` : "No renewal date"].filter(Boolean).join(" · ")}</span></span>
              <RowActions name={m.body} busy={remove.isPending} onEdit={() => setEditing(`member:${m.id}`)} onRemove={() => remove.mutate({ table: "employee_memberships", id: m.id })} />
            </li>
          ))}
        </ul>
        {editing?.startsWith("member:") ? (() => { const m = c.memberships.find((x) => `member:${x.id}` === editing); return (
          <ItemForm key={editing} idp="pm" label={m ? `Edit ${m.body}` : "Add membership"} submit={m ? "Save Membership" : "Add Membership"} pending={item.isPending} onCancel={close}
            initial={{ body: m?.body ?? "", grade: m?.grade ?? "", postnominals: m?.postnominals ?? "", renewal_on: m?.renewal_on ?? "" }}
            fields={[{ name: "body", label: "Professional Body", required: true, max: CAREER_LIMITS.name }, { name: "grade", label: "Grade", max: CAREER_LIMITS.grade, placeholder: "e.g. Member, Fellow" },
              { name: "postnominals", label: "Postnominals", max: CAREER_LIMITS.postnominals, hint: "Letters after the name, exactly as awarded." }, { name: "renewal_on", label: "Renewal Date", type: "date" }]}
            onSubmit={(f) => item.mutate({ table: "employee_memberships", existing: m, row: () => ({ body: f["body"], grade: f["grade"], postnominals: f["postnominals"], renewal_on: dateOrNull(f["renewal_on"]) }) })} />
        ); })() : <Button type="button" variant="outline" size="sm" onClick={() => setEditing("member:new")}><Plus className="size-4" aria-hidden /> Add Membership</Button>}
      </Panel>

      <SkillsPanel v={v} c={c} done={mark("skills")} editing={editing} setEditing={setEditing} saving={item.isPending} removing={remove.isPending}
        onSave={(row, existing) => item.mutate({ table: "employee_skills", existing, row })} onRemove={(id) => remove.mutate({ table: "employee_skills", id })} />

      <ExperiencePanel c={c} done={mark("experience")} editing={editing} setEditing={setEditing} saving={item.isPending} removing={remove.isPending}
        onSave={(row, existing) => item.mutate({ table: "employee_project_experience", existing, row })} onRemove={(id) => remove.mutate({ table: "employee_project_experience", id })} />

      <PathwayPanel v={v} c={c} />
    </div>
  );
}

// ============ Professional profile and private photo ============
/** The stored photo is already greyscale; the filter makes sure it is always shown that way. */
export function ProfilePhoto({ tenantId, employeeId, path, name, className }: { tenantId: string; employeeId: string; path: string | null; name: string; className?: string }) {
  const q = useQuery(photoQuery(tenantId, employeeId, path));
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data) { setUrl(null); return; }
    const u = URL.createObjectURL(q.data);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [q.data]);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return url ? <img src={url} alt={`Photo of ${name}, shown in black and white`} width={96} height={96} className={`rounded-full object-cover grayscale ${className ?? "size-24"}`} />
    : <span aria-hidden className={`grid place-items-center rounded-full border-2 border-dashed border-border font-display text-xl font-bold text-muted-foreground ${className ?? "size-24"}`}>{initials}</span>;
}

function ProfilePanel({ v, c, done }: { v: Viewer; c: CareerState; done: boolean | undefined }) {
  const who = { tenantId: v.tenantId, employeeId: v.employee.id };
  const p = c.profile;
  const file = useRef<HTMLInputElement>(null);
  const save = useSpaceWrite(v, async (f: Values) => saveCareerProfile(who, p?.version ?? null, { professional_title: f["professional_title"] ?? "", summary: f["summary"] ?? "", years_experience: years(f["years_experience"]) }), "Professional profile saved.");
  const upload = useSpaceWrite(v, async (picture: File) => savePhoto(who, p, picture), "Photo saved in black and white.");
  const clear = useSpaceWrite(v, async () => { if (p) await removePhoto(who, p); }, "Photo removed.");
  return (
    <Panel title="Professional Profile" done={done} status={p && (p.professional_title || p.summary || p.years_experience !== null) ? [p.professional_title, p.years_experience !== null ? `${p.years_experience} ${p.years_experience === 1 ? "year" : "years"}' experience` : ""].filter(Boolean).join(" · ") || "Summary written" : "Nothing added yet"}>
      <div className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
        <ProfilePhoto tenantId={v.tenantId} employeeId={v.employee.id} path={p?.photo_path ?? null} name={v.employee.full_name} />
        <div className="min-w-0 space-y-2">
          <p className="text-sm font-semibold text-foreground">Photo (Optional)</p>
          <p className={HINT}>Private: only {v.isSelf ? "you" : "the person"} and Owner/Admins can see it. It is converted to black and white before it is stored, and you can leave it off the CV.</p>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose a photo" onChange={(e) => { const picked = e.target.files?.[0]; e.target.value = ""; if (picked) upload.mutate(picked); }} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={upload.isPending} onClick={() => file.current?.click()}><ImagePlus className="size-4" aria-hidden /> {upload.isPending ? "Saving…" : p?.photo_path ? "Replace Photo" : "Upload Photo"}</Button>
            {p?.photo_path ? <Button type="button" variant="ghost" size="sm" disabled={clear.isPending} onClick={() => window.confirm("Remove the photo? This can't be undone.") && clear.mutate()}><Trash2 className="size-4" aria-hidden /> Remove Photo</Button> : null}
          </div>
        </div>
      </div>
      <form key={p?.version ?? 0} aria-label="Professional profile" className="space-y-3" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save.mutate(Object.fromEntries(["professional_title", "years_experience", "summary"].map((k) => [k, String(f.get(k) ?? "").trim()]))); }}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <div className="space-y-1.5"><Label htmlFor="cp-title">Job Title</Label><Input id="cp-title" name="professional_title" maxLength={CAREER_LIMITS.title} defaultValue={p?.professional_title ?? ""} placeholder={v.employee.job_title || "e.g. Senior Planner"} /><p className={HINT}>Used on the CV. The directory job title in People is not changed.</p></div>
          <div className="space-y-1.5"><Label htmlFor="cp-years">Years Of Experience</Label><Input id="cp-years" name="years_experience" type="number" min={0} max={70} step={1} inputMode="numeric" defaultValue={p?.years_experience ?? ""} /></div>
        </div>
        <div className="space-y-1.5"><Label htmlFor="cp-summary">Professional Summary</Label><Textarea id="cp-summary" name="summary" rows={5} maxLength={CAREER_LIMITS.summary} defaultValue={p?.summary ?? ""} /><p className={HINT}>Up to {CAREER_LIMITS.summary} characters.</p></div>
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save Profile"}</Button>
      </form>
    </Panel>
  );
}

// ============ Skills & Competencies ============
type SaveFn = (row: () => Record<string, unknown>, existing?: { id: string; version: number }) => void;
interface ListProps { done: boolean | undefined; editing: string | null; setEditing: (v: string | null) => void; saving: boolean; removing: boolean; onSave: SaveFn; onRemove: (id: string) => void }
const LEVEL_CHOICES: readonly (readonly [string, string])[] = [["", "Not Rated Yet"], ...SKILL_LEVELS.map((l) => [String(l.level), `${l.level} ${l.label}`] as const)];

export function LevelPill({ level }: { level: number | null }) {
  return level === null ? <span className={`${PILL} border border-dashed border-border text-muted-foreground`}>Not rated</span> : <span className={`${PILL} bg-success-surface text-success`}>{levelLabel(level)}</span>;
}

function SkillsPanel({ v, c, done, editing, setEditing, saving, removing, onSave, onRemove }: ListProps & { v: Viewer; c: CareerState }) {
  const [find, setFind] = useState("");
  const [preset, setPreset] = useState<{ name: string; category: SkillCategory }>({ name: "", category: "software" });
  const skills = sortSkills(c.skills);
  const shown = skills.filter((s) => !find.trim() || skillKey(s.name).includes(skillKey(find)));
  const unused = SOFTWARE_SUGGESTIONS.filter((n) => !c.skills.some((s) => skillKey(s.name) === skillKey(n)));
  const rated = c.skills.filter((s) => s.level !== null).length;
  const open = (s: Skill | null, name = "", category: SkillCategory = "software") => { setPreset({ name, category }); setEditing(`skill:${s?.id ?? "new"}`); };
  const current = c.skills.find((x) => `skill:${x.id}` === editing);
  return (
    <Panel title="Skills & Competencies" done={done} status={c.skills.length ? `${c.skills.length} listed · ${rated} rated` : "Nothing added yet"}>
      <p className={HINT}>Levels: {SKILL_LEVELS.map((l) => `${l.level} ${l.label}`).join(" · ")}. Ratings {v.isSelf ? "you give are shown as self-rated" : "given here are shown as rated by an Owner/Admin"}; they also appear in the Training &amp; Competence matrix. A rating is not a check of competence.</p>
      {c.skills.length > 4 ? <div className="max-w-sm space-y-1.5"><Label htmlFor="sk-find">Search Skills</Label><Input id="sk-find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search by name" /></div> : null}
      {c.skills.length === 0 && !editing?.startsWith("skill:") ? <Empty>No skills listed yet. Add software or professional skills and rate each from 1 to 5.</Empty> : shown.length === 0 && c.skills.length ? <p className="text-sm text-muted-foreground">No listed skill matches “{find}”.</p> : null}
      {(["software", "professional"] as const).map((cat) => { const list = shown.filter((s) => s.category === cat && `skill:${s.id}` !== editing); return list.length ? (
        <div key={cat}>
          <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{SKILL_CATEGORY_LABEL[cat]}</h4>
          <ul className="divide-y divide-border">
            {list.map((s) => (
              <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="min-w-0"><span className="block break-words font-medium text-foreground">{s.name}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5"><LevelPill level={s.level} />{s.level !== null ? <span className="text-xs text-muted-foreground">{s.rated_by === "self" ? "Self-rated" : "Rated by Owner/Admin"}</span> : null}</span></span>
                <RowActions name={s.name} busy={removing} onEdit={() => open(s)} onRemove={() => onRemove(s.id)} />
              </li>
            ))}
          </ul>
        </div>
      ) : null; })}
      {editing?.startsWith("skill:") ? (
        <ItemForm key={`${editing}:${preset.name}`} idp="sk" label={current ? `Edit ${current.name}` : "Add skill"} submit={current ? "Save Skill" : "Add Skill"} pending={saving} onCancel={() => setEditing(null)}
          initial={{ category: current?.category ?? preset.category, name: current?.name ?? preset.name, level: current?.level ? String(current.level) : "" }}
          fields={[{ name: "name", label: "Skill", required: true, max: CAREER_LIMITS.skill, list: SOFTWARE_SUGGESTIONS, hint: "Choose a suggestion or type your own." },
            { name: "category", label: "Type", type: "choice", choices: [["software", "Software"], ["professional", "Professional"]] }, { name: "level", label: "Proficiency", type: "choice", choices: LEVEL_CHOICES }]}
          onSubmit={(f) => onSave(() => { const problem = skillProblem(f["name"] ?? "", c.skills, current?.id); if (problem) throw new Error(problem); return { name: (f["name"] ?? "").replace(/\s+/g, " "), category: f["category"] === "professional" ? "professional" : "software", level: f["level"] ? Number(f["level"]) : null }; }, current)} />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => open(null, find.trim(), "software")}><Plus className="size-4" aria-hidden /> Add Software Skill</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => open(null, "", "professional")}><Plus className="size-4" aria-hidden /> Add Professional Skill</Button>
          </div>
          {unused.length ? <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><span>Quick add:</span>{unused.map((n) => <button key={n} type="button" onClick={() => open(null, n, "software")} className="rounded-full border border-border bg-card px-2.5 py-0.5 font-semibold text-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{n}</button>)}</p> : null}
        </div>
      )}
    </Panel>
  );
}

// ============ Project experience ============
function ExperiencePanel({ c, done, editing, setEditing, saving, removing, onSave, onRemove }: ListProps & { c: CareerState }) {
  const list = experienceList(c.linked, c.experience);
  const linked = list.filter((x) => x.linked && !x.unavailable).length;
  const current = list.find((x) => `xp:${x.key}` === editing) ?? null;
  const isNew = editing === "xp:new";
  const form = (x: ExperienceItem | null) => {
    const link = x?.linked ? c.linked.find((p) => p.project_id === x.projectId) : undefined;
    const r = x?.row ?? null;
    return (
      <ItemForm key={editing} idp="xp" label={x ? `Edit ${x.name || "project experience"}` : "Add project experience"} submit={x?.linked && !r ? "Save My Contribution" : x ? "Save Experience" : "Add Experience"} pending={saving} onCancel={() => setEditing(null)}
        initial={{ name: r?.name ?? "", client: r?.client ?? "", value_gbp: r?.value_gbp !== null && r?.value_gbp !== undefined ? String(r.value_gbp) : "", sector: r?.sector ?? "", contract_type: r?.contract_type ?? "", role: r?.role ?? "",
          started_on: r?.started_on ?? "", ended_on: r?.ended_on ?? "", responsibilities: r?.responsibilities ?? "" }}
        fields={[
          ...(x?.linked ? [] : [{ name: "name", label: "Project Name", required: true, max: CAREER_LIMITS.name }, { name: "client", label: "Client", max: CAREER_LIMITS.name }] satisfies FieldDef[]),
          { name: "role", label: "Your Role", max: CAREER_LIMITS.name, placeholder: "e.g. Lead Planner" },
          { name: "contract_type", label: "Contract Type", max: 120, list: CONTRACT_TYPES, placeholder: link?.contract_form || "e.g. NEC4 ECC Option B", hint: link?.contract_form ? `The project records ${link.contract_form}. Leave empty to use that.` : "Choose a suggestion or type your own, such as a JCT form." },
          { name: "sector", label: "Sector", max: 120, placeholder: link?.sector || "e.g. Rail", ...(link?.sector ? { hint: `The project records ${link.sector}. Leave empty to use that.` } : {}) },
          { name: "value_gbp", label: "Project Value (£)", type: "number", hint: x?.linked ? "Never filled in from the project's commercial records." : "Whole project value, if you know it." },
          { name: "started_on", label: "From", type: "date", ...(link?.first_on ? { hint: `Leave empty to use ${formatDateGB(link.first_on)} from the project.` } : {}) },
          { name: "ended_on", label: "To", type: "date", hint: "Leave empty if still ongoing or not known." },
          { name: "responsibilities", label: "Responsibilities And Achievements", type: "area", max: CAREER_LIMITS.responsibilities, wide: true, placeholder: "What you actually did. One point per line works well on the CV." },
        ]}
        onSubmit={(f) => onSave(() => {
          const from = dateOrNull(f["started_on"]), to = dateOrNull(f["ended_on"]); ordered(from, to);
          const row = { role: f["role"], contract_type: f["contract_type"], sector: f["sector"], value_gbp: money(f["value_gbp"]), started_on: from, ended_on: to, responsibilities: f["responsibilities"] };
          return x?.linked ? (r ? row : { ...row, project_id: x.projectId }) : { ...row, name: f["name"], client: f["client"] };
        }, r ? { id: r.id, version: r.version } : undefined)}>
        {x?.linked ? <p className="text-sm text-foreground"><span className="font-semibold">{x.name}</span>{x.client ? ` · ${x.client}` : ""}<span className="block text-xs text-muted-foreground">Linked ERC project. Its name and client come from the project and aren't changed here; what you add is yours alone.</span></p> : null}
      </ItemForm>
    );
  };
  return (
    <Panel title="Project Experience" done={done} status={list.length ? `${list.length} ${list.length === 1 ? "project" : "projects"}${linked ? ` · ${linked} linked to ERC ${linked === 1 ? "project" : "projects"}` : ""}` : "Nothing added yet"}>
      <p className={HINT}>ERC projects you are on are listed automatically, once each. Add your own role and achievements to them, and add earlier projects by hand.</p>
      {list.length === 0 && !isNew ? <Empty>No project experience yet. Linked ERC projects appear here once you are on a project that has started.</Empty> : null}
      <ul className="divide-y divide-border">
        {list.map((x) => `xp:${x.key}` === editing ? <li key={x.key} className="py-3">{form(x)}</li> : (
          <li key={x.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-3 text-sm">
            <span className="min-w-0 space-y-0.5">
              <span className="flex flex-wrap items-center gap-2"><span className="break-words font-medium text-foreground">{x.unavailable ? "A Linked Project No Longer Listed For You" : x.name}</span>
                {x.linked ? <span className={`${PILL} bg-chip-blue text-chip-fg`}>ERC Project{x.reference ? ` · ${x.reference}` : ""}</span> : null}</span>
              <span className="block text-muted-foreground">{[x.client, x.role, spanLabel(x.started_on, x.ended_on, x.ongoing)].filter(Boolean).join(" · ") || "No role or dates given"}</span>
              <span className="block text-muted-foreground">{[x.sector, x.contract_type ? `Contract: ${x.contract_type}` : "Contract type not given", valueLabel(x.value_gbp)].filter(Boolean).join(" · ")}</span>
              {x.responsibilities ? <span className="block whitespace-pre-wrap break-words text-foreground">{x.responsibilities}</span> : x.linked && !x.row ? <span className="block text-xs text-muted-foreground">Your contribution hasn't been added yet.</span> : null}
            </span>
            {x.unavailable ? <RowActions name="this entry" busy={removing} onEdit={() => setEditing(`xp:${x.key}`)} onRemove={() => onRemove(x.row!.id)} />
              : <RowActions name={x.name} busy={removing} onEdit={() => setEditing(`xp:${x.key}`)} onRemove={x.row ? () => onRemove(x.row!.id) : undefined} {...(x.linked ? { removeLabel: "Clear My Additions To" } : {})} />}
          </li>
        ))}
      </ul>
      {isNew ? form(null) : !current ? <Button type="button" variant="outline" size="sm" onClick={() => setEditing("xp:new")}><Plus className="size-4" aria-hidden /> Add Earlier Project</Button> : null}
    </Panel>
  );
}

// ============ Development Pathway (read-only here; levels are set by Owner/Admins in Settings) ============
function PathwayPanel({ v, c }: { v: Viewer; c: CareerState }) {
  const p = pathwayView(c.levels, c.levelId);
  const Level = ({ heading, name, role, duties }: { heading: string; name: string; role: string; duties: string }) => (
    <section className="rounded-md border border-border p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">{heading}</p>
      <p className="mt-1 font-display text-lg font-bold text-foreground">{name}</p>
      <h4 className="mt-3 text-sm font-semibold text-foreground">Role</h4>
      <p className="whitespace-pre-wrap break-words text-sm text-foreground">{role || <span className="text-muted-foreground">Not written yet.</span>}</p>
      <h4 className="mt-3 text-sm font-semibold text-foreground">Responsibilities</h4>
      <p className="whitespace-pre-wrap break-words text-sm text-foreground">{duties || <span className="text-muted-foreground">Not written yet.</span>}</p>
    </section>
  );
  return (
    <Panel title="Development Pathway" status={p.state === "assigned" ? `${p.current!.name} · level ${p.step} of ${p.of}` : p.state === "none_defined" ? "No levels defined yet" : "No level assigned yet"}>
      {p.state === "none_defined" ? <Empty>This business hasn't defined its pathway levels yet. An Owner/Admin sets them up in Settings.</Empty>
        : p.state !== "assigned" ? <Empty>{v.isSelf ? "You haven't" : `${v.employee.full_name} hasn't`} been assigned a level yet. No level is assumed.</Empty> : (
          <div className="grid gap-4 md:grid-cols-2">
            <Level heading="Current Level" name={p.current!.name} role={p.current!.role_summary} duties={p.current!.responsibilities} />
            {p.next ? <Level heading="Next Level" name={p.next.name} role={p.next.role_summary} duties={p.next.responsibilities} />
              : <section className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground"><p className="text-xs font-semibold uppercase tracking-[0.08em]">Next Level</p><p className="mt-1">This is the highest level defined at the moment.</p></section>}
          </div>
        )}
      <p className={HINT}>Levels are defined and assigned by Owner/Admins. Moving level is always a decision made in conversation, never automatic, and it doesn't change what anyone can see or do in the OS.</p>
      {v.isAdmin ? <p><Link to="/t/$tenantId/settings/pathway" params={{ tenantId: v.tenantId }} className="inline-flex items-center gap-1 rounded font-display text-sm font-semibold text-primary underline-offset-4 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring">Manage Levels In Settings <ArrowRight className="size-4" aria-hidden /></Link></p> : null}
    </Panel>
  );
}
