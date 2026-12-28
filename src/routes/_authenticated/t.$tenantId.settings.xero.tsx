import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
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
    return <NotPermitted title="The Xero Connection Is For The Verified Owner">Only the verified owner of this business can connect, disconnect, refresh or manage Xero.</NotPermitted>;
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
  const setup = useQuery({ queryKey: [...xeroKey(tenantId), "setup"], staleTime: 0, gcTime: 0, refetchOnWindowFocus: "always", refetchOnReconnect: "always", queryFn: () => readSetup({ data: { tenantId } }) });
  // Where this page is actually open. Read after mount, so the first paint never guesses.
  const [where, setWhere] = useState<{ origin: string; embedded: boolean } | null>(null);
  useEffect(() => {
    let embedded = true;
    try { embedded = window.self !== window.top; } catch { embedded = true; }
    setWhere({ origin: window.location.origin, embedded });
  }, []);
  // The database's own record of the verified owner. Anything else, a missing answer included, is treated as not the owner.
  const isOwner = setup.data?.ok === true && (setup.data as { owner?: boolean }).owner === true;
  const connection = useQuery({ ...xeroConnectionQuery(tenantId), enabled: isOwner });
  const [confirming, setConfirming] = useState(false);
  const again = () => queryClient.invalidateQueries({ queryKey: xeroKey(tenantId) });

  const connect = useMutation({
    mutationFn: () => start({ data: { tenantId } }),
    onSuccess: (r) => { if (r.ok) window.location.assign(r.url); else toast.error(xeroProblem(r.code)); },
    onError: () => toast.error(xeroProblem(null)),
  });
  const pick = useMutation({
    mutationFn: (xeroTenantId: string) => choose({ data: { tenantId, xeroTenantId } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(xeroProblem(r.code));
      else if (r.leftLinked) toast.warning(`Organisation confirmed. ${r.leftLinked === 1 ? "One other organisation that was" : `${r.leftLinked} other organisations that were`} already linked to this app at Xero ${r.leftLinked === 1 ? "was" : "were"} left as ${r.leftLinked === 1 ? "it was" : "they were"} and will never be read. Remove ${r.leftLinked === 1 ? "it" : "them"} under Connected apps in Xero if not wanted.`);
      else toast.success("Organisation confirmed. Refresh from Finance to read its invoices.");
    },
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
  // An answer without the reason (an older server during an update) is read from the yes/no alone: never more open.
  const release: "open" | "off" | "address" = !state ? "off" : state.released ? "open" : (state as { release?: string }).release === "address" ? "address" : "off";
  // The dedicated address is taken only from the saved callback, and only when that is a clean https callback of this app.
  const dedicated = ((): string | null => {
    if (!s?.redirectUri || s.redirectProblem) return null;
    try {
      const u = new URL(s.redirectUri);
      return u.protocol === "https:" && u.pathname === XERO_CALLBACK_PATH && !u.search && !u.hash && !u.username && !u.password ? u.origin : null;
    } catch { return null; }
  })();
  const elsewhere = !!where && !!dedicated && where.origin !== dedicated;
  const embedded = !!where?.embedded;
  const dedicatedLink = dedicated && /^[0-9a-f-]{36}$/i.test(tenantId) ? `${dedicated}/t/${tenantId}/settings/xero` : null;
  const openThere = !!dedicatedLink && release !== "off" && (release === "address" || elsewhere || embedded);
  const published = !!state && state.policy.status === "published" && state.policy.publishedInDatabase;
  // An answer without the identity part (an older server during an update) is treated as not saved: closed, never open.
  const identity = (state as { identity?: { saved: boolean; namedPerson: boolean; namedBusiness: boolean } } | null)?.identity ?? { saved: false, namedPerson: false, namedBusiness: false };
  const named = identity.saved && identity.namedPerson && identity.namedBusiness;
  const ready = configured && !!state && state.released && state.controlsInstalled && state.policy.accepted && named && !embedded;
  const waiting = !state ? [] : [
    ...(release === "off" ? ["the connection has not been released for use"] : []),
    ...(release === "address" ? ["it is released for the dedicated Xero preview address only, and this page was not opened there"] : []),
    ...(release === "open" && embedded ? ["Xero's sign-in cannot run inside another page's frame"] : []),
    ...(state.controlsInstalled ? [] : ["the safeguards are not yet in the database"]),
    ...(identity.saved ? [] : ["the verified business and Xero organisation are not saved on the server"]),
    ...(identity.saved && !named ? ["the connection is limited to one named owner in one verified business"] : []),
    ...(published ? [] : ["the privacy notice and terms are awaiting approval and are not in force"]),
    ...(published && !state.policy.accepted ? ["you have not accepted the privacy notice and terms"] : []),
    ...(configured ? [] : ["the setup below is not finished"]),
  ];
  const c = connection.data;
  const steps: { label: string; done: boolean; note: string }[] = !state ? [] : [
    { label: "Xero App Settings Saved", done: configured, note: "Client id, secret, callback address and token key, in the Setup section below." },
    { label: "Verified Business, Owner And Organisation Saved", done: named, note: identity.saved ? (named ? "You are the named owner in the verified business." : "Saved, but for a different person or business.") : "Held as server settings; matched by exact identifier, never by name." },
    { label: "Safeguards In The Database", done: state.controlsInstalled, note: "Request limits, audit trail and acceptance records." },
    { label: "Privacy Notice And Terms Published", done: published, note: published ? `Version ${state.policy.version}.` : `Version ${state.policy.version} is awaiting approval.` },
    { label: "Your Own Acceptance Recorded", done: state.policy.accepted, note: "Personal to you and this business; never recorded for you." },
    { label: "Connection Released For Use", done: state.released, note: release === "address" ? "Released, but only for the dedicated Xero preview address. This page was not opened there." : "A separate decision, made on the server." },
    { label: "Signed In And Organisation Confirmed", done: c?.status === "connected", note: "Sign in at Xero, tick only this business's organisation, then confirm it here." },
    { label: "First Refresh Read", done: !!c?.lastSuccessAt, note: "In Finance > Xero Reconciliation. Refreshing is always manual." },
  ];
  const next = steps.findIndex((x) => !x.done);

  if (state && !isOwner) {
    return (
      <div className="max-w-3xl space-y-5">
        <PageHeader title="Xero" description="A read-only link to this business's Xero organisation." />
        <section className={CARD} aria-label="Owner only" role="note">
          <h2 className={H2}>Managed By The Verified Owner Only</h2>
          <p className="mt-2 text-sm text-muted-foreground">Only the verified owner of this business can connect, authorise, refresh, disconnect or manage Xero, and only they can see what was read from it. Nothing about the connection or from Xero is shown to anyone else, here, in Finance or in the cash forecast.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Xero" description="A read-only link to this business's Xero organisation. It reads sales invoices and payments; it never creates, changes or sends anything in Xero." />

      {steps.length ? (
        <section className={CARD} aria-label="Setup steps">
          <h2 className={H2}>Setup Steps</h2>
          <p className="mt-2 text-sm text-muted-foreground">{next === -1 ? "Everything is in place." : `${steps.filter((x) => x.done).length} of ${steps.length} done. Each step is separate; finishing one never completes the next.`}</p>
          <ol className="mt-3 space-y-2 text-sm">
            {steps.map((x, i) => (
              <li key={x.label} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
                <span className="mt-0.5">{x.done ? <StatusBadge tone="ok">Done</StatusBadge> : i === next ? <StatusBadge tone="paused">Next</StatusBadge> : <StatusBadge tone="pending">To Do</StatusBadge>}</span>
                <span className="min-w-0"><span className="font-medium text-foreground">{i + 1}. {x.label}</span><span className="block text-muted-foreground">{x.note}</span></span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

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
              {openThere && dedicatedLink ? (
                <div role="note" aria-label="Dedicated Xero preview" className="space-y-2 rounded-md border border-border bg-muted/40 p-3">
                  <p className="text-foreground">{embedded ? "This page is open inside another page's frame." : "This page is not open at the dedicated Xero preview address."} The connection works only in its own tab at that address. You may be asked to sign in there once; the link returns you to this page.</p>
                  <Button asChild size="sm" variant="outline"><a href={dedicatedLink} target="_blank" rel="noopener noreferrer">Open Dedicated Xero Preview</a></Button>
                  <p className="break-all text-xs text-muted-foreground">{dedicatedLink}</p>
                </div>
              ) : null}
              {!ready ? <Button variant="ghost" size="sm" disabled={setup.isFetching} onClick={() => void again()}>{setup.isFetching ? "Checking…" : "Check Again"}</Button> : null}
            </div>
          ) : c.status === "pending" ? (
            <div className="mt-3 space-y-3 text-sm">
              <StatusBadge tone="paused">Signed in: confirm the organisation</StatusBadge>
              <p className="text-muted-foreground">Only the organisation verified for this business can be confirmed. Another organisation first linked in this sign-in is unlinked from this app; one that was already linked is left as it was and never read.</p>
              <ul className="space-y-2" aria-label="Organisations authorised in this sign-in">
                {c.candidates.map((o) => (
                  <li key={o.xeroTenantId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border p-3">
                    <span className="min-w-0 break-words font-medium text-foreground">{o.name || "Unnamed organisation"}</span>
                    {o.verified ? <Button size="sm" disabled={pick.isPending} onClick={() => pick.mutate(o.xeroTenantId)} aria-label={`Use ${o.name || "this organisation"} for this business`}>Use This Organisation</Button>
                      : <span className="text-xs text-muted-foreground">{o.existing ? "Not this business: left as it was" : "Not this business: will be unlinked"}</span>}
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

      <section className={CARD} aria-label="Release and safeguards">
        <h2 className={H2}>Release And Safeguards</h2>
        <p className="mt-2 text-sm text-muted-foreground">Signing in to Xero, choosing an organisation and refreshing are refused by the server until all five are in place. Disconnecting is always available to the verified owner, and to nobody else.</p>
        {state ? (
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">Release</dt><dd className="mt-1">{state.released ? <StatusBadge tone="ok">Released</StatusBadge> : release === "address" ? <StatusBadge tone="paused">Released For Another Address</StatusBadge> : <StatusBadge tone="paused">Not Released</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Safeguards In The Database</dt><dd className="mt-1">{state.controlsInstalled ? <StatusBadge tone="ok">Installed</StatusBadge> : <StatusBadge tone="paused">Not Installed</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Verified Business, Owner And Organisation</dt><dd className="mt-1">{named ? <StatusBadge tone="ok">Matched</StatusBadge> : identity.saved ? <StatusBadge tone="paused">Not You Or Not This Business</StatusBadge> : <StatusBadge tone="paused">Not Saved</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Privacy Notice And Terms</dt><dd className="mt-1">{published ? <StatusBadge tone="ok">Published</StatusBadge> : <StatusBadge tone="paused">Awaiting Approval</StatusBadge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Your Acceptance</dt><dd className="mt-1">{state.policy.accepted ? <StatusBadge tone="ok">Recorded</StatusBadge> : <StatusBadge tone="pending">Not Recorded</StatusBadge>}</dd></div>
          </dl>
        ) : null}
      </section>

      <section className={CARD} aria-label="Privacy notice and terms">
        <h2 className={H2}>Privacy Notice And Terms</h2>
        {published ? null : (
          <p role="note" className="mt-3 rounded-md border border-warning-foreground/40 bg-warning-surface p-3 text-sm text-warning-foreground">
            <span className="font-semibold">Awaiting Approval: Not In Force.</span> This is the proposed final wording for the ongoing connection. It has not been approved or published, is not legal advice, and nobody can accept it yet. Accepting any other Xero notice in this app does not count as accepting this one.
          </p>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-foreground">{published ? "Read" : "Read The Proposed Wording"} (Version {XERO_POLICY.version})</summary>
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

      <XeroPilot tenantId={tenantId} timeZone={timeZone} enabled={setup.isFetched && isOwner} />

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
