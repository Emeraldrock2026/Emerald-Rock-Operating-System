import type { Overlay } from "./domain/outlook";
import { OutlookCancelled, OutlookPopupBlocked, OutlookReconnect, OutlookUnavailable, type OutlookClient, type OutlookReason } from "./outlook";

/** A popup completion is accepted only from that popup on this app's own origin and for Outlook. */
export function outlookMessage(event: Pick<MessageEvent, "origin" | "source" | "data">, popup: MessageEventSource, origin: string): { code: string } | "failed" | null {
  if (event.origin !== origin || event.source !== popup || event.data?.connectorId !== "microsoft_outlook") return null;
  if (event.data.type === "appUserConnectorOAuthFailed") return "failed";
  if (event.data.type !== "appUserConnectorOAuthComplete" || typeof event.data.code !== "string" || !event.data.code) return null;
  return { code: event.data.code };
}
function completion(popup: Window): Promise<{ code: string }> {
  return new Promise((resolve, reject) => {
    let poll: number, timeout: number;
    const clean = () => { window.removeEventListener("message", message); window.clearInterval(poll); window.clearTimeout(timeout); };
    const message = (e: MessageEvent) => {
      const r = outlookMessage(e, popup, window.location.origin);
      if (!r) return;
      clean();
      if (r === "failed") reject(new OutlookCancelled()); else resolve(r);
    };
    window.addEventListener("message", message);
    poll = window.setInterval(() => { if (popup.closed) { clean(); reject(new OutlookCancelled()); } }, 500);
    timeout = window.setTimeout(() => { clean(); popup.close(); reject(new OutlookCancelled()); }, 10 * 60_000);
  });
}
export interface OutlookClientPorts {
  status(): Promise<{ configured: boolean; connected: boolean; state?: "ready" | Exclude<OutlookReason, "failed"> }>;
  start(): Promise<{ authorizationUrl: string; proof: string }>;
  complete(d: { code: string; proof: string }): Promise<{ ok: boolean }>;
  disconnect(): Promise<unknown>;
  fetch(monday: string): Promise<{ connected: boolean; reconnectRequired: boolean; overlay: Overlay; error: string | null }>;
}
/** Browser adapter only: credentials never reach it. The server exchanges and saves the one-time code as the signed-in user. */
export function supportedOutlook(p: OutlookClientPorts): OutlookClient {
  return {
    configured: true,
    account: async () => {
      const s = await p.status();
      if (s.state && s.state !== "ready") throw new OutlookUnavailable(s.state);
      if (!s.configured) throw new OutlookUnavailable("connector");
      return s.connected ? "Your Personal Calendar" : null;
    },
    connect: async () => {
      const popup = window.open("", "erc-outlook-connect", "width=600,height=720");
      if (!popup) throw new OutlookPopupBlocked();
      try {
        const start = await p.start();
        const u = new URL(start.authorizationUrl);
        if (u.protocol !== "https:") throw new Error("Outlook returned an unsafe sign-in address");
        const done = completion(popup);
        popup.location.href = u.href;
        const { code } = await done;
        // The proof stays in this page, never in an address: it binds the one-time code to this person and business.
        const r = await p.complete({ code, proof: start.proof });
        if (!r.ok) throw new Error("Outlook was not saved");
        return "Your Personal Calendar";
      } finally { popup.close(); }
    },
    disconnect: async () => { await p.disconnect(); },
    events: async () => [],
    overlay: async (monday) => {
      const r = await p.fetch(monday);
      if (r.reconnectRequired || !r.connected) throw new OutlookReconnect();
      if (r.error) throw new Error(r.error);
      return r.overlay;
    },
  };
}
