import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { InviteDialog, type InvitePerson } from "@/components/people/invite-dialog";
import { MEMBERSHIP_STATUS_LABEL } from "@/lib/labels";

interface Member { user_id: string; email: string; status: keyof typeof MEMBERSHIP_STATUS_LABEL }
const usersLink = "font-medium text-primary underline-offset-4 hover:underline";

/**
 * Owner/Admin only: whether a person has a sign-in, and the one sensible next step. A pending, active, suspended or
 * removed sign-in is never invited again from here, and an email that already has access is linked, not invited twice.
 */
export function SignInStatus({ tenantId, person, members, onRecord = false, actionsOnly = false }: { tenantId: string; person: InvitePerson & { active: boolean }; members: Member[]; onRecord?: boolean; actionsOnly?: boolean }) {
  const m = person.user_id ? members.find((x) => x.user_id === person.user_id) : undefined;
  if (m) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {actionsOnly ? null : <span>Sign-in: {MEMBERSHIP_STATUS_LABEL[m.status].toLowerCase()}</span>}
        {m.status === "active" || m.status === "invited" ? (
          <Link to="/t/$tenantId/settings/users" params={{ tenantId }} className={usersLink} aria-label={`${m.status === "active" ? "Password reset" : "Resend or withdraw"} for ${person.full_name} in Settings, Users`}>
            {m.status === "active" ? "Password Reset In Settings > Users" : "Resend or withdraw in Settings > Users"}
          </Link>
        ) : null}
      </div>
    );
  }
  if (!person.active) return null;
  const email = (person.email ?? "").trim().toLowerCase();
  const match = email ? members.find((x) => x.status !== "removed" && x.email.toLowerCase() === email) : undefined;
  if (match) {
    return (
      <div className="mt-1 space-y-1 text-xs text-muted-foreground">
        <div>No sign-in linked</div>
        <div>
          {match.email} already has access ({MEMBERSHIP_STATUS_LABEL[match.status].toLowerCase()}).{" "}
          {onRecord ? <span className="font-medium">Select their email in Linked login above</span> : <Link to="/t/$tenantId/people/$employeeId" params={{ tenantId, employeeId: person.id }} className={usersLink} aria-label={`Link ${person.full_name} to their existing sign-in`}>
            Link It On Their Record
          </Link>}{" "}
          instead of inviting again.
        </div>
      </div>
    );
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>{person.user_id ? "Linked login unavailable" : "No sign-in"}</span>
      {email && !person.user_id ? <InviteDialog tenantId={tenantId} person={person} trigger={<Button variant="outline" size="sm" className="h-7 px-2 text-xs" aria-label={`Invite ${person.full_name} to sign in`}>Invite</Button>} /> : null}
    </div>
  );
}

