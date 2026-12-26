/** Rules for giving a person on People a login to the OS. The server re-checks every one of these (members.server.ts). */
import type { MembershipStatus, TenantRole } from "@/lib/domain/permissions";

export type LoginState = "profile_only" | "invited" | "active" | "suspended" | "removed";
export interface MemberLite { user_id: string; email: string; status: MembershipStatus; role: TenantRole }
interface PersonLite { id: string; email: string | null; user_id: string | null; active: boolean }

export const LOGIN_LABEL: Record<LoginState, string> = {
  profile_only: "Profile only",
  invited: "Invitation pending",
  active: "Login active",
  suspended: "Login suspended",
  removed: "Login removed",
};
export const LOGIN_TONE: Record<LoginState, "ok" | "pending" | "paused" | "off"> = {
  profile_only: "off", invited: "pending", active: "ok", suspended: "paused", removed: "off",
};

/** What each role lets a person do, shown wherever a role is chosen for an invitation. */
export const ROLE_ACCESS: Record<TenantRole, string> = {
  employee: "Their own hours, timesheets and My space, and only the projects they are assigned to.",
  resource_manager: "Elevated access: sees everyone on People and plans their work. No fees or budgets unless that is granted separately in Settings › Users.",
  owner_admin: "Full access: every project, enquiry, person and HR record, finance, settings and users. Give this only to directors.",
};
export const isElevated = (r: TenantRole) => r !== "employee";

export const normaliseEmail = (s: string) => s.trim().toLowerCase();
export const isEmail = (s: string) => s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

/** A linked profile follows its login's membership; a link whose membership has gone reads as removed. */
export function loginState(p: Pick<PersonLite, "user_id">, members: readonly MemberLite[]): LoginState {
  if (!p.user_id) return "profile_only";
  return members.find((m) => m.user_id === p.user_id)?.status ?? "removed";
}

/** A current login in this business with the profile's email that no profile uses yet: offer to link it rather than invite again. */
export function matchingMember(p: PersonLite, members: readonly MemberLite[], people: readonly PersonLite[]): MemberLite | null {
  if (p.user_id || !p.email) return null;
  const email = normaliseEmail(p.email);
  const m = members.find((x) => x.email === email && (x.status === "active" || x.status === "invited"));
  return m && !people.some((o) => o.user_id === m.user_id) ? m : null;
}

export const canInvite = (p: PersonLite) => p.active && !p.user_id;

export type RefusalCode =
  | "NOT_AUTHORISED" | "PERSON_NOT_FOUND" | "PERSON_INACTIVE" | "ALREADY_LINKED" | "EMAIL_MISSING" | "EMAIL_INVALID" | "EMAIL_CHANGED"
  | "ACCESS_SUSPENDED" | "LOGIN_LINKED_ELSEWHERE" | "NO_LOGIN_TO_LINK" | "INVITE_FAILED" | "ACCESS_FAILED";

export const REFUSAL_TEXT: Record<RefusalCode, string> = {
  NOT_AUTHORISED: "Only an Owner/Admin of this business can invite people.",
  PERSON_NOT_FOUND: "That person isn't in this business any more. Refresh the page.",
  PERSON_INACTIVE: "This person is marked inactive. Reactivate their profile before inviting them.",
  ALREADY_LINKED: "This profile already has a login linked. Manage its access in Settings › Users.",
  EMAIL_MISSING: "Add this person's work email to their profile first.",
  EMAIL_INVALID: "Enter a full work email address, such as name@company.co.uk.",
  EMAIL_CHANGED: "This person's email was changed while you were inviting them. Check it and try again.",
  ACCESS_SUSPENDED: "A login with this email is suspended in this business. Reactivate it in Settings › Users, then link it here.",
  LOGIN_LINKED_ELSEWHERE: "The login with this email is already linked to another person in this business. Check which profile is right before changing anything.",
  NO_LOGIN_TO_LINK: "There is no current login with this email in this business to link. Invite them instead.",
  INVITE_FAILED: "The invitation email could not be sent, so no access was given. Nothing else changed; try again.",
  ACCESS_FAILED: "Access could not be added. The profile is unchanged; try again.",
};

export type InviteMode = "invite" | "link";
export interface InviteFacts {
  admin: boolean;
  person: { active: boolean; user_id: string | null; email: string | null } | null;
  /** The email the Owner/Admin saw when they pressed the button. */
  email: string;
  mode: InviteMode;
  account: boolean;
  membership: { status: MembershipStatus; role: TenantRole } | null;
  linkedElsewhere: boolean;
}
export type InviteStep =
  | { step: "refuse"; code: RefusalCode }
  | { step: "invite_new" }      // no login anywhere: send the set-up email, add access, link
  | { step: "add_existing" }    // a login exists (another business, or removed here): add access, link, no email
  | { step: "confirm_link"; status: MembershipStatus; role: TenantRole }  // already has access here: ask before linking
  | { step: "link" };           // explicit link, role untouched

export function decideInvite(f: InviteFacts): InviteStep {
  const no = (code: RefusalCode): InviteStep => ({ step: "refuse", code });
  if (!f.admin) return no("NOT_AUTHORISED");
  if (!f.person) return no("PERSON_NOT_FOUND");
  if (!f.person.active) return no("PERSON_INACTIVE");
  if (f.person.user_id) return no("ALREADY_LINKED");
  if (!f.person.email) return no("EMAIL_MISSING");
  const email = normaliseEmail(f.person.email);
  if (!isEmail(email)) return no("EMAIL_INVALID");
  if (email !== normaliseEmail(f.email)) return no("EMAIL_CHANGED");
  const m = f.membership;
  const current = m && (m.status === "active" || m.status === "invited") ? m : null;
  if (m?.status === "suspended") return no("ACCESS_SUSPENDED");
  if (current && f.linkedElsewhere) return no("LOGIN_LINKED_ELSEWHERE");
  if (f.mode === "link") return current ? { step: "link" } : no("NO_LOGIN_TO_LINK");
  if (current) return { step: "confirm_link", status: current.status, role: current.role };
  return f.account ? { step: "add_existing" } : { step: "invite_new" };
}

export type InviteResult =
  | { result: "refused"; code: RefusalCode }
  | { result: "confirm_link"; status: MembershipStatus; role: TenantRole }
  | { result: "invited" | "added" | "linked"; role: TenantRole; linked: boolean; /** the login has never been used to sign in */ unused: boolean };

const ROLE_NAME: Record<TenantRole, string> = { owner_admin: "Owner/Admin", resource_manager: "Resource Manager", employee: "Employee" };

/** What happened and what the recipient does next, in plain words. */
export function resultText(r: Extract<InviteResult, { linked: boolean }>, name: string, email: string): string {
  const role = ROLE_NAME[r.role];
  const main =
    r.result === "invited" ? `Invitation email sent to ${email}. ${name} follows the link in it to set their own password, then signs in with ${role} access.`
    : r.result === "added" ? (r.unused
        ? `${email} was already sent a set-up email that hasn't been used, so no new email was sent. ${name} can use that link, or “Forgot your password?” on the sign-in page, and will have ${role} access.`
        : `${email} already has a login, so no email was sent. ${name} signs in with their existing password and will see this business with ${role} access.`)
    : `${name}'s profile is now linked to the login ${email}. Its role (${role}) was not changed.`;
  return r.linked ? main : `${main} The profile could not be linked to the login yet: open Invite to OS again to link it.`;
}
