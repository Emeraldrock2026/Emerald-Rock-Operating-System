import { describe, expect, it } from "vitest";
import { canInvite, decideInvite, loginState, matchingMember, resultText, type InviteFacts, type MemberLite } from "./login-access";
import { runEmployeeInvite, type InvitePorts } from "@/lib/members.server";

const person = { active: true, user_id: null, email: "sam@zz-example.test" };
const facts = (over: Partial<InviteFacts> = {}): InviteFacts => ({ admin: true, person, email: "sam@zz-example.test", mode: "invite", account: false, membership: null, linkedElsewhere: false, ...over });
const refused = (over: Partial<InviteFacts>) => { const d = decideInvite(facts(over)); return d.step === "refuse" ? d.code : d.step; };

describe("who can be invited", () => {
  it("refuses anyone who is not an Owner/Admin before looking at anything else", () => {
    expect(refused({ admin: false, person: null })).toBe("NOT_AUTHORISED");
  });
  it("refuses a missing, inactive, already linked or email-less person", () => {
    expect(refused({ person: null })).toBe("PERSON_NOT_FOUND");
    expect(refused({ person: { ...person, active: false } })).toBe("PERSON_INACTIVE");
    expect(refused({ person: { ...person, user_id: "u1" } })).toBe("ALREADY_LINKED");
    expect(refused({ person: { ...person, email: null } })).toBe("EMAIL_MISSING");
    expect(refused({ person: { ...person, email: "sam" } })).toBe("EMAIL_INVALID");
  });
  it("refuses when the profile email is no longer the one the Owner/Admin saw", () => {
    expect(refused({ email: "old@zz-example.test" })).toBe("EMAIL_CHANGED");
    expect(refused({ email: " SAM@zz-example.test " })).toBe("invite_new");
  });
  it("sends a set-up email only when no login exists anywhere", () => {
    expect(refused({})).toBe("invite_new");
    expect(refused({ account: true })).toBe("add_existing");
    expect(refused({ account: true, membership: { status: "removed", role: "owner_admin" } })).toBe("add_existing");
  });
  it("asks before linking a login that already has access here, and never changes its role", () => {
    expect(decideInvite(facts({ account: true, membership: { status: "invited", role: "resource_manager" } }))).toEqual({ step: "confirm_link", status: "invited", role: "resource_manager" });
    expect(refused({ account: true, mode: "link", membership: { status: "active", role: "owner_admin" } })).toBe("link");
  });
  it("refuses a suspended login, one linked to someone else, and a link with nothing to link", () => {
    expect(refused({ account: true, membership: { status: "suspended", role: "employee" } })).toBe("ACCESS_SUSPENDED");
    expect(refused({ account: true, membership: { status: "active", role: "employee" }, linkedElsewhere: true })).toBe("LOGIN_LINKED_ELSEWHERE");
    expect(refused({ mode: "link" })).toBe("NO_LOGIN_TO_LINK");
    expect(refused({ account: true, mode: "link", membership: { status: "removed", role: "employee" } })).toBe("NO_LOGIN_TO_LINK");
  });
});

describe("status shown on People", () => {
  const members: MemberLite[] = [
    { user_id: "u1", email: "a@zz-example.test", status: "invited", role: "employee" },
    { user_id: "u2", email: "b@zz-example.test", status: "suspended", role: "employee" },
    { user_id: "u3", email: "c@zz-example.test", status: "active", role: "resource_manager" },
  ];
  it("follows the linked login", () => {
    expect(loginState({ user_id: null }, members)).toBe("profile_only");
    expect(loginState({ user_id: "u1" }, members)).toBe("invited");
    expect(loginState({ user_id: "u2" }, members)).toBe("suspended");
    expect(loginState({ user_id: "u3" }, members)).toBe("active");
    expect(loginState({ user_id: "gone" }, members)).toBe("removed");
  });
  it("offers Invite to OS only to active people without a login", () => {
    expect(canInvite({ id: "1", email: null, user_id: null, active: true })).toBe(true);
    expect(canInvite({ id: "1", email: null, user_id: null, active: false })).toBe(false);
    expect(canInvite({ id: "1", email: null, user_id: "u1", active: true })).toBe(false);
  });
  it("finds an unused current login with the same email, but not a suspended or already linked one", () => {
    const p = (email: string) => ({ id: "p", email, user_id: null, active: true });
    expect(matchingMember(p("C@zz-example.test"), members, [])?.user_id).toBe("u3");
    expect(matchingMember(p("b@zz-example.test"), members, [])).toBeNull();
    expect(matchingMember(p("c@zz-example.test"), members, [{ id: "o", email: null, user_id: "u3", active: true }])).toBeNull();
  });
});

