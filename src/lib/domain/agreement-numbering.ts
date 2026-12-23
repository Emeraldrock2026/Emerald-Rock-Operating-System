import type { AgreementClause } from "./commission-schedule";

/**
 * Checks on the clause numbers of a stored agreement text, and a renumbering a director can apply to a draft correction.
 * These read numbers and references only: they never decide which number is right, never change wording and are not legal advice.
 */
export interface Section { index: number; no: number; heading: string }
export interface CrossRef {
  index: number;
  /** The clause that makes the reference, and the section it sits in. */
  from: string; fromSection: string;
  cited: string;
  /** What the cited number points to in this text, or null when no clause has that number. */
  target: { section: string; excerpt: string } | null;
  issue: "missing" | "self_mismatch" | null;
}
export interface NumberingFindings {
  sections: Section[];
  /** Whole section numbers that are skipped, for example 10 between 9 and 11. */
  gaps: number[];
  /** Sections whose number differs from their position in the list. */
  shifted: { heading: string; now: number; would: number }[];
  duplicates: string[];
  crossRefs: CrossRef[];
}

const SECTION_NO = /^\d+$/;
const NUMBERED = /^\d+(\.\d+)*$/;
const CITE = /\b(this\s+)?(?:sub[- ]?)?clauses?\s+(\d+(?:\.\d+)*(?:\s*(?:,|and|or)\s*\d+(?:\.\d+)*)*)/gi;
const excerpt = (text: string) => (text.length > 70 ? `${text.slice(0, 70).trimEnd()}…` : text);

export function sections(clauses: readonly AgreementClause[]): Section[] {
  return clauses.flatMap((c, index) => (c.level === 0 && SECTION_NO.test(c.ref) ? [{ index, no: Number(c.ref), heading: c.text }] : []));
}

export function numberingFindings(clauses: readonly AgreementClause[]): NumberingFindings {
  const secs = sections(clauses);
  const present = new Set(secs.map((s) => s.no));
  const max = secs.reduce((m, s) => Math.max(m, s.no), 0);
  const gaps: number[] = [];
  for (let n = 1; n < max; n++) if (!present.has(n)) gaps.push(n);
  const shifted = secs.flatMap((s, i) => (s.no === i + 1 ? [] : [{ heading: s.heading, now: s.no, would: i + 1 }]));
  const seen = new Map<string, number>();
  for (const c of clauses) if (c.ref) seen.set(c.ref, (seen.get(c.ref) ?? 0) + 1);
  const duplicates = [...seen].filter(([, n]) => n > 1).map(([r]) => r);
  const sectionOf = (index: number) => { let h = ""; for (const s of secs) { if (s.index <= index) h = s.heading; else break; } return h; };
  const crossRefs: CrossRef[] = [];
  clauses.forEach((c, index) => {
    for (const m of c.text.matchAll(CITE)) {
      const self = Boolean(m[1]);
      for (const cited of (m[2] ?? "").match(/\d+(?:\.\d+)*/g) ?? []) {
        const ti = clauses.findIndex((x) => x.ref === cited);
        const t = ti === -1 ? null : clauses[ti]!;
        const target = t ? { section: sectionOf(ti), excerpt: excerpt(t.text) } : null;
        const issue = !target ? "missing" : self && c.ref !== cited && !c.ref.startsWith(`${cited}.`) ? "self_mismatch" : null;
        crossRefs.push({ index, from: c.ref, fromSection: sectionOf(index), cited, target, issue });
      }
    }
  });
  return { sections: secs, gaps, shifted, duplicates, crossRefs };
}

/**
 * The same text with its sections numbered 1, 2, 3… in order and each sub-clause following its section. References written inside the
 * wording are left exactly as they are, because only a person reading the signed document can say what each one should point to.
 */
export function closeGaps(clauses: readonly AgreementClause[]): { clauses: AgreementClause[]; changed: { heading: string; from: number; to: number }[] } {
  const map = new Map<string, string>();
  const changed: { heading: string; from: number; to: number }[] = [];
  sections(clauses).forEach((s, i) => { map.set(String(s.no), String(i + 1)); if (s.no !== i + 1) changed.push({ heading: s.heading, from: s.no, to: i + 1 }); });
  return {
    changed,
    clauses: clauses.map((c) => {
      if (!NUMBERED.test(c.ref)) return { ...c };
      const [head, ...rest] = c.ref.split(".");
      const to = map.get(head ?? "");
      return to ? { ...c, ref: [to, ...rest].join(".") } : { ...c };
    }),
  };
}

export function renumberNote(changed: readonly { heading: string; from: number; to: number }[]): string {
  if (changed.length === 0) return "";
  return `Sections renumbered without gaps: ${changed.map((c) => `${c.heading} ${c.from} to ${c.to}`).join("; ")}. References written inside the wording were not changed by the renumbering.`;
}

/** Runs of consecutive numbers as words: "1 to 9, then 11 to 18". */
export function runs(nums: readonly number[]): string {
  const out: string[] = [];
  let start: number | null = null; let prev = 0;
  for (const n of nums) {
    if (start === null) start = n; else if (n !== prev + 1) { out.push(start === prev ? `${start}` : `${start} to ${prev}`); start = n; }
    prev = n;
  }
  if (start !== null) out.push(start === prev ? `${start}` : `${start} to ${prev}`);
  return out.join(", then ");
}

/** Why a corrected version cannot be saved yet, in plain words, or null. */
export function draftProblem(draft: readonly AgreementClause[], current: readonly AgreementClause[], title: string, note: string): string | null {
  if (!title.trim()) return "Give the agreement a title.";
  if (draft.length === 0 || draft.length > 400) return "An agreement needs between 1 and 400 clauses.";
  const blank = draft.findIndex((c) => !c.text.trim());
  if (blank !== -1) return `Clause ${blank + 1} has no wording. A corrected version keeps every clause.`;
  const long = draft.find((c) => c.ref.trim().length > 12);
  if (long) return `Clause number "${long.ref}" is too long (12 characters at most).`;
  if (draft.length === current.length && draft.every((c, i) => c.ref.trim() === current[i]!.ref && c.text.trim() === current[i]!.text)) return "Nothing has been changed yet.";
  if (!note.trim()) return "Say what was corrected and what it was checked against.";
  return null;
}
