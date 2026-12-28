import { describe, expect, it } from "vitest";
import { CRIB_KEYS, cribFor, cribKey } from "./crib-cards";
import { actionCentreItems, libraryNotifications, type Notification } from "./notifications";
import { riverStarters } from "./river/context";

const T = "/t/$tenantId";
describe("Crib cards", () => {
  it("offers only links the person's own menu already contains, so a card never widens access", () => {
    const employee = new Set([T, `${T}/projects`, `${T}/time`, `${T}/people/me`, `${T}/day`]);
    expect(cribFor("projects", "/projects", employee)?.links.map((l) => l.label)).toEqual([]);
    expect(cribFor("business", "/finance", employee)?.links.map((l) => l.to)).toEqual([`${T}/time`]);
    const director = new Set([...employee, `${T}/opportunities`, `${T}/clients`, `${T}/planner`, `${T}/plan`]);
    expect(cribFor("projects", "/projects/abc", director)?.links.map((l) => l.label)).toEqual(["Opportunities", "Clients", "Resources", "Plan"]);
    expect(cribFor("projects", "/projects", new Set())?.links).toEqual([]);
  });
  it("has a short card for every main area and none for River's own page or unknown areas", () => {
    for (const a of ["opportunities", "projects", "resources", "plan", "integrity", "time", "business", "people", "space", "settings", "notifications"]) {
      const c = cribFor(a, "", new Set());
      expect(c?.how.length, a).toBeGreaterThan(0);
      expect(c?.rules.length, a).toBeGreaterThan(0);
      expect((c?.how.length ?? 9) + (c?.rules.length ?? 9), a).toBeLessThanOrEqual(6);
    }
    expect(cribKey("home", "")).toBe("home");
    expect(cribKey("home", "/day")).toBe("day");
    expect(cribFor("river", "/river", new Set())).toBeNull();
    expect(cribFor("nowhere", "", new Set())).toBeNull();
    expect(CRIB_KEYS).not.toContain("river");
  });
});

describe("Action Centre order", () => {
  const n = (key: string, kind: Notification["kind"], urgency: Notification["urgency"]): Notification => ({ key, kind, title: key, detail: "", urgency, date: null, link: { to: "approvals" } });
  it("puts decisions waiting on the person first, then their own items by urgency, without adding or dropping any", () => {
    const list = [n("draft", "timesheet_draft", "open"), n("returned", "timesheet_returned", "overdue"), n("leave", "approve_leave", "open"), n("train", "training", "soon"), n("time", "approve_time", "open"), n("flags", "flag", "open")];
    expect(actionCentreItems(list).map((x) => x.key)).toEqual(["leave", "time", "flags", "returned", "train", "draft"]);
    expect(actionCentreItems([])).toEqual([]);
    // A Library decision waiting on the person ranks with the other decisions; reading and reviews follow by urgency.
    const lib = libraryNotifications({ approvals: 2, acknowledgements: 1, reviews: 0 });
    expect(lib.map((x) => [x.kind, x.title, x.link.to])).toEqual([["library_approval", "2 Library documents are waiting for your decision", "library"], ["library_ack", "1 Library document to read and acknowledge", "library"]]);
    expect(actionCentreItems([n("train", "training", "soon"), ...lib]).map((x) => x.key)).toEqual(["library_approval", "train", "library_ack"]);
    expect(libraryNotifications({ approvals: 0, acknowledgements: 0, reviews: 0 })).toEqual([]);
    expect(libraryNotifications(null)).toEqual([]);
    expect(list.map((x) => x.key)).toEqual(["draft", "returned", "leave", "train", "time", "flags"]);
  });
});

describe("River starter prompts", () => {
  it("follow the page and only ask about what River is given", () => {
    expect(riverStarters({ project: true, integrity: false, area: "projects" })).toEqual(["Summarise this project", "What is the next action on this project and when is it due?", "Explain what I can access"]);
    expect(riverStarters({ project: false, integrity: false, area: "integrity" })[0]).toContain("PlanSure");
    expect(riverStarters({ project: false, integrity: false, area: "business" })).toEqual(["Explain what I can access"]);
    expect(riverStarters({ project: true, integrity: true, area: "integrity" })).toHaveLength(4);
    for (const area of ["business", "people", "space", "time"]) expect(riverStarters({ project: false, integrity: false, area }).join(" ")).not.toMatch(/fee|invoice|leave|pay|cash/i);
  });
});
