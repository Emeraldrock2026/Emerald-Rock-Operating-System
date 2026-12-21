import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { CheckCircle2, Flag, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/db-errors";
import { flagInboxQuery, flagsQueryKey, myFlagsQuery, raiseFlag, resolveFlag } from "@/lib/diary-data";
import { formatDateGB, formatTimestamp, type DateOnly } from "@/lib/domain/dates";
import { flagAbout, FLAG_MAX, flagProblem, flagRecipient, myFlagLine, openFlags } from "@/lib/domain/flags";
import { myLineManagerQuery } from "@/lib/notifications-data";

const CARD = "rounded-lg border border-border bg-card p-5 shadow-card";
const PILL = (open: boolean) => `inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold ${open ? "bg-warning-surface text-warning-foreground" : "bg-success-surface text-success"}`;

function useFlagWrite<A>(tenantId: string, fn: (a: A) => Promise<void>, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { toast.success(done); after?.(); },
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => void qc.invalidateQueries({ queryKey: flagsQueryKey(tenantId) }),
  });
}

/**
 * Flag an issue to my line manager: a deliberate, separate action from the private diary. It names the one person
 * who will receive it, sends nothing outside the app, and is refused when there is no active line manager.
 */
export function FlagPanel({ tenantId, employeeId, today, timezone, ask, onAsked }: {
  tenantId: string; employeeId: string; today: DateOnly; timezone: string;
  /** A day chosen in the week view opens the form for that date. */
  ask: DateOnly | null; onAsked: () => void;
}) {
  const manager = useQuery({ ...myLineManagerQuery(tenantId, employeeId), retry: false });
  const flags = useQuery(myFlagsQuery(tenantId));
  const [own, setOwn] = useState<DateOnly | null>(null);
  const openFor = ask ?? own;
  const close = () => { setOwn(null); onAsked(); };
  const who = manager.data === undefined ? null : flagRecipient(manager.data);
  const resolve = useFlagWrite(tenantId, (f: { id: string; version: number }) => resolveFlag(tenantId, f.id, "", f.version), "Flag marked as resolved.");
  return (
    <section aria-labelledby="flag-h" className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="flag-h" className="font-display text-lg font-bold text-foreground">Flag an issue to my line manager</h3>
          <p className="mt-1 text-sm text-muted-foreground" aria-label="Who receives a flag">
            {manager.error ? "Your line manager didn't load, so a flag can't be sent just now."
              : !who ? "Checking who your line manager is…"
              : who.ok ? <>A flag goes only to <strong className="text-foreground">{who.name}</strong>, your line manager, inside Emerald Rock OS. No email is sent. Your diary notes stay private and are never included.</>
              : who.reason}
          </p>
        </div>
        <Button type="button" variant="outline" disabled={!who?.ok} onClick={() => setOwn(today)}><Flag className="size-4" aria-hidden /> Flag an issue</Button>
      </div>
      {flags.error ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
          <span>Your flags didn't load. Nothing has been changed.</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void flags.refetch()}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
        </div>
      ) : flags.data === undefined ? <p className="mt-3 text-sm text-muted-foreground">Loading your flags…</p>
        : flags.data.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">You haven't flagged anything.</p> : (
          <>
            <p className="mt-3 text-sm font-medium text-foreground">{openFlags(flags.data)} open · {flags.data.length - openFlags(flags.data)} resolved</p>
            <ul className="mt-1 divide-y divide-border" aria-label="Flags you have raised">
              {flags.data.map((f) => (
                <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block text-xs text-muted-foreground">{flagAbout(f.flagDate)} · raised {formatTimestamp(f.raisedAt, timezone)}</span>
                    <span className="block whitespace-pre-wrap break-words text-foreground">{f.message}</span>
                    <span className={`block text-xs ${f.status === "open" && !f.recipientCurrent ? "font-medium text-warning-foreground" : "text-muted-foreground"}`}>{myFlagLine(f)}</span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className={PILL(f.status === "open")}>{f.status === "open" ? "Open" : "Resolved"}</span>
                    {f.status === "open" ? <Button type="button" variant="ghost" size="sm" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: f.id, version: f.version })}>Mark as resolved</Button> : null}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      {openFor && who?.ok ? <FlagDialog key={openFor} tenantId={tenantId} today={today} date={openFor} recipient={who.name} onClose={close} /> : null}
    </section>
  );
}

