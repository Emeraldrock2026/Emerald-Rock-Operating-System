import type { DateOnly } from "@/lib/domain/dates";

/**
 * Client-safe Outlook contract. Real provider calls and credentials stay on the server using the supported per-user
 * connector; only the minimised meeting overlay reaches this browser. Local development may inject a synthetic adapter.
 */
export class OutlookReconnect extends Error { constructor() { super("Your Outlook access needs to be renewed."); } }
/** Why Outlook cannot be offered: the app's Outlook link, its private store, this person's profile or membership, or a failed check. */
export type OutlookReason = "connector" | "storage" | "profile" | "member" | "failed";
export class OutlookUnavailable extends Error { constructor(readonly reason: OutlookReason) { super(`Outlook is unavailable (${reason}).`); } }
export class OutlookNotConfigured extends OutlookUnavailable { constructor() { super("connector"); } }
export class OutlookPopupBlocked extends Error { constructor() { super("The browser blocked the Microsoft sign-in window."); } }
export class OutlookCancelled extends Error { constructor() { super("The Microsoft sign-in was closed before it finished."); } }
export interface OutlookClient {
  configured: boolean;
  /** The connected mailbox for this person in this business, or null. Never opens a window. */
  account(owner: string): Promise<string | null>;
  connect(owner: string): Promise<string>;
  disconnect(): Promise<void>;
  /** Raw Graph events for the week starting on this Monday. */
  events(monday: DateOnly): Promise<unknown[]>;
  overlay?(monday: DateOnly): Promise<import("./domain/outlook").Overlay>;
}

/** Clears only ephemeral development data; real meeting query data is cleared by the OS sign-out flow. No provider call. */
export function clearOutlook(): void {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const fake = (window as unknown as { __ercOutlookFake?: OutlookClient }).__ercOutlookFake;
    if (fake) void fake.disconnect();
  }
}

// Inert fallback for callers that pass no supported client (tests). The diary always passes the supported per-person client.
const real: OutlookClient = {
  configured: false,
  async account() { return null; },
  async connect() { throw new Error("Outlook needs its supported per-person connection set up first."); },
  async disconnect() { clearOutlook(); },
  async events() { throw new OutlookReconnect(); },
};

/** The Outlook client. On the local development server only, a stand-in placed on `window` is used so screens can be tested without Microsoft. */
export function outlookClient(supported?: OutlookClient): OutlookClient {
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const fake = (window as unknown as { __ercOutlookFake?: OutlookClient }).__ercOutlookFake;
    if (fake) return fake;
  }
  return supported ?? real;
}
