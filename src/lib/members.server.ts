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
