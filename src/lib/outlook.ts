import { calendarViewUrl, isGraphUrl } from "@/lib/domain/outlook";
import type { DateOnly } from "@/lib/domain/dates";
import { OUTLOOK_CONFIG } from "@/lib/outlook-config";

/**
 * The person's own Outlook calendar, read-only, straight from their browser to Microsoft (a disconnected adapter; no
 * secret, no server, no shared mailbox). The real connection is not wired yet. Mocked meetings live only in memory and are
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
}

// A real connection remains disabled until the owner approves Lovable's supported per-person Outlook setup.
// Custom provider sign-in is not wired here. The diary can still exercise the full overlay with a local stand-in.
const real: OutlookClient = {
  configured: false,
  async account() { return null; },
  async connect() { throw new Error("Outlook needs its supported per-person connection set up first."); },
  async disconnect() { clearOutlook(); },
  async events() { throw new OutlookReconnect(); },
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
