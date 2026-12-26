import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useId, useRef, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { MembershipStatus, TenantRole } from "@/lib/domain/permissions";
import { canInvite, isElevated, isEmail, LOGIN_LABEL, LOGIN_TONE, matchingMember, normaliseEmail, REFUSAL_TEXT, resultText, ROLE_ACCESS, type InviteMode, type LoginState, type MemberLite } from "@/lib/domain/login-access";
import { MEMBERSHIP_STATUS_LABEL, ROLE_LABEL } from "@/lib/labels";
import { friendlyError, StaleRecordError } from "@/lib/db-errors";
import { inviteEmployeeToOs } from "@/lib/members.functions";

export function LoginBadge({ state }: { state: LoginState }) {
  return <StatusBadge tone={LOGIN_TONE[state]}>{LOGIN_LABEL[state]}</StatusBadge>;
}

/** Role choice with what the role lets the person do; anything above Employee is called out. */
export function RolePicker({ value, onChange, disabled }: { value: TenantRole; onChange: (r: TenantRole) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Role</Label>
      <Select value={value} onValueChange={(r) => onChange(r as TenantRole)} disabled={disabled ?? false}>
        <SelectTrigger id={id} aria-describedby={`${id}-d`}><SelectValue /></SelectTrigger>
        <SelectContent>{(["employee", "resource_manager", "owner_admin"] as const).map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent>
      </Select>
      <p id={`${id}-d`} className={isElevated(value) ? "rounded-md bg-warning-surface p-2 text-xs text-warning-foreground" : "text-xs text-muted-foreground"}>{ROLE_ACCESS[value]}</p>
    </div>
  );
}

interface Person { id: string; full_name: string; email: string | null; user_id: string | null; active: boolean; version: number }

/** "Invite to OS" for one existing, active, unlinked person. Owner/Admins only; the server checks again. */
export function InviteToOs({ tenantId, person, members, people }: { tenantId: string; person: Person; members: readonly MemberLite[]; people: readonly Person[] }) {
  const qc = useQueryClient();
  const invite = useServerFn(inviteEmployeeToOs);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TenantRole>("employee");
  const [confirm, setConfirm] = useState<{ status: MembershipStatus; role: TenantRole } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Held from the first press until the answer is back, so two presses in the same instant still make one request.
  const busy = useRef(false);

  const start = (o: boolean) => {
    setOpen(o);
    if (!o) return;
    const m = matchingMember(person, members, people);
    setEmail(person.email ?? ""); setRole("employee"); setError(null); setDone(null);
    setConfirm(m ? { status: m.status, role: m.role } : null);
  };

  const run = useMutation({
    mutationFn: async (mode: InviteMode) => {
      const next = normaliseEmail(email);
      if (next !== normaliseEmail(person.email ?? "")) {
        // The work email is part of the profile: save it there first, so the profile and the login always agree.
        const { data, error: e } = await supabase.from("employees").update({ email: next }).eq("id", person.id).eq("version", person.version).select("id");
        if (e) throw e;
        if (!data?.length) throw new StaleRecordError();
        await qc.invalidateQueries({ queryKey: ["tenant", tenantId, "employees"] });
      }
      return invite({ data: { tenantId, employeeId: person.id, email: next, role, mode } });
    },
    onSuccess: (r) => {
      if (r.result === "refused") { setError(REFUSAL_TEXT[r.code]); return; }
      if (r.result === "confirm_link") { setError(null); setConfirm({ status: r.status, role: r.role }); return; }
      if (r.result !== "invited" && r.result !== "added" && r.result !== "linked") { setError("Something unexpected came back, so nothing is confirmed. Refresh the page and check this person's status."); return; }
      setError(null); setDone(resultText(r, person.full_name, normaliseEmail(email)));
      // Only the lists that show logins: refreshing the whole business would redraw the page and lose this message.
      for (const k of ["employees", "access-members", "members", "linkable-members"]) void qc.invalidateQueries({ queryKey: ["tenant", tenantId, k] });
    },
    onError: (e) => setError(friendlyError(e)),
  });

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (busy.current || run.isPending) return;
    if (!isEmail(normaliseEmail(email))) { setError(REFUSAL_TEXT.EMAIL_INVALID); return; }
    setError(null);
    busy.current = true;
    run.mutate(confirm ? "link" : "invite", { onSettled: () => { busy.current = false; } });
  };
  const changeEmail = (v: string) => { setEmail(v); setConfirm(null); setError(null); };
  // Once invited the person no longer qualifies, but the open dialog stays so its confirmation can be read.
  if (!canInvite(person) && !open) return null;

  return (
    <Dialog open={open} onOpenChange={start}>
      {canInvite(person) ? <DialogTrigger asChild><Button size="sm" variant="outline">Invite to OS</Button></DialogTrigger> : null}
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Invite {person.full_name} to OS</DialogTitle>
          <DialogDescription>Gives this person their own login. Their profile, history and hours stay exactly as they are.</DialogDescription>
        </DialogHeader>
        {done ? (
          <>
            <p role="status" className="rounded-md bg-success-surface p-3 text-sm text-success">{done}</p>
            <DialogFooter><Button onClick={() => setOpen(false)}>Done</Button></DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor={`inv-${person.id}`}>Work email</Label>
              <Input id={`inv-${person.id}`} type="email" inputMode="email" autoComplete="off" value={email} disabled={run.isPending} onChange={(e) => changeEmail(e.target.value)} />
              <p className="text-xs text-muted-foreground">{person.email ? "Taken from their profile. Changing it here also changes it on the profile." : "Their profile has no email yet. The one you enter is saved to the profile."}</p>
            </div>
            {confirm ? (
              <div role="status" className="space-y-1 rounded-md border border-border bg-muted p-3 text-sm">
                <p className="font-semibold text-foreground">This email already has a login in this business.</p>
                <p>{ROLE_LABEL[confirm.role]}, {MEMBERSHIP_STATUS_LABEL[confirm.status].toLowerCase()}. Linking joins that login to this profile. No email is sent and the role is not changed; change it in Settings › Users if needed.</p>
              </div>
            ) : (
              <>
                <RolePicker value={role} onChange={setRole} disabled={run.isPending} />
                <p className="text-xs text-muted-foreground">They receive an email with a link to set their own password. You never see or set it. If they already have a login, no email is sent and they sign in as usual.</p>
              </>
            )}
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={run.isPending || !email.trim()}>{run.isPending ? "Working…" : confirm ? "Link existing login" : "Send invitation"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
