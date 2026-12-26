import { decideInvite, normaliseEmail, type InviteMode, type InviteResult as EmployeeInviteResult } from "@/lib/domain/login-access";
import type { MembershipStatus, TenantRole } from "@/lib/domain/permissions";


/**
 * Invitations, repeat invitations and password reset requests for the people of one business.
 *
 * Order matters: the signed-in caller is checked by the database first, and only then is the privileged client
 * created to send an email. Nothing here returns, logs or stores a password, a sign-in link or a key.
 */
export interface RpcResult { data: unknown; error: { message: string } | null }
export interface CallerSide {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<RpcResult>;
  resetPassword(email: string, redirectTo: string): Promise<{ error: { message: string } | null }>;
}
export interface PrivilegedSide {
  loginState(email: string): Promise<RpcResult>;
  sendInvite(email: string, redirectTo: string): Promise<{ error: { message: string } | null }>;
}
export interface MemberDeps {
  caller: CallerSide;
  /** Created lazily, so a refused caller never reaches the privileged client. */
  privileged: () => Promise<PrivilegedSide>;
  origin: string;
}
export type MemberRole = "owner_admin" | "resource_manager" | "employee";

const ok = (r: RpcResult): unknown => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const welcomeLink = (origin: string) => `${origin}/reset-password?welcome=1`;
const resetLink = (origin: string) => `${origin}/reset-password`;

async function accepted(p: PrivilegedSide, email: string): Promise<{ exists: boolean; accepted: boolean }> {
  const s = ok(await p.loginState(email));
  if (!s) return { exists: false, accepted: false };
  return { exists: true, accepted: record(s)["accepted"] === true };
}

export interface InviteInput { tenantId: string; email: string; role: MemberRole; employeeId?: string | undefined }
export interface InviteResult { membershipId: string | null; emailSent: boolean; linked: boolean }

export async function inviteMemberFlow(deps: MemberDeps, input: InviteInput): Promise<InviteResult> {
  const args = { _tenant: input.tenantId, _email: input.email, _role: input.role, _employee: input.employeeId ?? null };
  // Every rule that can be checked before an email leaves: who is asking, the profile link, an existing invitation.
  ok(await deps.caller.rpc("invite_member", { ...args, _dry_run: true }));

  const privileged = await deps.privileged();
  const login = await accepted(privileged, input.email);
  let emailSent = false;
  if (!login.accepted) {
    const sent = await privileged.sendInvite(input.email, welcomeLink(deps.origin));
    if (sent.error) throw new Error("INVITE_FAILED: the invitation email could not be sent. Nobody was added.");
    emailSent = true;
  }
  const saved = record(ok(await deps.caller.rpc("invite_member", { ...args, _dry_run: false })));
  const id = saved["membership_id"];
  return { membershipId: typeof id === "string" ? id : null, emailSent, linked: !!input.employeeId };
}

export interface MemberTarget { tenantId: string; membershipId: string }

/** A pending invitation again. Someone who already has a working sign-in is not emailed: they only need to sign in. */
export async function resendInvitationFlow(deps: MemberDeps, input: MemberTarget): Promise<{ emailSent: boolean }> {
  const email = ok(await deps.caller.rpc("resend_member_invitation", { _tenant: input.tenantId, _membership: input.membershipId }));
  if (typeof email !== "string" || !email) throw new Error("INVITE_NOT_PENDING: only a pending invitation can be sent again");
  const privileged = await deps.privileged();
  const login = await accepted(privileged, email);
  if (login.accepted) return { emailSent: false };
  const sent = await privileged.sendInvite(email, welcomeLink(deps.origin));
  if (sent.error) throw new Error("INVITE_FAILED: the invitation email could not be sent. The invitation is still pending.");
  return { emailSent: true };
}

