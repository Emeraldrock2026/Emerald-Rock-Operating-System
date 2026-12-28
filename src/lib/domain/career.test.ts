import { describe, expect, it } from "vitest";
import {
  buildSkillsGrid, completion, CONTRACT_TYPES, EMPTY_CAREER, experienceList, levelLabel, moveLevel, parseExperience, parseLinked, parseProfile, parseSkills, parseSkillsMatrix,
  pathwayView, postnominals, skillCellAt, skillCellText, SKILL_LEVELS, skillProblem, SOFTWARE_SUGGESTIONS, spanLabel, valueLabel, type ExperienceRow, type LinkedProject, type PathwayLevel,
} from "./career";

const row = (o: Partial<ExperienceRow>): ExperienceRow => ({ id: "r", project_id: null, name: "", client: "", value_gbp: null, sector: "", contract_type: "", role: "", started_on: null, ended_on: null, responsibilities: "", version: 1, ...o });
const link = (o: Partial<LinkedProject>): LinkedProject => ({ project_id: "p1", reference: "ERC-26-0001", name: "Depot", client: "Harbour", sector: "Rail", contract_form: "NEC4 ECC Option A", first_on: "2026-01-05", last_on: "2026-06-26", ongoing: false, ...o });
const lvl = (id: string, position: number, name = id): PathwayLevel => ({ id, name, role_summary: "", responsibilities: "", position, version: 1 });

describe("skill levels", () => {
  it("are exactly the five Dan named, in order", () => {
    expect(SKILL_LEVELS.map((l) => `${l.level} ${l.label}`)).toEqual(["1 Awareness", "2 Foundation", "3 Competent", "4 Advanced", "5 Expert / Mentor"]);
  });
  it("suggests the seven named software packages and still allows custom entries", () => {
    expect([...SOFTWARE_SUGGESTIONS]).toEqual(["Asta Powerproject", "Microsoft Project", "Primavera P6", "TILOS", "Excel", "Power BI", "Bluebeam Revu"]);
    expect(skillProblem("Navisworks", [])).toBeNull();
  });
  it("never shows a missing rating as a level", () => {
    expect(levelLabel(3)).toBe("3 Competent");
    expect(levelLabel(null)).toBe("Not rated");
    expect(parseSkills([{ id: "a", category: "software", name: "TILOS", level: 9 }, { id: "b", category: "software", name: "Excel", level: "4" }]).map((s) => s.level)).toEqual([null, 4]);
  });
  it("lists one skill once, ignoring capitals and spacing, but lets it be edited", () => {
    const have = [{ id: "s1", name: "Primavera P6" }];
    expect(skillProblem("  primavera   p6 ", have)).toMatch(/already listed/);
    expect(skillProblem("Primavera P6", have, "s1")).toBeNull();
    expect(skillProblem("  ", have)).toMatch(/name/);
  });
});

describe("project experience", () => {
  it("offers NEC4 ECC Option B and JCT forms, and keeps any custom contract type as typed", () => {
    expect(CONTRACT_TYPES).toContain("NEC4 ECC Option B");
    expect(CONTRACT_TYPES.some((c) => c.startsWith("JCT"))).toBe(true);
    expect(experienceList([], [row({ id: "m", name: "Old Hospital", contract_type: "PPC2000 (amended)" })])[0]!.contract_type).toBe("PPC2000 (amended)");
  });
  it("shows a linked project once, with the project's own name and the person's additions", () => {
    const list = experienceList([link({}), link({})], [row({ id: "a", project_id: "p1", name: "Renamed by me", client: "Someone else", role: "Lead Planner", responsibilities: "Built the baseline" })]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ key: "p1", linked: true, name: "Depot", client: "Harbour", role: "Lead Planner", responsibilities: "Built the baseline", contract_type: "NEC4 ECC Option A", sector: "Rail" });
  });
  it("lets the person fill in or correct the contract type and sector without touching the project", () => {
    const p = link({ contract_form: "" });
    const list = experienceList([p], [row({ id: "a", project_id: "p1", contract_type: "NEC4 ECC Option B", sector: "Rail (depots)" })]);
    expect(list[0]).toMatchObject({ contract_type: "NEC4 ECC Option B", sector: "Rail (depots)" });
    expect(p).toMatchObject({ contract_form: "", sector: "Rail" });
  });
  it("keeps typed historic entries alongside linked ones, newest first, ongoing work first", () => {
    const list = experienceList([link({ ongoing: true })], [row({ id: "m1", name: "Old Hospital", ended_on: "2019-03-31" }), row({ id: "m2", name: "Older School", ended_on: "2012-01-31" })]);
    expect(list.map((x) => x.key)).toEqual(["p1", "x:m1", "x:m2"]);
    expect(list[0]!.ended_on).toBeNull();
  });
  it("never shows details for a saved contribution whose project is no longer listed", () => {
    const x = experienceList([], [row({ id: "a", project_id: "gone", name: "Secret name", client: "Secret client", responsibilities: "Mine" })])[0]!;
    expect(x).toMatchObject({ unavailable: true, name: "", client: "", responsibilities: "Mine" });
  });
  it("reads only allowlisted project fields, never money", () => {
    const p = parseLinked([{ project_id: "p1", name: "Depot", client: "Harbour", sector_code: "RAI", contract_form: "JCT", first_on: "2026-01-05", last_on: "bad", ongoing: true, agreed_fee: 50000, contact_email: "x@y.test" }]);
    expect(Object.keys(p[0]!).sort()).toEqual(["client", "contract_form", "first_on", "last_on", "name", "ongoing", "project_id", "reference", "sector"]);
    expect(p[0]).toMatchObject({ sector: "Rail", last_on: null });
    expect(JSON.stringify(parseExperience([{ id: "a", name: "X", salary: 1 }]))).not.toMatch(/salary/);
  });
  it("labels dates and values without guessing", () => {
    expect(spanLabel("2019-03-01", "2021-06-30")).toBe("Mar 2019 - Jun 2021");
    expect(spanLabel("2019-03-01", null, true)).toBe("Mar 2019 - Present");
    expect(spanLabel(null, null)).toBe("");
    expect(valueLabel(25000000)).toBe("£25,000,000");
    expect(valueLabel(null)).toBe("");
  });
});

