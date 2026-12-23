import { describe, expect, it } from "vitest";
import { closeGaps, draftProblem, numberingFindings, renumberNote, runs } from "./agreement-numbering";
import type { AgreementClause } from "./commission-schedule";

// Made-up wording. The shape mirrors a list whose numbers were derived with a gap: 1, 2, then 4 and 5.
const c = (ref: string, text: string, level = 1): AgreementClause => ({ ref, text, level });
const TEXT: AgreementClause[] = [
  c("", "ZZ AGREEMENT", 0),
  c("1", "ZZ SERVICES", 0), c("1.1", "The services are set out here."), c("1.2", "A substitute may be sent under clause 1.1."),
  c("2", "ZZ METHOD", 0), c("2.1", "Work is done as agreed."),
  c("4", "ZZ PAYMENT", 0), c("4.1", "Invoices are sent {{invoice_frequency}}."), c("4.2", "Late payment under clause 4.1 carries interest, and clauses 5.1 and 9.9 apply."),
  c("5", "ZZ TERM", 0), c("5.1", "The agreement starts on signing."), c("5.2", "Provided that this clause 6.2 shall not limit liability."),
];

describe("agreement numbering checks", () => {
  it("reports a skipped section number and what consecutive numbering would be, without choosing", () => {
    const f = numberingFindings(TEXT);
    expect(f.sections.map((s) => s.no)).toEqual([1, 2, 4, 5]);
    expect(f.gaps).toEqual([3]);
    expect(f.shifted).toEqual([{ heading: "ZZ PAYMENT", now: 4, would: 3 }, { heading: "ZZ TERM", now: 5, would: 4 }]);
    expect(runs(f.sections.map((s) => s.no))).toBe("1 to 2, then 4 to 5");
  });
  it("lists every reference with the clause it points to, and flags only missing targets and a clause naming itself by another number", () => {
    const f = numberingFindings(TEXT);
    expect(f.crossRefs.map((r) => [r.from, r.cited, r.target?.section ?? null, r.issue])).toEqual([
      ["1.2", "1.1", "ZZ SERVICES", null], ["4.2", "4.1", "ZZ PAYMENT", null], ["4.2", "5.1", "ZZ TERM", null], ["4.2", "9.9", null, "missing"], ["5.2", "6.2", null, "missing"],
    ]);
    const self = numberingFindings([c("7", "ZZ A", 0), c("7.1", "x"), c("7.2", "This clause 7.2 stands."), c("7.3", "Provided that this clause 7.1 applies.")]).crossRefs;
    expect(self.map((r) => r.issue)).toEqual([null, "self_mismatch"]);
  });
  it("renumbers sections and their sub-clauses without gaps and leaves every word, including references, as written", () => {
    const { clauses, changed } = closeGaps(TEXT);
    expect(clauses.map((x) => x.ref)).toEqual(["", "1", "1.1", "1.2", "2", "2.1", "3", "3.1", "3.2", "4", "4.1", "4.2"]);
    expect(clauses.map((x) => x.text)).toEqual(TEXT.map((x) => x.text));
    expect(changed).toEqual([{ heading: "ZZ PAYMENT", from: 4, to: 3 }, { heading: "ZZ TERM", from: 5, to: 4 }]);
    expect(TEXT[6]!.ref).toBe("4");
    expect(renumberNote(changed)).toBe("Sections renumbered without gaps: ZZ PAYMENT 4 to 3; ZZ TERM 5 to 4. References written inside the wording were not changed by the renumbering.");
    // After renumbering, the untouched references now point somewhere else: that is shown, not repaired.
    const after = numberingFindings(clauses);
    expect(after.gaps).toEqual([]);
    expect(after.crossRefs.find((r) => r.from === "3.2" && r.cited === "4.1")?.target?.section).toBe("ZZ TERM");
  });
  it("a section list shifted by one from a gap after nine becomes ten to seventeen", () => {
    const heads = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "PAY", "TERM", "IP", "CONF", "LIAB", "LAW", "ILLEG", "ENTIRE"];
    const nos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18];
    const list = heads.flatMap((h, i) => [c(String(nos[i]), h, 0), c(`${nos[i]}.1`, `ZZ ${h} wording`)]);
    expect(numberingFindings(list).gaps).toEqual([10]);
    const out = closeGaps(list).clauses.filter((x) => x.level === 0).map((x) => `${x.text} ${x.ref}`);
    expect(out.slice(9)).toEqual(["PAY 10", "TERM 11", "IP 12", "CONF 13", "LIAB 14", "LAW 15", "ILLEG 16", "ENTIRE 17"]);
  });
  it("a corrected version needs a change, every clause kept, and a note", () => {
    const draft = closeGaps(TEXT).clauses;
    expect(draftProblem(TEXT, TEXT, "ZZ", "note")).toBe("Nothing has been changed yet.");
    expect(draftProblem(draft, TEXT, "ZZ", " ")).toBe("Say what was corrected and what it was checked against.");
    expect(draftProblem(draft.map((x, i) => (i === 2 ? { ...x, text: " " } : x)), TEXT, "ZZ", "n")).toBe("Clause 3 has no wording. A corrected version keeps every clause.");
    expect(draftProblem(draft, TEXT, "ZZ", "Checked against the signed master.")).toBeNull();
  });
});
