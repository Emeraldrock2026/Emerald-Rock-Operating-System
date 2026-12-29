import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { CenteredPanel } from "@/components/app/centered-panel";
import { completeXero } from "@/lib/xero.functions";
import { completeXeroPilot } from "@/lib/xero-pilot.functions";
import { completeXeroPnl } from "@/lib/xero-pnl.functions";
import { XERO_PNL_STATE_PREFIX } from "@/lib/xero/pnl";
import { xeroProblem } from "@/lib/xero-data";
import { XERO_CALLBACK_PATH } from "@/lib/xero/oauth";
import { XERO_PILOT_STATE_PREFIX } from "@/lib/xero/pilot";

/**
 * Where Xero sends the owner back. The code and state are removed from the address as soon as the page runs, then
 * handed to the server once, whether or not the sign-in succeeds;
 * the server decides which business they belong to from the stored state, never from this page.
 */
export const Route = createFileRoute("/_authenticated/xero/callback")({
  validateSearch: (search: Record<string, unknown>): { code?: string; state?: string; error?: string } => {
    const pick = (k: string) => (typeof search[k] === "string" && search[k] ? { [k]: String(search[k]).slice(0, 2000) } : {});
    return { ...pick("code"), ...pick("state"), ...pick("error") };
  },
  head: () => ({
    meta: [
      { title: "Connecting Xero — Emerald Rock OS" },
      { name: "description", content: "Finishing the read-only Xero connection." },
      { property: "og:title", content: "Connecting Xero — Emerald Rock OS" },
      { property: "og:description", content: "Finishing the read-only Xero connection." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: XeroCallback,
});

function XeroCallback() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const complete = useServerFn(completeXero);
  const completePilot = useServerFn(completeXeroPilot);
  const completePnl = useServerFn(completeXeroPnl);
  const started = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const { code, state, error } = search;
    // Xero's one-time code and state leave the address bar and this tab's history before anything else happens, so a
    // failed or refused sign-in never leaves them on screen, in a bookmark or in a link someone copies.
    if (typeof window !== "undefined" && window.location.search) window.history.replaceState(window.history.state, "", XERO_CALLBACK_PATH);
    if (error || !code || !state) {
      setProblem(state?.startsWith(XERO_PNL_STATE_PREFIX) ? (error === "access_denied" ? "You cancelled at Xero, so the Profit & Loss permission was not added. The existing Xero connection is unchanged." : "Xero didn't send back what was needed, so the Profit & Loss permission was not added. The existing Xero connection is unchanged.") : error === "access_denied" ? "You cancelled the Xero sign-in, so nothing was connected." : "Xero didn't send back what was needed, so nothing was connected. Start again from Settings > Xero.");
      return;
    }
    // A sign-in started to add the Profit & Loss permission is finished only by its own entry point. If it fails, the
    // existing connection is untouched and the owner is returned to the Profit & Loss screen's own message.
    if (state.startsWith(XERO_PNL_STATE_PREFIX)) {
      void completePnl({ data: { code, state } }).then(
        (r) => { if (r.ok) void navigate({ to: "/t/$tenantId/finance", params: { tenantId: r.tenantId }, search: { view: "pnl" }, replace: true }); else setProblem(`${xeroProblem(r.code)} The existing Xero connection, its copy of invoices and payments and the cash forecast are unchanged.`); },
        () => setProblem(`${xeroProblem(null)} The existing Xero connection is unchanged.`),
      );
      return;
    }
    // A sign-in started by the restricted pilot is handed only to the pilot; the server checks the stored state either way.
    void (state.startsWith(XERO_PILOT_STATE_PREFIX) ? completePilot : complete)({ data: { code, state } }).then(
      (r) => { if (r.ok) void navigate({ to: "/t/$tenantId/settings/xero", params: { tenantId: r.tenantId }, replace: true }); else setProblem(xeroProblem(r.code)); },
      () => setProblem(xeroProblem(null)),
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <CenteredPanel title={problem ? "Xero Wasn't Connected" : "Connecting Xero"}>
      {problem ? (
        <div className="space-y-4 text-sm">
          <p role="alert">{problem}</p>
          <Link to="/select-business" className="font-semibold text-primary underline underline-offset-2">Back To Your Business</Link>
        </div>
      ) : <p className="text-sm" role="status">Finishing the read-only connection. This takes a few seconds.</p>}
    </CenteredPanel>
  );
}
