import { describe, expect, it } from "vitest";
import {
  canEditOwn, canEditPost, canRemoveForum, canRemovePost, cleanLine, cleanText, eventBadge, eventProblem, eventWhen, parsePosts, parseTopics,
  postProblem, publishableKinds, replyLabel, searchPattern, upcomingEvents, viewerOf, FORUM_CATEGORIES, type SpaceEvent,
} from "./our-space";
import type { MembershipContext } from "./permissions";

const access = (role: MembershipContext["role"], over: Partial<MembershipContext> = {}): MembershipContext =>
  ({ role, status: "active", commercialAccess: false, tenantActive: true, enabledModules: new Set(), ...over });
const founder = viewerOf(access("owner_admin"), "u-dan", true);
const admin = viewerOf(access("owner_admin"), "u-admin", false);
const manager = viewerOf(access("resource_manager"), "u-rm", false);
const anna = viewerOf(access("employee"), "u-anna", false);

describe("who may publish and change company updates", () => {
  it("only the founder writes, edits and removes the founder's note", () => {
    const note = { kind: "founder_note" as const, authorUserId: "u-dan" };
    expect(canEditPost(founder, note)).toBe(true);
    expect(canRemovePost(founder, note)).toBe(true);
    for (const v of [admin, manager, anna]) { expect(canEditPost(v, note)).toBe(false); expect(canRemovePost(v, note)).toBe(false); }
  });
  it("founder status never survives a suspended membership or business", () => {
    expect(viewerOf(access("owner_admin", { status: "suspended" }), "u-dan", true).founder).toBe(false);
    expect(viewerOf(access("owner_admin", { tenantActive: false }), "u-dan", true).manager).toBe(false);
    expect(viewerOf(null, "u-dan", true)).toEqual({ userId: "u-dan", manager: false, founder: false });
  });
  it("managers publish every kind; employees may recognise a colleague", () => {
    expect(publishableKinds(admin)).toEqual(["news", "achievement", "recognition", "project", "community"]);
    expect(publishableKinds(manager)).toContain("news");
    expect(publishableKinds(anna)).toEqual(["recognition"]);
  });
  it("news is edited and removed by managers only", () => {
    const news = { kind: "news" as const, authorUserId: "u-admin" };
    expect(canEditPost(manager, news)).toBe(true);
    expect(canEditPost(anna, news)).toBe(false);
    expect(canRemovePost(anna, news)).toBe(false);
  });
  it("recognition is reworded only by its author, and removed by its author or a manager", () => {
    const thanks = { kind: "recognition" as const, authorUserId: "u-anna" };
    expect(canEditPost(anna, thanks)).toBe(true);
    expect(canEditPost(admin, thanks)).toBe(false);
    expect(canRemovePost(manager, thanks)).toBe(true);
    expect(canRemovePost(viewerOf(access("employee"), "u-ben", false), thanks)).toBe(false);
  });
});

describe("Knowledge Forums", () => {
  it("has exactly the five agreed categories", () => {
    expect(FORUM_CATEGORIES.map((c) => c.label)).toEqual(["Planning & Project Controls", "Asta & P6", "NEC & JCT", "Lessons Learned", "General"]);
  });
  it("authors edit their own words; managers may remove but not reword", () => {
    expect(canEditOwn(anna, "u-anna")).toBe(true);
    expect(canEditOwn(admin, "u-anna")).toBe(false);
    expect(canRemoveForum(manager, "u-anna")).toBe(true);
    expect(canRemoveForum(viewerOf(access("employee"), "u-ben", false), "u-anna")).toBe(false);
  });
  it("search takes typed wildcards literally and ignores very short terms", () => {
    expect(searchPattern(" P6 ")).toBe("%p6%");
    expect(searchPattern("100%_done")).toBe("%100\\%\\_done%");
    expect(searchPattern("a")).toBeNull();
  });
  it("counts replies in plain words", () => {
    expect([0, 1, 4].map(replyLabel)).toEqual(["No replies yet", "1 reply", "4 replies"]);
  });
  it("drops rows with an unknown category or kind", () => {
    expect(parseTopics([{ id: "t1", category: "gossip", title: "x" }, { id: "t2", category: "general", title: "y", reply_count: 2 }]).map((t) => t.id)).toEqual(["t2"]);
    expect(parsePosts([{ id: "p1", kind: "advert" }, { id: "p2", kind: "news", title: "n", edited_at: null }])).toHaveLength(1);
  });
});

describe("safe text", () => {
  it("keeps markup as plain characters and removes hidden control characters", () => {
    expect(cleanText("  <b>Hi</b>\u0000\u202E\r\n\r\n\r\n\r\nthere  ", 100)).toBe("<b>Hi</b>\n\nthere");
    expect(cleanLine("Two\nlines   here", 100)).toBe("Two lines here");
    expect(cleanText("abcdef", 3)).toBe("abc");
  });
  it("asks for a title, words and, for recognition, a colleague", () => {
    expect(postProblem({ kind: "news", title: " ", body: "x", recognisedEmployeeId: null })).toMatch(/title/);
    expect(postProblem({ kind: "news", title: "t", body: "  ", recognisedEmployeeId: null })).toMatch(/words/);
    expect(postProblem({ kind: "recognition", title: "t", body: "b", recognisedEmployeeId: null })).toMatch(/colleague/);
    expect(postProblem({ kind: "recognition", title: "t", body: "b", recognisedEmployeeId: "e1" })).toBeNull();
  });
});

describe("events", () => {
  const ev = (id: string, startsOn: string, endsOn: string | null = null): SpaceEvent => ({ id, title: id, startsOn, endsOn, timeNote: "", location: "", details: "", version: 1 });
  it("lists what is still to come, soonest first, including an event under way", () => {
    const list = [ev("later", "2027-03-12"), ev("past", "2026-12-01"), ev("running", "2026-12-24", "2026-12-29"), ev("today", "2026-12-27")];
    expect(upcomingEvents(list, "2026-12-27").map((e) => e.id)).toEqual(["running", "today", "later"]);
  });
  it("writes UK dates", () => {
    expect(eventWhen({ startsOn: "2027-03-12", endsOn: null })).toBe("Fri 12 Mar 2027");
    expect(eventWhen({ startsOn: "2027-03-12", endsOn: "2027-03-13" })).toBe("Fri 12 – Sat 13 Mar 2027");
    expect(eventWhen({ startsOn: "2026-12-31", endsOn: "2027-01-01" })).toBe("Thu 31 Dec 2026 – Fri 1 Jan 2027");
    expect(eventBadge("2027-03-12")).toEqual({ day: "12", month: "MAR" });
  });
  it("refuses a last day before the first", () => {
    const d = { title: "Away Day", startsOn: "2027-03-12", endsOn: "2027-03-11", timeNote: "", location: "", details: "" };
    expect(eventProblem(d)).toMatch(/last day/);
    expect(eventProblem({ ...d, endsOn: "" })).toBeNull();
    expect(eventProblem({ ...d, startsOn: "12/03/2027" })).toMatch(/date/);
  });
});