describe("the invitation steps on the server", () => {
  function world(over: Partial<{ admin: boolean; person: Awaited<ReturnType<InvitePorts["person"]>>; accounts: Record<string, { id: string; signedIn: boolean }>; memberships: Record<string, { status: "invited" | "active" | "suspended" | "removed"; role: "employee" | "resource_manager" | "owner_admin" }>; linked: string[]; mailFails: boolean; addFails: boolean; linkFails: boolean }> = {}) {
    const w = { admin: true, person: { ...person, version: 3 } as Awaited<ReturnType<InvitePorts["person"]>>, accounts: {} as Record<string, { id: string; signedIn: boolean }>, memberships: {} as Record<string, { status: "invited" | "active" | "suspended" | "removed"; role: "employee" | "resource_manager" | "owner_admin" }>, linked: [] as string[], mailFails: false, addFails: false, linkFails: false, ...over, sent: [] as string[], added: [] as string[], links: [] as string[] };
    const ports: InvitePorts = {
      isAdmin: async () => w.admin,
      person: async () => w.person,
      account: async (email) => w.accounts[email] ?? null,
      membership: async (id) => w.memberships[id] ?? null,
      linkedElsewhere: async (id) => w.linked.includes(id),
      sendInvite: async (email) => { if (w.mailFails) return null; w.sent.push(email); w.accounts[email] = { id: "new", signedIn: false }; return { id: "new" }; },
      addAccess: async (email, role) => {
        if (w.addFails) return "failed";
        const id = w.accounts[email]!.id; const m = w.memberships[id];
        if (m && m.status !== "removed") return "exists";
        w.memberships[id] = { status: "invited", role }; w.added.push(`${email}:${role}`); return "ok";
      },
      link: async (id, version) => { if (w.linkFails || version !== 3 || !w.person || w.person.user_id) return false; w.links.push(id); w.person = { ...w.person, user_id: id }; return true; },
    };
    const go = (role: "employee" | "resource_manager" | "owner_admin" = "employee", mode: "invite" | "link" = "invite", email = "sam@zz-example.test") => runEmployeeInvite(ports, { email, role, mode });
    return { w, go };
  }

  it("invites a new person: one email, access with the chosen role, profile linked", async () => {
    const { w, go } = world();
    expect(await go("resource_manager")).toEqual({ result: "invited", role: "resource_manager", linked: true, unused: true });
    expect(w.sent).toEqual(["sam@zz-example.test"]); expect(w.added).toEqual(["sam@zz-example.test:resource_manager"]); expect(w.links).toEqual(["new"]);
  });
  it("changes nothing for someone who is not an Owner/Admin", async () => {
    const { w, go } = world({ admin: false });
    expect(await go("owner_admin")).toEqual({ result: "refused", code: "NOT_AUTHORISED" });
    expect([w.sent, w.added, w.links]).toEqual([[], [], []]);
  });
  it("gives no access when the email cannot be sent", async () => {
    const { w, go } = world({ mailFails: true });
    expect(await go()).toEqual({ result: "refused", code: "INVITE_FAILED" });
    expect([w.added, w.links]).toEqual([[], []]);
  });
  it("a repeat after access was added offers to link, without a second email or a role change", async () => {
    const { w, go } = world({ linkFails: true });
    expect(await go("employee")).toEqual({ result: "invited", role: "employee", linked: false, unused: true });
    w.linkFails = false;
    expect(await go("owner_admin")).toEqual({ result: "confirm_link", status: "invited", role: "employee" });
    expect(await go("owner_admin", "link")).toEqual({ result: "linked", role: "employee", linked: true, unused: true });
    expect(w.sent).toHaveLength(1); expect(w.added).toEqual(["sam@zz-example.test:employee"]); expect(w.memberships["new"]!.role).toBe("employee");
  });
  it("a repeat after the email went out but access failed adds access without a second email", async () => {
    const { w, go } = world({ addFails: true });
    expect(await go()).toEqual({ result: "refused", code: "ACCESS_FAILED" });
    w.addFails = false;
    expect(await go()).toEqual({ result: "added", role: "employee", linked: true, unused: true });
    expect(w.sent).toHaveLength(1);
  });
  it("adds someone who has a login from another business without emailing them", async () => {
    const { w, go } = world({ accounts: { "sam@zz-example.test": { id: "other", signedIn: true } } });
    expect(await go()).toEqual({ result: "added", role: "employee", linked: true, unused: false });
    expect(w.sent).toEqual([]);
  });
  it("refuses a login already linked to another person, a suspended one and a changed email", async () => {
    const acc = { "sam@zz-example.test": { id: "u9", signedIn: true } };
    expect(await world({ accounts: acc, memberships: { u9: { status: "active", role: "employee" } }, linked: ["u9"] }).go("employee", "link")).toEqual({ result: "refused", code: "LOGIN_LINKED_ELSEWHERE" });
    expect(await world({ accounts: acc, memberships: { u9: { status: "suspended", role: "employee" } } }).go()).toEqual({ result: "refused", code: "ACCESS_SUSPENDED" });
    expect(await world().go("employee", "invite", "other@zz-example.test")).toEqual({ result: "refused", code: "EMAIL_CHANGED" });
  });
  it("a second press once the profile is linked is refused, not repeated", async () => {
    const { w, go } = world();
    await go();
    expect(await go()).toEqual({ result: "refused", code: "ALREADY_LINKED" });
    expect(w.sent).toHaveLength(1);
  });
});

describe("what the Owner/Admin is told", () => {
  it("says what the recipient does, and tells an existing login apart", () => {
    expect(resultText({ result: "invited", role: "employee", linked: true, unused: true }, "Sam", "s@zz.test")).toContain("set their own password");
    expect(resultText({ result: "added", role: "employee", linked: true, unused: false }, "Sam", "s@zz.test")).toContain("no email was sent");
    expect(resultText({ result: "linked", role: "owner_admin", linked: true, unused: false }, "Sam", "s@zz.test")).toContain("was not changed");
    expect(resultText({ result: "invited", role: "employee", linked: false, unused: true }, "Sam", "s@zz.test")).toContain("could not be linked");
  });
});
