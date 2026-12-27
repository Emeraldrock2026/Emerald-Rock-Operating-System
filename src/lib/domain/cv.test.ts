import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildCvPdf } from "@/lib/cv-pdf";
import { cvDocument, cvFileName, cvIsEmpty, defaultChoices, parseCvSource, periodLabel } from "./cv";

const TODAY = "2026-12-19";
const raw = {
  person: { full_name: "Daniel Thorpe", job_title: "Director", email: "private@example.test", home_address: "1 Secret Street" },
  projects: [
    { project_id: "p1", reference: "ERC-0001", name: "Quay Street fit-out", client: "Harbour Estates", first_on: "2026-03-02", last_on: "2026-12-18", ongoing: true, agreed_fee: 50000, note: "private note", hours: 300 },
    { project_id: "p2", reference: "ERC-0002", name: "Mill Lane programme", client: null, first_on: "2026-05-04", last_on: "2026-05-29", ongoing: false },
    { project_id: "", name: "No id" }, { project_id: "p9", name: "No dates", first_on: "soon", last_on: "later" },
  ],
  training: [
    { id: "t1", kind: "certification", title: "SMSTS", provider: "CITB", completed_on: "2025-06-01", expires_on: "2030-06-01", notes: "private" },
    { id: "t2", kind: "course", title: "P6 Advanced", provider: "", completed_on: "2024-02-10", expires_on: "2025-02-10" },
    { id: "t3", kind: "goal", title: "Become a director", provider: "", completed_on: "2026-01-01", expires_on: null },
  ],
  project_history: true,
  salary: 99999,
};
const source = parseCvSource(raw);

describe("CV source allowlist", () => {
  it("keeps only the fields a CV may use", () => {
    expect(Object.keys(source).sort()).toEqual(["person", "projectHistory", "projects", "training"]);
    expect(Object.keys(source.person).sort()).toEqual(["full_name", "job_title"]);
    expect(Object.keys(source.projects[0]!).sort()).toEqual(["client", "first_on", "last_on", "name", "ongoing", "project_id", "reference"]);
    expect(Object.keys(source.training[0]!).sort()).toEqual(["completed_on", "expires_on", "id", "kind", "provider", "title"]);
    expect(JSON.stringify(source)).not.toMatch(/private|Secret|50000|99999|300/);
  });
  it("drops malformed records and personal development goals", () => {
    expect(source.projects.map((p) => p.project_id)).toEqual(["p1", "p2"]);
    expect(source.training.map((t) => t.id)).toEqual(["t1", "t2"]);
  });
  it("gives an empty, usable source for an empty or unexpected response", () => {
    expect(parseCvSource(null)).toEqual({ person: { full_name: "", job_title: "" }, projects: [], training: [], projectHistory: false });
  });
});