describe("profile and completion", () => {
  it("starts empty and counts only sections with something saved", () => {
    expect(completion(EMPTY_CAREER)).toMatchObject({ done: 0, total: 5 });
    const c = { ...EMPTY_CAREER, profile: parseProfile({ summary: "Planner", version: 1 }), skills: parseSkills([{ id: "s", category: "professional", name: "Delay analysis", level: null }]) };
    expect(completion(c).parts.filter((p) => p.done).map((p) => p.key)).toEqual(["profile", "skills"]);
  });
  it("does not count the Development Pathway or linked projects, which the person does not fill in", () => {
    expect(completion({ ...EMPTY_CAREER, linked: [link({})], levels: [lvl("a", 1)], levelId: "a" }).done).toBe(0);
  });
  it("joins postnominals once each", () => {
    expect(postnominals([{ postnominals: "MCIOB" }, { postnominals: " mciob " }, { postnominals: "" }, { postnominals: "MAPM" }])).toBe("MCIOB MAPM");
  });
});

describe("Development Pathway", () => {
  const levels = [lvl("c", 3, "Principal"), lvl("a", 1, "Planner"), lvl("b", 2, "Senior Planner")];
  it("invents no levels and assumes none", () => {
    expect(pathwayView([], null)).toMatchObject({ state: "none_defined", current: null, next: null });
    expect(pathwayView(levels, null)).toMatchObject({ state: "unassigned", current: null, next: null });
    expect(pathwayView(levels, "zzz")).toMatchObject({ state: "unknown_level", current: null });
  });
  it("shows the current level and the next one in the business's order", () => {
    expect(pathwayView(levels, "b")).toMatchObject({ state: "assigned", current: { name: "Senior Planner" }, next: { name: "Principal" }, step: 2, of: 3 });
    expect(pathwayView(levels, "c")).toMatchObject({ current: { name: "Principal" }, next: null });
  });
  it("reorders by swapping neighbours and refuses to move past either end", () => {
    expect(moveLevel(levels, "a", -1)).toBeNull();
    expect(moveLevel(levels, "c", 1)).toBeNull();
    expect(moveLevel(levels, "a", 1)).toEqual([{ id: "b", position: 1, version: 1 }, { id: "a", position: 2, version: 1 }]);
  });
});

describe("skills in the matrix", () => {
  const data = parseSkillsMatrix({ scope: "all", can_edit: true, me: "e1", people: [{ id: "e2", full_name: "Zed" }, { id: "e1", full_name: "Amy" }],
    skills: [{ employee_id: "e1", category: "software", name: "Primavera P6", level: 4, rated_by: "self" }, { employee_id: "e2", category: "software", name: "primavera p6", level: 2, rated_by: "admin" },
      { employee_id: "e1", category: "professional", name: "Delay analysis", level: null, rated_by: "self" }, { employee_id: "stranger", category: "software", name: "TILOS", level: 5, rated_by: "self" }] });
  const grid = buildSkillsGrid(data);
  it("puts software first, merges the same skill typed differently and drops people it was not given", () => {
    expect(grid.columns.map((c) => `${c.category}:${c.name}`)).toEqual(["software:Primavera P6", "professional:Delay analysis"]);
    expect(grid.rows.map((r) => r.person.full_name)).toEqual(["Amy", "Zed"]);
  });
  it("keeps rated, self-rated, not rated and not listed apart", () => {
    const [amy, zed] = grid.rows;
    expect(skillCellText(skillCellAt(amy!, grid.columns[0]!.key))).toBe("4 Advanced · Self-rated");
    expect(skillCellText(skillCellAt(zed!, grid.columns[0]!.key))).toBe("2 Foundation · Rated by Owner/Admin");
    expect(skillCellText(skillCellAt(amy!, grid.columns[1]!.key))).toBe("Not rated");
    expect(skillCellText(skillCellAt(zed!, grid.columns[1]!.key))).toBe("Not listed");
  });
  it("gives nobody for an empty or unexpected answer", () => {
    expect(parseSkillsMatrix(null)).toMatchObject({ scope: "none", people: [], skills: [] });
  });
});
