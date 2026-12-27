import { useQuery } from "@tanstack/react-query";
import { skillsMatrixQuery } from "@/lib/career-data";
import { buildSkillsGrid, levelLabel, SKILL_CATEGORY_LABEL, skillCellAt, skillCellText, SKILL_LEVELS, type SkillCell } from "@/lib/domain/career";

const has = (text: string, q: string | undefined) => { const n = (q ?? "").trim().toLowerCase(); return !n || text.toLowerCase().includes(n); };

/** A saved rating as its own kind of pill, never an expiry colour: rated, listed without a rating, or not listed. */
function Rating({ c }: { c: SkillCell }) {
  if (c.state === "none") return <span className="text-xs text-muted-foreground">Not listed</span>;
  if (c.state === "unrated") return <span className="inline-flex whitespace-nowrap rounded-full border border-dashed border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground">Not rated</span>;
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
        <span aria-hidden className="flex gap-0.5">{SKILL_LEVELS.map((l) => <span key={l.level} className={`size-1.5 rounded-full ${l.level <= (c.level ?? 0) ? "bg-primary" : "bg-border"}`} />)}</span>{levelLabel(c.level)}
      </span>
      <span className="text-xs text-muted-foreground">{c.self ? "Self-rated" : "Rated by Owner/Admin"}</span>
    </span>
  );
}

/**
 * Proficiencies from the same ratings people save in their Professional Profile, for the same people the training
 * matrix covers. Kept apart from the expiry states above: a rating is somebody's judgement, not a dated record.
 */
export function SkillsMatrix({ tenantId, person, skill }: { tenantId: string; person?: string | undefined; skill?: string | undefined }) {
  const q = useQuery(skillsMatrixQuery(tenantId));
  if (q.error) return <p role="alert" className="rounded-lg border border-border bg-card p-5 text-sm text-destructive">Skills and proficiency didn't load. Nothing has been changed.</p>;
  if (!q.data || q.data.scope === "none" && q.data.available) return null;
  const head = <h2 id="sm-grid" className="font-display text-lg font-bold text-foreground">Skills And Proficiency</h2>;
  if (!q.data.available) {
    return <section aria-labelledby="sm-grid" className="space-y-2">{head}<p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">Skill ratings aren't switched on yet. They need a database update that is waiting for approval; the training records above are unaffected.</p></section>;
  }
  const whole = buildSkillsGrid(q.data);
  const columns = whole.columns.filter((c) => has(c.name, skill));
  const rows = whole.rows.filter((r) => has(r.person.full_name, person));
  return (
    <section aria-labelledby="sm-grid" className="space-y-3">
      {head}
      <p className="text-sm text-muted-foreground">Software and professional skills as rated in each person's Professional Profile: {SKILL_LEVELS.map((l) => `${l.level} ${l.label}`).join(", ")}. Separate from the expiry states above.</p>
      {whole.columns.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">Nobody here has listed a skill yet. Ratings appear once people add them under Professional Profile in My Space.</p>
        : rows.length === 0 || columns.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-sm text-muted-foreground">No skill or person matches this search.</p> : (
          <>
            <div className="hidden max-h-[70vh] overflow-auto rounded-lg border border-border bg-card shadow-card md:block">
              <table className="w-max min-w-full border-separate border-spacing-0 text-sm" aria-label="Skills and proficiency matrix">
                <thead>
                  <tr>
                    <th scope="col" className="sticky left-0 top-0 z-20 min-w-48 border-b border-r border-border bg-card px-3 py-2 text-left font-display font-semibold text-foreground">Person</th>
                    {columns.map((c) => <th key={c.key} scope="col" className="sticky top-0 z-10 w-40 min-w-40 max-w-40 border-b border-border bg-card px-3 py-2 text-left align-bottom font-display font-semibold text-foreground">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{SKILL_CATEGORY_LABEL[c.category]}</span><span className="line-clamp-2 break-words" title={c.name}>{c.name}</span></th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.person.id}>
                      <th scope="row" className="sticky left-0 z-10 border-b border-r border-border bg-card px-3 py-2 text-left align-top font-normal">
                        <span className="block font-medium text-foreground">{r.person.full_name}</span>{r.person.job_title ? <span className="block text-xs text-muted-foreground">{r.person.job_title}</span> : null}
                      </th>
                      {columns.map((c) => { const x = skillCellAt(r, c.key); return <td key={c.key} className="border-b border-border px-3 py-2 align-top" title={skillCellText(x)}><Rating c={x} /></td>; })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-3 md:hidden" aria-label="Skills and proficiency by person">
              {rows.map((r) => {
                const listed = columns.map((c) => ({ c, x: skillCellAt(r, c.key) })).filter(({ x }) => x.state !== "none");
                return (
                  <li key={r.person.id} className="rounded-lg border border-border bg-card p-4 shadow-card">
                    <p className="truncate font-display text-base font-bold text-foreground">{r.person.full_name}</p>
                    {listed.length ? (
                      <ul className="mt-2 divide-y divide-border">
                        {listed.map(({ c, x }) => (
                          <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2 text-sm">
                            <span className="min-w-0"><span className="block break-words font-medium text-foreground">{c.name}</span><span className="block text-xs text-muted-foreground">{SKILL_CATEGORY_LABEL[c.category]}</span></span>
                            <Rating c={x} />
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-1 text-sm text-muted-foreground">No skills listed{skill?.trim() ? " for this search" : ""}.</p>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      <p className="text-xs text-muted-foreground">A rating is the person's own view unless marked “Rated by Owner/Admin”; it is not a check of competence. “Not rated” means the skill is listed without a level, and “Not listed” only means the person hasn't added it.</p>
    </section>
  );
}