/** A password reset email for a member of the caller's own business. The link goes only to that person's inbox. */
export async function passwordResetFlow(deps: MemberDeps, input: MemberTarget): Promise<{ sent: "reset" | "invitation" }> {
  const email = ok(await deps.caller.rpc("member_reset_target", { _tenant: input.tenantId, _membership: input.membershipId }));
  if (typeof email !== "string" || !email) throw new Error("MEMBER_NOT_FOUND: that person is not in this business");
  const privileged = await deps.privileged();
  const login = await accepted(privileged, email);
  if (!login.accepted) {
    // They have never set a password, so a reset has nothing to reset: the invitation is what lets them choose one.
    const sent = await privileged.sendInvite(email, welcomeLink(deps.origin));
    if (sent.error) throw new Error("INVITE_FAILED: the invitation email could not be sent.");
    return { sent: "invitation" };
  }
  const sent = await deps.caller.resetPassword(email, resetLink(deps.origin));
  if (sent.error) throw new Error("RESET_FAILED: the password reset email could not be sent.");
  return { sent: "reset" };
}

/** Everything the invitation needs from outside, so the order of steps can be tested without a database or an email provider. */
export interface InvitePorts {
  isAdmin(): Promise<boolean>;
  person(): Promise<{ active: boolean; user_id: string | null; email: string | null; version: number } | null>;
  account(email: string): Promise<{ id: string; signedIn: boolean } | null>;
  membership(userId: string): Promise<{ status: MembershipStatus; role: TenantRole } | null>;
  linkedElsewhere(userId: string): Promise<boolean>;
  sendInvite(email: string): Promise<{ id: string } | null>;
  /** "ok", "exists" when access was added by someone else meanwhile, or "failed". */
  addAccess(email: string, role: TenantRole): Promise<"ok" | "exists" | "failed">;
  /** Links only a profile that is still unlinked and unchanged. */
  link(userId: string, version: number): Promise<boolean>;
}

/**
 * Gives one existing person a login. Checks run first and nothing is changed unless they all pass; each later step can be
 * repeated safely: a second attempt finds the login or the access already there and offers to link it instead of inviting again.
 */
export async function runEmployeeInvite(p: InvitePorts, input: { email: string; role: TenantRole; mode: InviteMode }): Promise<EmployeeInviteResult> {
  const admin = await p.isAdmin();
  if (!admin) return { result: "refused", code: "NOT_AUTHORISED" };
  const person = await p.person();
  const email = normaliseEmail(person?.email ?? "");
  const account = person && email ? await p.account(email) : null;
  const [membership, linkedElsewhere] = account ? await Promise.all([p.membership(account.id), p.linkedElsewhere(account.id)]) : [null, false];
  const d = decideInvite({ admin, person, email: input.email, mode: input.mode, account: !!account, membership, linkedElsewhere });
  if (d.step === "refuse") return { result: "refused", code: d.code };
  if (d.step === "confirm_link") return { result: "confirm_link", status: d.status, role: d.role };
  if (d.step === "link") {
    const linked = await p.link(account!.id, person!.version);
    return { result: "linked", role: membership!.role, linked, unused: !account!.signedIn };
  }
  let userId = account?.id ?? null;
  if (d.step === "invite_new") {
    const sent = await p.sendInvite(email);
    if (!sent) return { result: "refused", code: "INVITE_FAILED" };
    userId = sent.id;
  }
  const added = await p.addAccess(email, input.role);
  if (added === "exists") {
    const now = await p.membership(userId!);
    return now && (now.status === "active" || now.status === "invited") ? { result: "confirm_link", status: now.status, role: now.role } : { result: "refused", code: "ACCESS_FAILED" };
  }
  if (added === "failed") return { result: "refused", code: "ACCESS_FAILED" };
  const linked = await p.link(userId!, person!.version);
  return { result: d.step === "invite_new" ? "invited" : "added", role: input.role, linked, unused: d.step === "invite_new" ? true : !account!.signedIn };
}
