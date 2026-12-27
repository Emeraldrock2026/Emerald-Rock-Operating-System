import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { formatDateGB, formatTimestamp } from "@/lib/domain/dates";
import { gbp } from "@/lib/domain/invoice-money";
import { xeroKey, xeroProblem } from "@/lib/xero-data";
import { acceptXeroPilotPolicy, disconnectXeroPilot, readXeroPilot, startXeroPilot, xeroPilotState } from "@/lib/xero-pilot.functions";
import { pilotChecklist, pilotReady, type PilotView } from "@/lib/xero/pilot";

const CARD = "rounded-lg border border-border bg-card p-5";
const TH = "px-2 py-1.5 text-left text-xs font-semibold text-muted-foreground";
const TD = "px-2 py-1.5 align-top";
const day = (d: string | null) => (d ? formatDateGB(d) : "No date");

/**
 * The restricted pilot, shown only at a preview address to an Owner/Admin with Commercial on. It lists what is still
 * needed, and when everything is in place lets the one named person sign in, read once by hand and disconnect.
 * What Xero returns is held in this component only: it is not put in the query cache or browser storage, and it is
 * dropped when the page is left, reloaded or the business changes.
 */
export function XeroPilot({ tenantId, timeZone, enabled }: { tenantId: string; timeZone: string; enabled: boolean }) {
  const queryClient = useQueryClient();
  const readState = useServerFn(xeroPilotState);
  const start = useServerFn(startXeroPilot);
  const read = useServerFn(readXeroPilot);
  const drop = useServerFn(disconnectXeroPilot);
  const [view, setView] = useState<PilotView | null>(null);
  const accept = useServerFn(acceptXeroPilotPolicy);
  const [confirming, setConfirming] = useState(false);
  // Never pre-ticked, and cleared whenever the business or the wording on screen changes.
  const [agreed, setAgreed] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => { setView(null); setAgreed(false); setOpened(false); }, [tenantId]);
  const state = useQuery({ queryKey: [...xeroKey(tenantId), "pilot"], staleTime: 0, gcTime: 0, retry: false, enabled, queryFn: () => readState({ data: { tenantId } }) });
  const again = () => queryClient.invalidateQueries({ queryKey: [...xeroKey(tenantId), "pilot"] });

  const connect = useMutation({
    mutationFn: () => start({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) window.location.assign(r.url); else { toast.error(xeroProblem(r.code)); void again(); } },
    onError: () => toast.error(xeroProblem(null)),
  });
  const shown = state.data?.ok ? state.data.policy : null;
  const shownKey = shown ? `${shown.version}:${shown.sha256}` : "";
  useEffect(() => { setAgreed(false); setOpened(false); }, [shownKey]);
  const acceptance = useMutation({
    // The version and fingerprint sent are those of the wording on this screen; the server refuses any other.
    mutationFn: () => accept({ data: { tenantId, version: shown?.version ?? "", sha256: shown?.sha256 ?? "", confirm: true } }),
    onSuccess: (r) => { setAgreed(false); if (r.ok) toast.success("Your acceptance of the pilot notice and terms was recorded."); else toast.error(xeroProblem(r.code)); },
    onError: () => toast.error(xeroProblem(null)),
    onSettled: again,
  });
  const look = useMutation({
    mutationFn: () => read({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) { setView({ invoices: r.invoices, payments: r.payments, skippedOtherCurrency: r.skippedOtherCurrency, readAt: r.readAt, requests: r.requests }); } else { setView(null); toast.error(xeroProblem(r.code)); } },
    onError: () => { setView(null); toast.error(xeroProblem(null)); },
    onSettled: again,
  });
  const disconnect = useMutation({
    mutationFn: () => drop({ data: { tenantId } }),
    onSuccess: (r) => {
      setConfirming(false); setView(null);
      if (!r.ok) toast.error(xeroProblem(r.code));
      else if (r.confirmedByXero) toast.success("Pilot disconnected. Xero confirmed and the stored sign-in was removed.");
      else toast.warning("Pilot disconnected here and the stored sign-in was removed, but Xero didn't confirm. Remove this app under Connected apps in Xero as well.");
    },
    onError: () => toast.error(xeroProblem(null)),
    onSettled: again,
  });

  // Away from a preview address, or for anyone the server refuses, the pilot is not mentioned at all.
  if (!state.data?.ok) return null;
  const r = state.data.readiness;
  const policy = state.data.policy;
  const canAccept = !!policy && r.policyPublished && !r.policyAccepted && r.namedPerson && r.host === "trusted";
  const steps = pilotChecklist(r);
  const ready = pilotReady(r);
  const open = view ? view.invoices.filter((i) => i.amount_due > 0) : [];
  const outstanding = Math.round(open.reduce((a, i) => a + i.amount_due, 0) * 100) / 100;

  return (
    <section className={CARD} aria-label="Restricted pilot">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <h2 className="font-display text-base font-bold text-foreground">Restricted Pilot (Preview Only)</h2>
        {r.connected ? <StatusBadge tone="ok">Signed In, Read-Only</StatusBadge> : ready ? <StatusBadge tone="pending">Ready To Connect</StatusBadge> : <StatusBadge tone="paused">Locked</StatusBadge>}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        For one named person, in one named business, reading one named Xero organisation. Invoices and payments are read only when you ask, shown on this screen and not saved, so nothing appears in Finance, cash, exports, River or the published site. It is separate from the connection above.
      </p>

      <h3 className="mt-4 text-sm font-semibold text-foreground">{ready ? "Everything Needed Is In Place" : "Still Needed Before It Can Be Used"}</h3>
      <ul className="mt-2 space-y-1.5 text-sm" aria-label="Pilot requirements">
        {steps.map((s) => (
          <li key={s.key} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
            <span className={s.done ? "font-semibold text-success" : "font-semibold text-warning-foreground"}>{s.done ? "Done" : "Needed"}</span>
            <span className={s.done ? "text-muted-foreground" : "text-foreground"}>{s.label}</span>
          </li>
        ))}
      </ul>
      {r.missingIds.length ? (
        <p className="mt-2 text-sm text-muted-foreground">Server settings still to save, each as an exact lower-case id (never a name): {r.missingIds.map((m, i) => <span key={m}>{i ? ", " : ""}<code className="font-mono text-foreground">{m}</code></span>)}.</p>
      ) : null}
      {!r.switchOn ? <p className="mt-2 text-sm text-muted-foreground">The pilot is switched off. Hosting answers, the pilot's final notice and terms, and a separate decision to switch it on are still required; nothing here contacts Xero until then.</p> : null}

      {policy ? (
        <div className="mt-4 rounded-md border border-border p-4" role="group" aria-label="Pilot notice and terms">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <h3 className="text-sm font-semibold text-foreground">Pilot Privacy Notice And Internal Terms</h3>
            {r.policyAccepted ? <StatusBadge tone="ok">Accepted By You</StatusBadge> : r.policyPublished ? <StatusBadge tone="pending">Awaiting Your Acceptance</StatusBadge> : <StatusBadge tone="paused">Draft For Review</StatusBadge>}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            This text is for the restricted pilot only. It is separate from the ordinary Xero connection's notice further down this page: accepting one never counts for the other, and it applies to this business alone.
          </p>
          {r.policyPublished ? null : (
            <p role="note" className="mt-3 rounded-md border border-warning-foreground/40 bg-warning-surface p-3 text-sm text-warning-foreground">
              <span className="font-semibold">Draft For Review: Not In Force.</span> This wording has not been reviewed or approved, is not legal advice, and nobody can accept it yet.
              {policy.openItems ? ` ${policy.openItems} ${policy.openItems === 1 ? "item" : "items"} in square brackets ${policy.openItems === 1 ? "is" : "are"} still to be settled.` : ""}
              {!r.policyStore ? " Its acceptance storage has not been added to the database." : ""}
            </p>
          )}
          <details className="mt-3 text-sm" onToggle={(e) => { if (e.currentTarget.open) setOpened(true); }}>
            <summary className="cursor-pointer font-semibold text-foreground">{r.policyPublished ? "Read The Pilot Notice And Terms" : "Read The Draft"} (Version {policy.version})</summary>
            <div className="mt-3 space-y-4">
              <p className="font-semibold text-foreground">{policy.title}</p>
              {policy.sections.map((section) => (
                <div key={section.heading}>
                  <h4 className="font-semibold text-foreground">{section.heading}</h4>
                  {section.paragraphs.map((text) => <p key={text} className="mt-1 text-muted-foreground">{text}</p>)}
                </div>
              ))}
              <p className="break-all text-xs text-muted-foreground">Fingerprint of this exact wording: <span className="font-mono">{policy.sha256}</span></p>
            </div>
          </details>
          {r.policyAccepted ? (
            <p className="mt-3 text-sm text-muted-foreground">You accepted version {policy.version} for this business{policy.acceptedAt ? ` on ${formatTimestamp(policy.acceptedAt, timeZone)}` : ""}. A new version would need reading and accepting again.</p>
          ) : null}
          {canAccept ? (
            <div className="mt-4 space-y-3 text-sm">
              {!opened ? <p className="text-muted-foreground">Open and read the notice and terms above before accepting.</p> : null}
              <label className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
                <input type="checkbox" className="mt-1" checked={agreed} disabled={!opened} onChange={(e) => setAgreed(e.target.checked)} />
                <span>I have read version {policy.version} of the pilot notice and internal terms and accept them myself, for this business and this pilot only.</span>
              </label>
              <Button size="sm" disabled={!opened || !agreed || acceptance.isPending} onClick={() => acceptance.mutate()}>{acceptance.isPending ? "Recording…" : "Record My Acceptance Of The Pilot Terms"}</Button>
            </div>
          ) : null}
          {r.policyPublished && !r.policyAccepted && !canAccept ? <p className="mt-3 text-sm text-muted-foreground">Only the named person can accept, at the preview address registered with Xero.</p> : null}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {!r.connected ? <Button size="sm" disabled={!ready || connect.isPending} onClick={() => connect.mutate()}>{connect.isPending ? "Opening Xero…" : "Connect Pilot To Xero"}</Button> : null}
        {r.connected ? <Button size="sm" disabled={!ready || look.isPending} onClick={() => look.mutate()}>{look.isPending ? "Reading From Xero…" : "Read Invoices And Payments Now"}</Button> : null}
        {r.connected ? <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>Disconnect Pilot</Button> : null}
        {view ? <Button size="sm" variant="outline" onClick={() => setView(null)}>Clear From Screen</Button> : null}
      </div>
      {r.connected ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Signed in {r.authorisedAt ? formatTimestamp(r.authorisedAt, timeZone) : "at an unknown time"}. Last read: {r.lastReadAt ? formatTimestamp(r.lastReadAt, timeZone) : "never"}.
          {!ready ? " Reading is switched off because something above is still needed; disconnecting still works." : ""}
        </p>
      ) : null}
      {r.connected && r.lastError ? <p role="alert" className="mt-2 text-sm text-warning-foreground">Last problem: {xeroProblem(r.lastError)}</p> : null}

      {view ? (
        <div className="mt-4 space-y-4 text-sm" aria-label="Pilot read result">
          <p role="status" className="rounded-md border border-border bg-muted/40 p-3 text-foreground">
            Read {formatTimestamp(view.readAt, timeZone)} using {view.requests} {view.requests === 1 ? "request" : "requests"} to Xero: {view.invoices.length} sales {view.invoices.length === 1 ? "invoice" : "invoices"}, {view.payments.length} {view.payments.length === 1 ? "payment" : "payments"}; {gbp(outstanding)} outstanding on {open.length}.
            {view.skippedOtherCurrency ? ` ${view.skippedOtherCurrency} not in GBP left out.` : ""} Shown on this screen only and not saved: leaving or reloading the page removes it.
          </p>
          <div>
            <h3 className="font-semibold text-foreground">Sales Invoices</h3>
            {view.invoices.length ? (
              <div className="mt-1 overflow-x-auto rounded-md border border-border">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr><th className={TH}>Number</th><th className={TH}>Contact</th><th className={TH}>Status</th><th className={TH}>Date</th><th className={TH}>Due</th><th className={`${TH} text-right`}>Total</th><th className={`${TH} text-right`}>Outstanding</th></tr></thead>
                  <tbody>
                    {view.invoices.map((i) => (
                      <tr key={i.xero_invoice_id} className="border-t border-border">
                        <td className={TD}>{i.invoice_number || "No number"}</td><td className={`${TD} break-words`}>{i.contact_name || "No contact"}</td>
                        <td className={TD}>{i.status === "PAID" ? "Paid" : "Authorised"}</td><td className={TD}>{day(i.issue_date)}</td><td className={TD}>{day(i.due_date)}</td>
                        <td className={`${TD} text-right tabular-nums`}>{gbp(i.total)}</td><td className={`${TD} text-right tabular-nums`}>{gbp(i.amount_due)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="mt-1 text-muted-foreground">Xero returned no GBP sales invoices that are authorised or paid.</p>}
          </div>
          <div>
            <h3 className="font-semibold text-foreground">Payments</h3>
            {view.payments.length ? (
              <div className="mt-1 overflow-x-auto rounded-md border border-border">
                <table className="w-full min-w-[480px] text-sm">
                  <thead><tr><th className={TH}>Date</th><th className={TH}>Invoice</th><th className={TH}>Reference</th><th className={`${TH} text-right`}>Amount</th></tr></thead>
                  <tbody>
                    {view.payments.map((p) => (
                      <tr key={p.xero_payment_id} className="border-t border-border">
                        <td className={TD}>{day(p.payment_date)}</td><td className={TD}>{view.invoices.find((i) => i.xero_invoice_id === p.xero_invoice_id)?.invoice_number || "No number"}</td>
                        <td className={`${TD} break-words`}>{p.reference || "No reference"}</td><td className={`${TD} text-right tabular-nums`}>{gbp(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="mt-1 text-muted-foreground">Xero returned no authorised payments against those invoices.</p>}
          </div>
        </div>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect the pilot from Xero?</AlertDialogTitle>
            <AlertDialogDescription>This removes the pilot's stored sign-in and asks Xero to remove the connection and revoke it. No invoices or payments were saved, so there is nothing else to remove. Nothing in Xero is changed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep It</AlertDialogCancel>
            <AlertDialogAction disabled={disconnect.isPending} onClick={(e) => { e.preventDefault(); disconnect.mutate(); }}>{disconnect.isPending ? "Disconnecting…" : "Disconnect Pilot"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