function FlagDialog({ tenantId, today, date, recipient, onClose }: { tenantId: string; today: DateOnly; date: DateOnly; recipient: string; onClose: () => void }) {
  const [on, setOn] = useState<string>(date);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  // One id for this form, so pressing Send twice or retrying after a dropped connection never sends it twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const send = useFlagWrite(tenantId, () => raiseFlag(tenantId, on, message.trim(), requestId), `Flag sent to ${recipient}.`, onClose);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const p = flagProblem(message, on, today);
    setProblem(p);
    if (!p) send.mutate(undefined);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Flag an issue to {recipient}</DialogTitle>
          <DialogDescription>Only {recipient}, your line manager, will be able to read this, inside Emerald Rock OS. No email is sent. It is separate from your private diary notes.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-1.5"><Label htmlFor="flag-date">Date it is about</Label><Input id="flag-date" type="date" required className="w-44" value={on} onChange={(e) => setOn(e.target.value)} /></div>
          <div className="grid gap-1.5">
            <Label htmlFor="flag-message">Message</Label>
            <Textarea id="flag-message" required rows={4} maxLength={FLAG_MAX} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What does your line manager need to know?" />
            <p className="text-xs text-muted-foreground">{message.trim().length} of {FLAG_MAX} characters</p>
          </div>
          {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={send.isPending}>{send.isPending ? "Sending…" : `Send to ${recipient}`}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Flags raised to the signed-in person by the people they currently line manage. It sits on Notifications, so a line
 * manager with no team planning rights can still read and resolve them. The database returns nothing to anyone else.
 */
export function FlagInbox({ tenantId, timezone }: { tenantId: string; timezone: string }) {
  const q = useQuery({ ...flagInboxQuery(tenantId), retry: false });
  const [noting, setNoting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const resolve = useFlagWrite(tenantId, (f: { id: string; version: number; note: string }) => resolveFlag(tenantId, f.id, f.note, f.version), "Flag marked as resolved.", () => { setNoting(null); setNote(""); });
  if (q.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 text-sm text-destructive">
        <span>Flags from your team didn't load. Nothing has been changed.</span>
        <Button variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" aria-hidden /> Try again</Button>
      </div>
    );
  }
  if (!q.data?.length) return null;
  return (
    <section aria-labelledby="flags-h" className="space-y-3">
      <h2 id="flags-h" className="text-sm font-semibold text-foreground">Flagged to you by your team ({openFlags(q.data)} open)</h2>
      <ul className="divide-y overflow-hidden rounded-lg border border-border bg-card">
        {q.data.map((f) => (
          <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3 text-sm">
            <span className="min-w-0">
              <span className="block font-medium text-foreground">{f.from}</span>
              <span className="block text-xs text-muted-foreground">About {formatDateGB(f.flagDate)} · raised {formatTimestamp(f.raisedAt, timezone)}</span>
              <span className="mt-1 block whitespace-pre-wrap break-words text-foreground">{f.message}</span>
              {f.status === "resolved" ? <span className="block text-xs text-muted-foreground">Resolved by {f.resolvedByMe ? "you" : f.from}{f.resolutionNote ? `: ${f.resolutionNote}` : ""}</span> : null}
            </span>
            <span className="flex flex-col items-end gap-1">
              <span className={PILL(f.status === "open")}>{f.status === "open" ? "Open" : "Resolved"}</span>
              {f.status === "open" && noting !== f.id ? <Button type="button" variant="outline" size="sm" onClick={() => { setNoting(f.id); setNote(""); }}><CheckCircle2 className="size-4" aria-hidden /> Resolve</Button> : null}
            </span>
            {noting === f.id ? (
              <form className="col-span-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); resolve.mutate({ id: f.id, version: f.version, note }); }}>
                <div className="grid min-w-0 flex-1 gap-1"><Label htmlFor={`rn-${f.id}`} className="text-xs">Note for {f.from} (optional)</Label><Input id={`rn-${f.id}`} maxLength={FLAG_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></div>
                <Button type="submit" size="sm" disabled={resolve.isPending}>{resolve.isPending ? "Saving…" : "Mark as resolved"}</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setNoting(null)}>Cancel</Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Only you can read these, and only while you are that person's line manager. They are not emailed, and nobody's private diary is shown.</p>
    </section>
  );
}
