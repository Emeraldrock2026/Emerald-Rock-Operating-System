import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { XeroPilot } from "@/components/finance/xero-pilot";
import { NotPermitted } from "@/components/app/not-permitted";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { friendlyError } from "@/lib/db-errors";
import { formatTimestamp } from "@/lib/domain/dates";
import { canSeeFinance } from "@/lib/domain/navigation";
import { useTenant } from "@/lib/use-tenant";
import { acceptXeroPolicy, chooseXeroOrganisation, disconnectXero, startXero, xeroSetupState } from "@/lib/xero.functions";
import { XERO_POLICY } from "@/lib/xero/policy";
import { xeroConnectionQuery, xeroKey, xeroProblem } from "@/lib/xero-data";
import { XERO_CALLBACK_PATH, XERO_SCOPES, type XeroSetting } from "@/lib/xero/oauth";

export const Route = createFileRoute("/_authenticated/t/$tenantId/settings/xero")({
  head: () => ({
    meta: [
      { title: "Xero — Emerald Rock OS" },
      { name: "description", content: "Connect this business to its Xero organisation, read-only." },
      { property: "og:title", content: "Xero — Emerald Rock OS" },
      { property: "og:description", content: "Connect this business to its Xero organisation, read-only." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: XeroGate,
});

function XeroGate() {
  const { ctx } = useTenant();
  if (!canSeeFinance(ctx.access)) {
    return <NotPermitted title="The Xero Connection Is For Owner/Admins">Only an Owner/Admin of this business, with Commercial switched on, can connect or disconnect Xero.</NotPermitted>;
  }
  return <XeroSettings />;
}

const CARD = "rounded-lg border border-border bg-card p-5";
const H2 = "font-display text-base font-bold text-foreground";
const WHAT: Record<XeroSetting, string> = {
  XERO_CLIENT_ID: "the Client id of your Xero app",
  XERO_CLIENT_SECRET: "a Client secret generated in your Xero app",
  XERO_REDIRECT_URI: "the callback address shown below, exactly",
  XERO_TOKEN_KEY: "a long random key used to protect stored tokens (at least 32 characters)",
};

function XeroSettings() {
  const { tenantId, ctx } = useTenant();
  const timeZone = ctx.tenant?.timezone ?? "Europe/London";
  const queryClient = useQueryClient();
  const readSetup = useServerFn(xeroSetupState);
  const start = useServerFn(startXero);
  const choose = useServerFn(chooseXeroOrganisation);
  const drop = useServerFn(disconnectXero);
  const accept = useServerFn(acceptXeroPolicy);
  const [agreed, setAgreed] = useState(false);
  const setup = useQuery({ queryKey: [...xeroKey(tenantId), "setup"], staleTime: 0, gcTime: 0, queryFn: () => readSetup({ data: { tenantId } }) });
  const connection = useQuery(xeroConnectionQuery(tenantId));
  const [confirming, setConfirming] = useState(false);
  const again = () => queryClient.invalidateQueries({ queryKey: xeroKey(tenantId) });

  const connect = useMutation({
    mutationFn: () => start({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) window.location.assign(r.url); else toast.error(xeroProblem(r.code)); },
    onError: () => toast.error(xeroProblem(null)),
  });
  const pick = useMutation({
    mutationFn: (xeroTenantId: string) => choose({ data: { tenantId, xeroTenantId } }),
    onSuccess: (r) => { if (r.ok) toast.success("Organisation chosen. Refresh from Finance to read its invoices."); else toast.error(xeroProblem(r.code)); },
    onError: () => toast.error(xeroProblem(null)),
    onSettled: again,
  });
  const disconnect = useMutation({
    mutationFn: () => drop({ data: { tenantId } }),
    onSuccess: (r) => {
      setConfirming(false);
      if (!r.ok) toast.error(xeroProblem(r.code));
      else if (r.confirmedByXero) toast.success("Disconnected. Xero confirmed and the stored copy was removed.");
      else toast.warning("Disconnected here and the stored copy was removed, but Xero didn't confirm. Remove this app under Connected apps in Xero as well.");
    },
    onError: () => toast.error(xeroProblem(null)),
    onSettled: again,
  });

  const acceptance = useMutation({
    mutationFn: () => accept({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) toast.success("Your acceptance was recorded."); else toast.error(xeroProblem(r.code)); },
    onError: () => toast.error(xeroProblem(null)),
    onSettled: again,
  });

  const state = setup.data?.ok ? setup.data : null;
  const s = state?.setup ?? null;
  const here = typeof window === "undefined" ? "" : `${window.location.origin}${XERO_CALLBACK_PATH}`;
  const configured = !!s && !s.missing.length && !s.redirectProblem;
  const published = !!state && state.policy.status === "published" && state.policy.publishedInDatabase;
  const ready = configured && !!state && state.released && state.controlsInstalled && state.policy.accepted;
  const waiting = !state ? [] : [
    ...(state.released ? [] : ["the connection has not been released for use"]),
    ...(state.controlsInstalled ? [] : ["the safeguards are not yet in the database"]),
    ...(published ? [] : ["the privacy notice and terms are still a draft"]),
    ...(published && !state.policy.accepted ? ["you have not accepted the privacy notice and terms"] : []),
    ...(configured ? [] : ["the setup below is not finished"]),
  ];
  const c = connection.data;

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Xero" description="A read-only link to this business's Xero organisation. It reads sales invoices and payments; it never creates, changes or sends anything in Xero." />

      <section className={CARD} aria-label="Connection">
        <h2 className={H2}>Connection</h2>
        {connection.isLoading || setup.isLoading ? <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
          : connection.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(connection.error)}</p>
          : !c ? (
            <div className="mt-3 space-y-3 text-sm">
              <StatusBadge tone="pending">Not connected</StatusBadge>
              <p className="text-muted-foreground">You will sign in at Xero and tick one organisation. This app asks only to read invoices and payments ({XERO_SCOPES.replace("offline_access ", "")}) and to stay connected.</p>
              <Button disabled={!ready || connect.isPending} onClick={() => connect.mutate()}>{connect.isPending ? "Opening Xero…" : "Connect To Xero"}</Button>
              {!ready && waiting.length ? <p className="text-muted-foreground">Connecting is switched off because {waiting.join("; ")}.</p> : null}
            </div>
          ) : c.status === "pending" ? (
            <div className="mt-3 space-y-3 text-sm">
              <StatusBadge tone="paused">Signed in: choose the organisation</StatusBadge>
              <p className="text-muted-foreground">Only organisations ticked in this sign-in are listed. Choose the one that is this business. Any others are unlinked from this app.</p>
              <ul className="space-y-2" aria-label="Organisations authorised in this sign-in">
                {c.candidates.map((o) => (
                  <li key={o.xeroTenantId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border p-3">
                    <span className="min-w-0 break-words font-medium text-foreground">{o.name || "Unnamed organisation"}</span>
                    <Button size="sm" disabled={pick.isPending} onClick={() => pick.mutate(o.xeroTenantId)} aria-label={`Use ${o.name || "this organisation"} for this business`}>Use This Organisation</Button>
                  </li>
                ))}
              </ul>
              <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>Cancel And Disconnect</Button>
            </div>
          ) : (
            <div className="mt-3 space-y-3 text-sm">
              {c.status === "connected" ? <StatusBadge tone="ok">Connected, read-only</StatusBadge> : <StatusBadge tone="paused">Needs connecting again</StatusBadge>}
              <dl className="grid gap-3 sm:grid-cols-2">
                <div><dt className="text-xs text-muted-foreground">Xero Organisation</dt><dd className="break-words font-medium text-foreground">{c.organisation || "Unnamed organisation"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Authorised</dt><dd>{formatTimestamp(c.authorisedAt, timeZone)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Last Successful Refresh</dt><dd>{c.lastSuccessAt ? formatTimestamp(c.lastSuccessAt, timeZone) : "Never"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Permissions Granted</dt><dd className="break-words">{c.scopes || "Not reported"}</dd></div>
              </dl>
              {c.lastError ? <p role="alert" className="text-warning-foreground">Last problem{c.lastErrorAt ? ` (${formatTimestamp(c.lastErrorAt, timeZone)})` : ""}: {xeroProblem(c.lastError)}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm"><Link to="/t/$tenantId/finance" params={{ tenantId }} search={{ view: "xero" }}>Open Xero Reconciliation</Link></Button>
                <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>Disconnect</Button>
              </div>
              <p className="text-muted-foreground">To use a different organisation, disconnect first. A connection is never switched to another organisation on its own.</p>
            </div>
          )}
      </section>

      <XeroPilot tenantId={tenantId} timeZone={timeZone} enabled={setup.isFetched} />

      <section className={CARD} aria-label="Release and safeguards">
        <h2 className={H2}>Release And Safeguards</h2>
        <p className="mt-2 text-sm text-muted-foreground">Signing in to Xero, choosing an organisation and refreshing are refused by the server until all four are in place. Disconnecting is always available.</p>
        {state ? (
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">Release</dt><dd className="mt-1">{state.released ? <StatusBadge tone="ok">Released</StatusBadge> : <StatusBadge tone="paused">Not Released</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Safeguards In The Database</dt><dd className="mt-1">{state.controlsInstalled ? <StatusBadge tone="ok">Installed</StatusBadge> : <StatusBadge tone="paused">Not Installed</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Privacy Notice And Terms</dt><dd className="mt-1">{published ? <StatusBadge tone="ok">Published</StatusBadge> : <StatusBadge tone="paused">Draft For Review</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Your Acceptance</dt><dd className="mt-1">{state.policy.accepted ? <StatusBadge tone="ok">Recorded</StatusBadge> : <StatusBadge tone="pending">Not Recorded</StatusBadge>}</dd></div>
          </dl>
        ) : null}
      </section>

      <section className={CARD} aria-label="Privacy notice and terms">
        <h2 className={H2}>Privacy Notice And Terms</h2>
        {published ? null : (
          <p role="note" className="mt-3 rounded-md border border-warning-foreground/40 bg-warning-surface p-3 text-sm text-warning-foreground">
            <span className="font-semibold">Draft For Review: Not In Force.</span> This wording has not been reviewed or approved, is not legal advice, and nobody can accept it yet. Items in square brackets are still to be confirmed.
          </p>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-foreground">{published ? "Read" : "Read The Draft"} (Version {XERO_POLICY.version})</summary>
          <div className="mt-3 space-y-4">
            {XERO_POLICY.sections.map((section) => (
              <div key={section.heading}>
                <h3 className="font-semibold text-foreground">{section.heading}</h3>
                {section.paragraphs.map((text) => <p key={text} className="mt-1 text-muted-foreground">{text}</p>)}
              </div>
            ))}
          </div>
        </details>
        {published && state && !state.policy.accepted ? (
          <div className="mt-4 space-y-3 text-sm">
            <label className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
              <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>I have read this privacy notice and these terms and accept them for this business.</span>
            </label>
            <Button size="sm" disabled={!agreed || acceptance.isPending} onClick={() => acceptance.mutate()}>{acceptance.isPending ? "Recording…" : "Record My Acceptance"}</Button>
          </div>
        ) : null}
      </section>

      <section className={CARD} aria-label="Setup">
        <h2 className={H2}>Setup</h2>
        {setup.data && !setup.data.ok ? <p role="alert" className="mt-2 text-sm text-destructive">{xeroProblem(setup.data.code)}</p> : null}
        {s ? (
          <div className="mt-3 space-y-3 text-sm">
            {configured ? <StatusBadge tone="ok">Settings Saved</StatusBadge> : <StatusBadge tone="paused">Not Set Up Yet</StatusBadge>}
            {s.missing.length ? (
              <div>
                <p className="text-foreground">Still needed in the project's secrets:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{s.missing.map((m) => <li key={m}><code className="font-mono text-foreground">{m}</code>: {WHAT[m]}</li>)}</ul>
              </div>
            ) : null}
            {s.redirectProblem ? <p role="alert" className="text-warning-foreground">The saved callback address can't be used. {s.redirectProblem}</p> : null}
            {s.redirectUri && !s.redirectProblem && here && s.redirectUri !== here ? <p className="text-warning-foreground">The saved callback address is {s.redirectUri}, which is not the address you are using now. Connect from that address, or change the saved value and the one in Xero to match.</p> : null}
          </div>
        ) : null}
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>At developer.xero.com, create an app of type <span className="text-foreground">Web app</span> for this business's use.</li>
          <li>Give it this redirect URI, exactly, with no trailing slash: <code className="break-all font-mono text-foreground">{here || `https://your-address${XERO_CALLBACK_PATH}`}</code>. It must start with https and match character for character in Xero and in the saved setting.</li>
          <li>In the Xero app's Configuration, copy the Client id and generate a Client secret.</li>
          <li>In this project's Settings &gt; Secrets, save <code className="font-mono text-foreground">XERO_CLIENT_ID</code>, <code className="font-mono text-foreground">XERO_CLIENT_SECRET</code> and <code className="font-mono text-foreground">XERO_REDIRECT_URI</code> (the address above). <code className="font-mono text-foreground">XERO_TOKEN_KEY</code> protects stored tokens and is created for you; changing it later means connecting again.</li>
          <li>Come back here and choose Connect to Xero. Sign in as a Xero user of the organisation and tick only that organisation.</li>
        </ol>
        <p className="mt-3 text-sm text-muted-foreground">The secret and tokens stay on the server. They are never shown here, sent to the browser or written to logs.</p>
      </section>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect from Xero?</AlertDialogTitle>
            <AlertDialogDescription>This removes the stored tokens and the read-only copy of Xero invoices and payments from this app, and asks Xero to remove the connection. {state?.controlsInstalled ? "Xero balances chosen for the cash forecast are removed with it." : "Xero balances already chosen for the cash forecast stay listed as disconnected until you remove them in Finance."} Nothing in Xero is changed, and your manually recorded invoices, receipts and cash position are untouched.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep It</AlertDialogCancel>
            <AlertDialogAction disabled={disconnect.isPending} onClick={(e) => { e.preventDefault(); disconnect.mutate(); }}>{disconnect.isPending ? "Disconnecting…" : "Disconnect"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
