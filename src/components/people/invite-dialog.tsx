import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TenantRole } from "@/lib/domain/permissions";
import { ROLE_LABEL } from "@/lib/labels";
import { friendlyError } from "@/lib/db-errors";
import { inviteMember } from "@/lib/members.functions";

export interface InvitePerson { id: string; full_name: string; email: string | null; user_id: string | null }
const NONE = "none";
const ROLE_HINT: Record<TenantRole, string> = {
  owner_admin: "For directors: everything in this business, including fees, people and settings.",
  resource_manager: "Plans people and work. Fees and budgets only if you switch that on afterwards.",
  employee: "Their own time, expenses and space, and only the projects they are put on.",
};

/**
 * Invites someone to sign in. The person chooses their own password from the emailed link; nothing here sets or shows one.
 * `person` fixes the invitation to one People profile; otherwise an unlinked profile can be picked, or none.
 * Opened by its `trigger`, or by the caller through `open` (then `onClose` says whether an invitation was sent).
 * Nothing is sent until "Send invitation" is pressed.
 */
export function InviteDialog({ tenantId, people, person, trigger, open: openProp, onClose }: { tenantId: string; people?: InvitePerson[] | undefined; person?: InvitePerson | undefined; trigger?: ReactNode; open?: boolean; onClose?: (sent: boolean) => void }) {
  const qc = useQueryClient();
  const invite = useServerFn(inviteMember);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const [email, setEmail] = useState(person?.email ?? "");
  const [role, setRole] = useState<TenantRole>("employee");
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unlinked = (people ?? []).filter((p) => !p.user_id);
  const typed = email.trim().toLowerCase();
  const matching = typed ? unlinked.find((p) => (p.email ?? "").toLowerCase() === typed) : undefined;
  const profile = person ? person.id : picked ?? matching?.id ?? NONE;
  const reset = () => { setEmail(person?.email ?? ""); setRole("employee"); setPicked(null); setError(null); };
  const close = (sent: boolean) => { setOwnOpen(false); reset(); onClose?.(sent); };
  const m = useMutation({
    mutationFn: () => invite({ data: { tenantId, email, role, ...(profile !== NONE ? { employeeId: profile } : {}) } }),
    onSuccess: (r) => {
      toast.success(r.emailSent ? `Invitation sent to ${email.trim()}. It stays pending until they sign in.` : `${email.trim()} already has a sign-in, so no email was sent. They'll see this business next time they sign in.`);
      close(true);
      void qc.invalidateQueries({ queryKey: ["tenant", tenantId] });
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); if (!m.isPending) m.mutate(); };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setOwnOpen(true); else if (!m.isPending) close(false); }}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{person ? `Invite ${person.full_name}` : "Invite A Person"}</DialogTitle>
          <DialogDescription>They get an email with a link to choose their own password. You never see or set it.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="invite-role">Role</Label>
            <Select value={role} onValueChange={(r) => setRole(r as TenantRole)}>
              <SelectTrigger id="invite-role"><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(ROLE_LABEL) as TenantRole[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{ROLE_HINT[role]}</p>
          </div>
          {person ? (
            <p className="text-sm text-muted-foreground">This sign-in will be linked to {person.full_name}'s profile in People.</p>
          ) : people ? (
            <div className="space-y-1.5">
              <Label htmlFor="invite-profile">Profile In People</Label>
              <Select value={profile} onValueChange={setPicked}>
                <SelectTrigger id="invite-profile"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No profile yet</SelectItem>
                  {unlinked.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {matching && picked === null ? `${matching.full_name} has this email, so their profile is selected.` : "Link an existing profile so their hours, leave and onboarding belong to this sign-in. You can also link it later from their record."}
              </p>
            </div>
          ) : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={m.isPending} onClick={() => close(false)}>Cancel</Button>
            <Button type="submit" disabled={m.isPending || !email.trim()}>{m.isPending ? "Sending…" : "Send Invitation"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