describe("CV content", () => {
  it("starts with real records selected and nothing written", () => {
    const cv = cvDocument(source, defaultChoices(source), TODAY);
    expect(cv).toMatchObject({ name: "Daniel Thorpe", role: "Director", summary: "" });
    expect(cv.experience.map((e) => [e.title, e.client, e.period, e.bullets])).toEqual([
      ["Quay Street fit-out", "Harbour Estates", "Mar 2026 - Present", []], ["Mill Lane programme", "", "May 2026", []]]);
  });
  it("never shows work still planned as finished", () => {
    expect(periodLabel({ first_on: "2026-03-02", last_on: "2026-12-18", ongoing: true })).toBe("Mar 2026 - Present");
    expect(periodLabel({ first_on: "2026-03-02", last_on: "2026-11-30", ongoing: false })).toBe("Mar 2026 - Nov 2026");
  });
  it("says when a qualification has expired", () => {
    const cv = cvDocument(source, defaultChoices(source), TODAY);
    expect(cv.training).toEqual([
      { title: "SMSTS", detail: "Certificate · CITB · valid to 01/06/2030", date: "Jun 2025" },
      { title: "P6 Advanced", detail: "Course · expired 10/02/2025", date: "Feb 2024" }]);
  });
  it("uses only what was selected and typed, trimmed to the limits", () => {
    const c = defaultChoices(source);
    c.role = "  Planning   Lead "; c.summary = " Twenty years\r\n\r\n\r\n\r\nin planning. ";
    c.projects["p1"] = { include: true, bullets: [" Led the programme ", "", ...Array.from({ length: 10 }, (_, i) => `Item ${i}`)] };
    c.projects["p2"] = { include: false, bullets: ["Should not appear"] };
    c.training["t2"] = false;
    const cv = cvDocument(source, c, TODAY);
    expect(cv.role).toBe("Planning Lead");
    expect(cv.summary).toBe("Twenty years\n\nin planning.");
    expect(cv.experience).toHaveLength(1);
    expect(cv.experience[0]!.bullets).toHaveLength(8);
    expect(cv.experience[0]!.bullets[0]).toBe("Led the programme");
    expect(cv.training.map((t) => t.title)).toEqual(["SMSTS"]);
  });
  it("knows when there is nothing but a name", () => {
    const empty = parseCvSource({ person: { full_name: "Bea Marsh", job_title: "" }, projects: [], training: [], project_history: false });
    expect(cvIsEmpty(cvDocument(empty, defaultChoices(empty), TODAY))).toBe(true);
    expect(cvIsEmpty(cvDocument(source, defaultChoices(source), TODAY))).toBe(false);
  });
  it("names the file safely", () => {
    expect(cvFileName("Daniel O'Thorpe / <b>", TODAY)).toBe("CV - Daniel O'Thorpe b - 2026-12-19.pdf");
    expect(cvFileName("", TODAY)).toBe("CV - Employee - 2026-12-19.pdf");
  });
});

describe("CV PDF", () => {
  const brand = { businessName: "Harness Business Ltd", colour: "#0F6B4F", logo: null };
  const pages = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages();
  it("makes a one-page A4 PDF for an empty CV", async () => {
    const empty = parseCvSource({ person: { full_name: "Bea Marsh", job_title: "" } });
    const p = await pages(await buildCvPdf(cvDocument(empty, defaultChoices(empty), TODAY), brand, "19/12/2026"));
    expect(p).toHaveLength(1);
    expect([Math.round(p[0]!.getWidth()), Math.round(p[0]!.getHeight())]).toEqual([595, 842]);
  });
  it("runs a long CV onto further A4 pages and copes with unusual characters", async () => {
    const many = parseCvSource({ person: { full_name: "Zoë Łukasiewicz-Thorpe “Planner” 😀", job_title: "Director" }, project_history: true,
      projects: Array.from({ length: 40 }, (_, i) => ({ project_id: `p${i}`, reference: `R-${i}`, name: `Project ${i} ${"very long name ".repeat(8)}`, client: "Client – Group", first_on: "2025-01-06", last_on: "2026-06-30", ongoing: false })),
      training: Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, kind: "course", title: `Course ${i}`, provider: "Provider", completed_on: "2025-01-06", expires_on: null })) });
    const c = defaultChoices(many);
    c.summary = "Experienced planner. ".repeat(70);
    for (const p of many.projects) c.projects[p.project_id] = { include: true, bullets: Array.from({ length: 8 }, () => `Supercalifragilistic${"x".repeat(200)} delivered the baseline programme and monthly updates`) };
    const p = await pages(await buildCvPdf(cvDocument(many, c, TODAY), brand, "19/12/2026"));
    expect(p.length).toBeGreaterThan(5);
    expect(p.every((pg) => Math.round(pg.getWidth()) === 595 && Math.round(pg.getHeight()) === 842)).toBe(true);
  });
});

