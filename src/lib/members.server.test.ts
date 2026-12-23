import { describe, expect, it } from "vitest";
import { inviteMemberFlow, passwordResetFlow, resendInvitationFlow, type MemberDeps, type RpcResult } from "./members.server";

/** A made-up business with in-memory answers. No email service, sign-in service or database is contacted. */
function world(o: { refuse?: string; login?: { accepted: boolean } | null; inviteFails?: boolean; target?: string | null } = {}) {
  const log: string[] = [];
  let privilegedCreated = 0;
  const deps: MemberDeps = {
    origin: "https://app.fictional.test",
    caller: {
      rpc: async (fn, args): Promise<RpcResult> => {
        log.push(`${fn}${args["_dry_run"] === true ? ":check" : ""}`);
        if (o.refuse) return { data: null, error: { message: o.refuse } };
        if (fn === "invite_member") return { data: args["_dry_run"] ? { checked: true } : { membership_id: "m-megan", employee_id: args["_employee"] }, error: null };
        return { data: o.target === undefined ? "megan@fictional.test" : o.target, error: null };
      },
      resetPassword: async (email, to) => { log.push(`reset:${email}:${to}`); return { error: null }; },
    },
    privileged: async () => {
      privilegedCreated += 1;
      return {
        loginState: async () => ({ data: o.login === undefined ? null : o.login && { id: "u-megan", accepted: o.login.accepted }, error: null }),
        sendInvite: async (email, to) => { log.push(`invite:${email}:${to}`); return { error: o.inviteFails ? { message: "smtp secret detail" } : null }; },
      };
    },
  };
  return { deps, log, created: () => privilegedCreated };
}
const megan = { tenantId: "t-1", email: "megan@fictional.test", role: "employee" as const, employeeId: "e-megan" };
const target = { tenantId: "t-1", membershipId: "m-megan" };
const welcome = "invite:megan@fictional.test:https://app.fictional.test/reset-password?welcome=1";

describe("inviting a person", () => {
  it("checks the caller, sends one activation email, then records the pending invitation linked to the profile", async () => {
    const w = world();
    expect(await inviteMemberFlow(w.deps, megan)).toEqual({ membershipId: "m-megan", emailSent: true, linked: true });
    expect(w.log).toEqual(["invite_member:check", welcome, "invite_member"]);
  });
  it("sends nothing and never reaches the privileged client when the caller is refused", async () => {
    for (const refuse of ["NOT_AUTHORISED: only an Owner/Admin can invite people", "PROFILE_LINKED: that profile is already linked to another sign-in", "ALREADY_INVITED: pending"]) {
      const w = world({ refuse });
      await expect(inviteMemberFlow(w.deps, megan)).rejects.toThrow(refuse.split(":")[0]);
      expect(w.log).toEqual(["invite_member:check"]);
      expect(w.created()).toBe(0);
    }
  });
  it("adds someone with a working sign-in without emailing them", async () => {
    const w = world({ login: { accepted: true } });
    expect((await inviteMemberFlow(w.deps, megan)).emailSent).toBe(false);
    expect(w.log).toEqual(["invite_member:check", "invite_member"]);
  });
  it("emails again when an earlier invitation elsewhere was never accepted", async () => {
    const w = world({ login: { accepted: false } });
    expect((await inviteMemberFlow(w.deps, megan)).emailSent).toBe(true);
  });
  it("adds nobody when the email cannot be sent, and hides the provider's detail", async () => {
    const w = world({ inviteFails: true });
    const err = await inviteMemberFlow(w.deps, megan).catch((e: Error) => e.message);
    expect(err).toMatch(/^INVITE_FAILED/);
    expect(err).not.toContain("smtp");
    expect(w.log).not.toContain("invite_member");
  });
});

describe("sending an invitation again", () => {
  it("emails a person who has not accepted yet", async () => {
    const w = world({ login: { accepted: false } });
    expect(await resendInvitationFlow(w.deps, target)).toEqual({ emailSent: true });
    expect(w.log).toEqual(["resend_member_invitation", welcome]);
  });
  it("does not email someone who already has a working sign-in", async () => {
    const w = world({ login: { accepted: true } });
    expect(await resendInvitationFlow(w.deps, target)).toEqual({ emailSent: false });
  });
  it("sends nothing for a withdrawn or accepted invitation, or another business's person", async () => {
    for (const refuse of ["INVITE_NOT_PENDING: only a pending invitation can be sent again", "NOT_AUTHORISED: only an Owner/Admin can manage invitations"]) {
      const w = world({ refuse });
      await expect(resendInvitationFlow(w.deps, target)).rejects.toThrow(refuse.split(":")[0]);
      expect(w.created()).toBe(0);
      expect(w.log).toHaveLength(1);
    }
  });
});

describe("password reset for a member", () => {
  it("emails the member a reset link and returns no password, link or key", async () => {
    const w = world({ login: { accepted: true } });
    const r = await passwordResetFlow(w.deps, target);
    expect(r).toEqual({ sent: "reset" });
    expect(w.log).toEqual(["member_reset_target", "reset:megan@fictional.test:https://app.fictional.test/reset-password"]);
    expect(JSON.stringify(r)).not.toMatch(/password|token|key|http/i);
  });
  it("sends the invitation instead when the person has never set a password", async () => {
    const w = world({ login: { accepted: false } });
    expect(await passwordResetFlow(w.deps, target)).toEqual({ sent: "invitation" });
    expect(w.log).toEqual(["member_reset_target", welcome]);
  });
  it("is refused for anyone who is not an Owner/Admin of that business", async () => {
    const w = world({ refuse: "NOT_AUTHORISED: only an Owner/Admin can send a password reset" });
    await expect(passwordResetFlow(w.deps, target)).rejects.toThrow("NOT_AUTHORISED");
    expect(w.created()).toBe(0);
    expect(w.log).toEqual(["member_reset_target"]);
  });
});
