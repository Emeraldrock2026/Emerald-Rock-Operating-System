import { createFileRoute } from "@tanstack/react-router";
/** This public return page holds no credentials or stored data. Only the signed-in opener exchanges its one-time code. */
export const Route = createFileRoute("/api/public/oauth/outlook/return")({
  server: { handlers: { GET: async ({ request }) => {
    const q = new URL(request.url).searchParams;
    const code = q.get("code") ?? "", proof = q.get("proof") ?? "";
    const success = q.get("success") === "true" && q.get("connector_id") === "microsoft_outlook" && q.get("offline_access_allowed") !== "false" && code.length > 0;
    const data = JSON.stringify({ type: success ? "appUserConnectorOAuthComplete" : "appUserConnectorOAuthFailed", connectorId: "microsoft_outlook", code: success ? code : null, proof }).replace(/</g, "\\u003c");
    return new Response(`<!doctype html><html lang="en-GB"><head><meta name="referrer" content="no-referrer"><title>Finishing Outlook Connection</title></head><body><p>${success ? "Returning to your diary…" : "Outlook was not connected. You can close this window and try again."}</p><script>history.replaceState(null,"",location.pathname);if(window.opener&&window.opener!==window){window.opener.postMessage(${data},window.location.origin);}window.close();</script></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" } });
  } } },
});