describe("CV from the saved Professional Profile", () => {
  const career = {
    profile: { professional_title: "Senior Planner", summary: "Saved summary.", years_experience: 12, photo_path: "t/e/photo.jpg", version: 1 },
    history: [{ id: "h1", employer: "Builder Ltd", role: "Planner", started_on: "2015-09-01", ended_on: "2019-03-31", version: 1 }],
    memberships: [{ id: "m1", body: "Institute Of Planning", grade: "Member", postnominals: "MIOP", renewal_on: "2027-06-30", version: 1 }],
    skills: [{ id: "k1", category: "software" as const, name: "Primavera P6", level: 4, rated_by: "self" as const, version: 1 }, { id: "k2", category: "professional" as const, name: "Delay analysis", level: null, rated_by: "self" as const, version: 1 }],
    experience: [
      { id: "x1", project_id: "p1", name: "", client: "", value_gbp: null, sector: "", contract_type: "NEC4 ECC Option B", role: "Lead Planner", started_on: null, ended_on: null, responsibilities: "Built the baseline\n- Ran monthly updates", version: 1 },
      { id: "x2", project_id: null, name: "Old Hospital", client: "Trust", value_gbp: 25000000, sector: "Healthcare", contract_type: "JCT Design and Build", role: "Planner", started_on: "2016-01-04", ended_on: "2018-11-30", responsibilities: "", version: 1 },
      { id: "x3", project_id: "hidden", name: "", client: "", value_gbp: null, sector: "", contract_type: "", role: "", started_on: null, ended_on: null, responsibilities: "Secret work", version: 1 },
    ],
    linked: [{ project_id: "p1", reference: "ERC-0001", name: "Quay Street fit-out", client: "Harbour Estates", sector: "Commercial", contract_form: "NEC4 ECC Option A", first_on: "2026-03-02", last_on: "2026-12-18", ongoing: true }],
  };
  const cv = cvDocument(source, defaultChoices(source, career), TODAY, career);
  it("starts from the saved title, summary, years and postnominals", () => {
    expect(cv).toMatchObject({ role: "Senior Planner", summary: "Saved summary.", years: "12 years' experience", postnominals: "MIOP", photo: true });
  });
  it("shows each project once with its contract type, and typed historic projects with theirs", () => {
    expect(cv.experience.map((e) => [e.title, e.period, e.meta])).toEqual([
      ["Quay Street fit-out", "Mar 2026 - Present", "Lead Planner · Commercial · Contract: NEC4 ECC Option B"],
      ["Mill Lane programme", "May 2026", ""],
      ["Old Hospital", "Jan 2016 - Nov 2018", "Planner · Healthcare · Contract: JCT Design and Build · Value £25,000,000"]]);
    expect(cv.experience[0]!.bullets).toEqual(["Built the baseline", "Ran monthly updates"]);
    expect(JSON.stringify(cv)).not.toMatch(/Secret work/);
  });
  it("lists skills with their level, and unrated ones without one", () => {
    expect(cv.skills).toEqual([{ group: "Software", items: ["Primavera P6 (4 Advanced)"] }, { group: "Professional", items: ["Delay analysis"] }]);
  });
  it("includes history and memberships but never the renewal date", () => {
    expect(cv.employment).toEqual([{ title: "Builder Ltd", detail: "Planner", period: "Sep 2015 - Mar 2019" }]);
    expect(cv.memberships).toEqual([{ title: "Institute Of Planning", detail: "Member · MIOP" }]);
    expect(JSON.stringify(cv)).not.toMatch(/2027/);
  });
  it("leaves out whatever is unticked, including the photo", () => {
    const c = defaultChoices(source, career);
    c.photo = false; c.skills["k1"] = false; c.history["h1"] = false; c.memberships["m1"] = false; c.projects["x:x2"] = { include: false, bullets: [] };
    const d = cvDocument(source, c, TODAY, career);
    expect(d).toMatchObject({ photo: false, postnominals: "", employment: [], memberships: [] });
    expect(d.skills).toEqual([{ group: "Professional", items: ["Delay analysis"] }]);
    expect(d.experience.map((e) => e.title)).toEqual(["Quay Street fit-out", "Mill Lane programme"]);
  });
  it("is unchanged for a business without the saved profile", () => {
    expect(cvDocument(source, defaultChoices(source), TODAY)).toMatchObject({ photo: false, postnominals: "", years: "", skills: [], employment: [], memberships: [] });
  });
  it("prints the extra sections in the PDF", async () => {
    const bytes = await buildCvPdf(cv, { businessName: "Harness Business Ltd", colour: "#0F6B4F", logo: null }, "19/12/2026", null);
    expect((await PDFDocument.load(bytes)).getPages().length).toBeGreaterThanOrEqual(1);
  });
});
