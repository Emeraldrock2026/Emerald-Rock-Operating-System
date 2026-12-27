import { calendarViewUrl, isGraphUrl, OUTLOOK_SCOPES } from "@/lib/domain/outlook";
import type { DateOnly } from "@/lib/domain/dates";
import { OUTLOOK_CONFIG } from "@/lib/outlook-config";

/**
 * The person's own Outlook calendar, read-only, straight from their browser to Microsoft (sign-in window with PKCE; no
 * secret, no server, no shared mailbox). Tokens live only in this tab's session storage and meetings only in memory; both are
 * cleared on disconnect, on OS sign-out and when a different person or business opens the diary. Nothing is written to
 * Outlook or to the database. The Microsoft library is loaded only when someone connects or has connected in this tab.
 */
export class OutlookReconnect extends Error { constructor() { super("Your Outlook access needs to be renewed."); } }
export class OutlookCancelled extends Error { constructor() { super("The Microsoft sign-in was closed before it finished."); } }
export interface OutlookClient {
  configured: boolean;
  /** The connected mailbox for this person in this business, or null. Never opens a window. */
  account(owner: string): Promise<string | null>;
  connect(owner: string): Promise<string>;
  disconnect(): Promise<void>;
  /** Raw Graph events for the week starting on this Monday. */
  events(monday: DateOnly): Promise<unknown[]>;
}

const OWNER_KEY = "erc.outlook.owner";
const store = (): Storage | null => { try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; } };

/** Removes every Microsoft token and account entry from this tab without contacting Microsoft. Safe to call at any time. */
export function clearOutlook(): void {
  const s = store();
  if (!s) return;
  const doomed: string[] = [OWNER_KEY];
  for (let i = 0; i < s.length; i += 1) {
    const k = s.key(i);
    if (!k) continue;
    if (k.startsWith("msal.") || k.includes("login.microsoftonline.com") || k.includes("login.windows.net") || (OUTLOOK_CONFIG.clientId !== "" && k.includes(OUTLOOK_CONFIG.clientId))) doomed.push(k);
  }
  for (const k of doomed) s.removeItem(k);
  cached = null;
}

type Pca = import("@azure/msal-browser").PublicClientApplication;
let cached: Promise<Pca> | null = null;
function pca(): Promise<Pca> {
  cached ??= (async () => {
    const { PublicClientApplication } = await import("@azure/msal-browser");
    const app = new PublicClientApplication({
      auth: {
        clientId: OUTLOOK_CONFIG.clientId,
        authority: `https://login.microsoftonline.com/${OUTLOOK_CONFIG.directoryId || "organizations"}`,
        redirectUri: `${window.location.origin}${OUTLOOK_CONFIG.redirectPath}`,
      },
      cache: { cacheLocation: "sessionStorage", storeAuthStateInCookie: false },
      system: { loggerOptions: { piiLoggingEnabled: false, loggerCallback: () => undefined } },
    });
    await app.initialize();
    return app;
  })();
  return cached;
}
const scopes = [...OUTLOOK_SCOPES];

const real: OutlookClient = {
  configured: OUTLOOK_CONFIG.clientId.length > 0,
  async account(owner) {
    const s = store();
    if (!real.configured || !s) return null;
    const held = s.getItem(OWNER_KEY);
    if (held === null) return null;
    // A connection made by someone else, or in another business, in this tab is never reused.
    if (held !== owner) { clearOutlook(); return null; }
    const app = await pca();
    const a = app.getActiveAccount() ?? app.getAllAccounts()[0] ?? null;
    if (a) app.setActiveAccount(a);
    return a ? a.username : null;
  },
  async connect(owner) {
    if (!real.configured) throw new Error("Outlook isn't set up for this app yet.");
    clearOutlook();
    const app = await pca();
    try {
      const r = await app.loginPopup({ scopes, prompt: "select_account" });
      app.setActiveAccount(r.account);
      store()?.setItem(OWNER_KEY, owner);
      return r.account.username;
    } catch (e) {
      clearOutlook();
      const code = (e as { errorCode?: string }).errorCode ?? "";
      if (code === "user_cancelled" || code === "popup_window_error" || code === "empty_window_error") throw new OutlookCancelled();
      throw e;
    }
  },
  async disconnect() {
    try { if (cached) await (await cached).clearCache(); } catch { /* the local clear below is what matters */ }
    clearOutlook();
  },
  async events(monday) {
    const app = await pca();
    const account = app.getActiveAccount() ?? app.getAllAccounts()[0];
    if (!account) throw new OutlookReconnect();
    let token: string;
    try { token = (await app.acquireTokenSilent({ scopes, account })).accessToken; } catch { throw new OutlookReconnect(); }
    return readCalendar(monday, token, fetch);
  },
};

/** Reads the week's events page by page (GET only), following only Microsoft Graph's own next-page links. */
export async function readCalendar(monday: DateOnly, token: string, get: typeof fetch): Promise<unknown[]> {
  const out: unknown[] = [];
  let url: string | null = calendarViewUrl(monday);
  for (let page = 0; url && page < 10; page += 1) {
    const res: Response = await get(url, { method: "GET", headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="Europe/London"', Accept: "application/json" }, credentials: "omit", referrerPolicy: "no-referrer" });
    if (res.status === 401 || res.status === 403) throw new OutlookReconnect();
    if (!res.ok) throw new Error(`Outlook didn't answer (${res.status}).`);
    const body = (await res.json()) as { value?: unknown; "@odata.nextLink"?: unknown };
    if (Array.isArray(body.value)) out.push(...body.value);
    const next = body["@odata.nextLink"];
    url = isGraphUrl(next) ? next : null;
  }
  return out;
}

/** The Outlook client. On the local development server only, a stand-in placed on `window` is used so screens can be tested without Microsoft. */
export function outlookClient(): OutlookClient {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const fake = (window as unknown as { __ercOutlookFake?: OutlookClient }).__ercOutlookFake;
    if (fake) return fake;
  }
  return real;
}
