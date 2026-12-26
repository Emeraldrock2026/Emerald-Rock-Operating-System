import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenant } from "@/lib/use-tenant";
import { can, type MembershipStatus, type TenantRole } from "@/lib/domain/permissions";
import { formatTimestamp } from "@/lib/domain/dates";
import { MEMBERSHIP_STATUS_LABEL, ROLE_LABEL } from "@/lib/labels";
import { friendlyError, StaleRecordError } from "@/lib/db-errors";
import { resendInvitation, sendMemberPasswordReset } from "@/lib/members.functions";
import { InviteDialog } from "@/components/people/invite-dialog";
import { employeesQuery, membersQuery } from "@/lib/people";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/users")({
  head: () => ({
    meta: [
      { title: "Users — Emerald Rock OS" },
      { name: "description", content: "Invite people and manage their access." },
      { property: "og:title", content: "Users — Emerald Rock OS" },
      { property: "og:description", content: "Invite people and manage their access." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: UsersPage,
});

const STATUS_TONE: Record<MembershipStatus, "ok" | "pending" | "paused" | "off"> = {
  active: "ok", invited: "pending", suspended: "paused", removed: "off",
};

function UsersPage() {
  const { ctx, tenantId, user } = useTenant();
  const qc = useQueryClient();
  const allowed = ctx.access ? can(ctx.access, "tenant.users.manage") : false;
  const members = useQuery({ ...membersQuery(tenantId), enabled: allowed });
  const people = useQuery({ ...employeesQuery(tenantId), enabled: allowed });
  const resendFn = useServerFn(resendInvitation);
  const resetFn = useServerFn(sendMemberPasswordReset);
  const refresh = () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "members"] });
  const resend = useMutation({
    mutationFn: (v: { id: string; email: string }) => resendFn({ data: { tenantId, membershipId: v.id } }),
    onSuccess: (r, v) => toast.success(r.emailSent ? `Invitation sent again to ${v.email}.` : `${v.email} already has a sign-in, so no email was sent. They only need to sign in.`),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });
  const revoke = useMutation({
    mutationFn: async (v: { id: string; email: string }) => {
      const { error } = await supabase.rpc("revoke_member_invitation", { _tenant: tenantId, _membership: v.id });
      if (error) throw error;
    },
    onSuccess: (_r, v) => toast.success(`Invitation for ${v.email} withdrawn.`),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: refresh,
  });
  const reset = useMutation({
    mutationFn: (v: { id: string; email: string }) => resetFn({ data: { tenantId, membershipId: v.id } }),
    onSuccess: (r, v) => toast.success(r.sent === "reset" ? `Password reset email sent to ${v.email}.` : `${v.email} hasn't chosen a password yet, so their invitation was sent again.`),
    onError: (e) => toast.error(friendlyError(e)),
  });
  const commercialOn = ctx.enabledModules.includes("commercial");
  const tz = ctx.tenant!.timezone;

  const update = useMutation({
    mutationFn: async (v: { id: string; version: number; patch: { role?: TenantRole; status?: MembershipStatus; commercial_access?: boolean } }) => {
      const { data, error } = await supabase.from("tenant_memberships").update(v.patch).eq("id", v.id).eq("version", v.version).select("id");
      if (error) throw error;
      if (!data?.length) throw new StaleRecordError();
    },
    onSuccess: () => toast.success("Access updated."),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tenant", tenantId, "members"] }),
  });

  if (!allowed) {
    return <PageHeader title="Users" description="Only an Owner/Admin can manage users." />;
  }

  const confirmStatus = (id: string, version: number, status: MembershipStatus, email: string) => {
    const verb = status === "suspended" ? "Suspend" : status === "removed" ? "Remove" : "Reactivate";
    if (window.confirm(`${verb} access for ${email}? This takes effect immediately.`)) update.mutate({ id, version, patch: { status } });
  };

  return (
    <div className="max-w-6xl">
      <PageHeader title="Users" description="People with access to this business." actions={<InviteDialog tenantId={tenantId} people={people.data} trigger={<Button>Invite Person</Button>} />} />
      {members.isPending ? <p className="text-sm text-muted-foreground">Loading users…</p> : null}
      {members.isError ? <p role="alert" className="text-sm text-destructive">{friendlyError(members.error)}</p> : null}
      {members.data ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead><TableHead>Profile</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead>
                <TableHead>Fee Access</TableHead><TableHead>Invited</TableHead><TableHead>Activated</TableHead>
                <TableHead><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.map((m) => {
                const self = m.user_id === user.id;
                const busy = update.isPending || resend.isPending || revoke.isPending || reset.isPending;
                const profile = people.data?.find((p) => p.user_id === m.user_id);
                return (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{m.email}{self ? <span className="ml-1 text-xs text-muted-foreground">(you)</span> : null}</TableCell>
                    <TableCell className="text-sm">{profile ? profile.full_name : <span className="text-muted-foreground">Not linked</span>}</TableCell>
                    <TableCell>
                      {self || m.status === "removed" ? ROLE_LABEL[m.role] : (
                        <Select value={m.role} disabled={busy} onValueChange={(r) => update.mutate({ id: m.id, version: m.version, patch: { role: r as TenantRole } })}>
                          <SelectTrigger className="h-8 w-44" aria-label={`Role for ${m.email}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {(Object.keys(ROLE_LABEL) as TenantRole[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                    </TableCell>
                    <TableCell><StatusBadge tone={STATUS_TONE[m.status]}>{MEMBERSHIP_STATUS_LABEL[m.status]}</StatusBadge></TableCell>
                    <TableCell>
                      {m.role === "owner_admin" ? "Always" : m.role === "employee" ? "Never" : (
                        <span className="flex items-center gap-2">
                          <Switch checked={m.commercial_access} disabled={busy || self} aria-label={`Fee and budget access for ${m.email}`}
                            onCheckedChange={(c) => update.mutate({ id: m.id, version: m.version, patch: { commercial_access: c } })} />
                          {!commercialOn ? <span className="text-xs text-muted-foreground">Module off</span> : null}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{formatTimestamp(m.invited_at, tz)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{m.activated_at ? formatTimestamp(m.activated_at, tz) : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {self ? null : m.status === "invited" ? (
                        <>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => resend.mutate({ id: m.id, email: m.email })}>Resend Invitation</Button>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Withdraw the invitation for ${m.email}? They will not be able to open this business.`)) revoke.mutate({ id: m.id, email: m.email }); }}>Withdraw Invitation</Button>
                        </>
                      ) : m.status === "active" ? (
                        <>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Email ${m.email} a link to choose a new password?`)) reset.mutate({ id: m.id, email: m.email }); }}>Send Password Reset</Button>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirmStatus(m.id, m.version, "suspended", m.email)}>Suspend</Button>
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirmStatus(m.id, m.version, "removed", m.email)}>Remove</Button>
                        </>
                      ) : m.status === "suspended" ? (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirmStatus(m.id, m.version, "active", m.email)}>Reactivate</Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">An invitation stays pending until the person signs in; you can send it again or withdraw it. People choose their own password from the emailed link, and it is never shown here. Removed people and withdrawn invitations can be invited again, and their past changes stay in the history.</p>
    </div>
  );
}
