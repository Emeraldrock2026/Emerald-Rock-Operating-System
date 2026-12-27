import { isPreviewHost } from "@/lib/domain/programme-integrity/native";
import type { XeroInvoice, XeroPayment } from "@/lib/domain/xero-sync";
import { xeroReleaseMode, xeroSetup, type XeroOrganisation } from "./oauth";

/**
 * The restricted Xero pilot: one named person, in one named business, reading one named Xero organisation, from the
 * one preview address registered as the Xero callback. Pure rules only: no network, no database, no environment read.
 *
 * It is separate from the ordinary connection on purpose. It has its own switch (XERO_PILOT_RELEASE), refuses while
 * the ordinary switch (XERO_RELEASE) is anything but off, keeps its sign-in in its own server-only tables and never
 * stores an invoice or payment, so nothing it reads can appear on the published site, in Finance, cash or exports.
 * Every identifier is an exact id from a server setting; nothing is ever matched by name, and a missing, malformed or
 * repeated id closes the pilot.
 */
export const XERO_PILOT_RELEASE_SETTING = "XERO_PILOT_RELEASE";
export const XERO_PILOT_ID_SETTINGS = ["XERO_PILOT_USER_ID", "XERO_PILOT_BUSINESS_ID", "XERO_PILOT_ORGANISATION_ID"] as const;
export type XeroPilotIdSetting = (typeof XERO_PILOT_ID_SETTINGS)[number];
/** Marks a sign-in started by the pilot, so the shared callback page hands it to the pilot and nothing else. */
export const XERO_PILOT_STATE_PREFIX = "p.";

type Env = Record<string, string | undefined>;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL = "00000000-0000-0000-0000-000000000000";
/** Ids are compared exactly, in lower case. Anything that is not an id compares as nothing. */
export const pilotId = (v: string | null | undefined): string => (typeof v === "string" && ID.test(v.toLowerCase()) ? v.toLowerCase() : "");

export interface PilotAllowlist { userId: string; businessId: string; organisationId: string }
/**
 * The three ids, or the names of the settings that are missing or unusable (never their values). Each must be a
 * plain lower-case id with nothing around it; the Xero organisation id must differ from the other two, which catches
 * a business id pasted into the wrong setting.
 */
export function pilotAllowlist(env: Env): { allow: PilotAllowlist | null; missing: XeroPilotIdSetting[] } {
  const read = (n: XeroPilotIdSetting) => { const v = env[n] ?? ""; return ID.test(v) && v !== NIL ? v : ""; };
  const [userId, businessId, organisationId] = [read("XERO_PILOT_USER_ID"), read("XERO_PILOT_BUSINESS_ID"), read("XERO_PILOT_ORGANISATION_ID")];
  const missing: XeroPilotIdSetting[] = [
    ...(userId ? [] : ["XERO_PILOT_USER_ID" as const]),
    ...(businessId ? [] : ["XERO_PILOT_BUSINESS_ID" as const]),
    ...(organisationId && organisationId !== businessId && organisationId !== userId ? [] : ["XERO_PILOT_ORGANISATION_ID" as const]),
  ];
  return missing.length ? { allow: null, missing } : { allow: { userId, businessId, organisationId }, missing };
}

/** The pilot switch has one exact value. Anything else, including "approved", is off. */
export const pilotSwitchOn = (env: Env): boolean => env[XERO_PILOT_RELEASE_SETTING] === "preview-uat";
/** The ordinary connection must be fully off, so the two can never hold a sign-in at the same time. */
export const ordinaryOff = (env: Env): boolean => xeroReleaseMode(env["XERO_RELEASE"]) === "off";

export type PilotHost = "trusted" | "other-preview" | "not-preview";
/**
 * Which address this request came to. "trusted" is only the exact preview host (and port) saved as the Xero callback.
 * The published site, a custom domain and a preview of a published build are "not-preview"; the pilot says nothing there.
 */
export function pilotHost(requestUrl: string, redirectUri: string | undefined): PilotHost {
  let u: URL;
  try { u = new URL(requestUrl); } catch { return "not-preview"; }
  const host = u.hostname.toLowerCase();
  if (!isPreviewHost(host) || host.startsWith("live--")) return "not-preview";
  try {
    const r = new URL(redirectUri ?? "");
    return r.host.toLowerCase() === u.host.toLowerCase() && isPreviewHost(r.hostname.toLowerCase()) ? "trusted" : "other-preview";
  } catch { return "other-preview"; }
}
/** A browser that names where the page was loaded from must name the trusted address; a missing header is not a refusal. */
export function pilotOriginOk(originHeader: string | null | undefined, redirectUri: string | undefined): boolean {
  if (!originHeader) return true;
  try { return new URL(redirectUri ?? "").origin === originHeader; } catch { return false; }
}

/**
 * Why a pilot step is refused before the database is asked anything, or null. Order: the address, the switches, the
 * settings, then the person and the business. A different person or business gets one answer that names neither.
 */
export function pilotRefusal(i: { env: Env; host: PilotHost; originOk: boolean; userId: string; tenantId: string | null }): string | null {
  if (i.host !== "trusted" || !i.originOk) return "XERO_PILOT_PREVIEW_ONLY";
  const e = pilotEnvRefusal(i.env, i.userId, i.tenantId);
  return e;
}
/**
 * Why recording acceptance of the pilot's own notice is refused before the database is asked, or null. The same as
 * pilotRefusal except that the pilot switch need not be on yet, so acceptance can be the step before switching on.
 * It still needs the registered preview address, the ordinary connection off, and the named person and business.
 */
export function pilotAcceptRefusal(i: { env: Env; host: PilotHost; originOk: boolean; userId: string; tenantId: string }): string | null {
  if (i.host !== "trusted" || !i.originOk) return "XERO_PILOT_PREVIEW_ONLY";
  if (!ordinaryOff(i.env)) return "XERO_PILOT_CONFLICT";
  const { allow } = pilotAllowlist(i.env);
  if (!allow) return "XERO_PILOT_NOT_CONFIGURED";
  if (pilotId(i.userId) !== allow.userId || pilotId(i.tenantId) !== allow.businessId) return "XERO_PILOT_NOT_ALLOWED";
  return null;
}
/** The same refusal without the address, for server code that has no request to look at. */
export function pilotEnvRefusal(env: Env, userId: string, tenantId: string | null): string | null {
  if (!ordinaryOff(env)) return "XERO_PILOT_CONFLICT";
  if (!pilotSwitchOn(env)) return "XERO_NOT_RELEASED";
  const { allow } = pilotAllowlist(env);
  if (!allow) return "XERO_PILOT_NOT_CONFIGURED";
  if (pilotId(userId) !== allow.userId) return "XERO_PILOT_NOT_ALLOWED";
  if (tenantId !== null && pilotId(tenantId) !== allow.businessId) return "XERO_PILOT_NOT_ALLOWED";
  return null;
}

/** The one organisation the pilot may use out of those ticked in this sign-in, and the rest (to be unlinked). */
export function pinOrganisation(organisations: readonly XeroOrganisation[], pinnedId: string): { pinned: XeroOrganisation | null; others: XeroOrganisation[] } {
  const want = pilotId(pinnedId);
  const pinned = want ? organisations.find((o) => pilotId(o.xeroTenantId) === want) ?? null : null;
  return { pinned, others: organisations.filter((o) => o !== pinned) };
}
/**
 * How many other organisations this Xero user had already linked to the app before this sign-in. The pilot refuses
 * when there are any, because the sign-in it would hold could reach them as well.
 */
export function earlierOrganisations(connections: unknown, authEventId: string, pinnedId: string): number {
  if (!Array.isArray(connections)) return 0;
  const want = pilotId(pinnedId);
  return connections.filter((c) => {
    const r = c && typeof c === "object" ? (c as Record<string, unknown>) : null;
    return !!r && r["tenantType"] === "ORGANISATION" && r["authEventId"] !== authEventId && pilotId(typeof r["tenantId"] === "string" ? r["tenantId"] : "") !== want;
  }).length;
}

/* ---------- Readiness: what is in place and what is still needed, with no id, name or secret in it ---------- */

export interface PilotReadiness {
  host: PilotHost; switchOn: boolean; ordinaryOff: boolean; missingIds: XeroPilotIdSetting[];
  namedPerson: boolean; namedBusiness: boolean; appSettings: boolean; safeguards: boolean; storage: boolean; ordinaryUnused: boolean;
  policyStore: boolean; policyPublished: boolean; policyAccepted: boolean;
  connected: boolean; authorisedAt: string | null; lastReadAt: string | null; lastError: string | null;
}
export function pilotEnvReadiness(env: Env, host: PilotHost, userId: string, tenantId: string): Pick<PilotReadiness, "host" | "switchOn" | "ordinaryOff" | "missingIds" | "namedPerson" | "namedBusiness" | "appSettings"> {
  const { allow, missing } = pilotAllowlist(env);
  const s = xeroSetup(env);
  return {
    host, switchOn: pilotSwitchOn(env), ordinaryOff: ordinaryOff(env), missingIds: missing,
    namedPerson: !!allow && pilotId(userId) === allow.userId, namedBusiness: !!allow && pilotId(tenantId) === allow.businessId,
    appSettings: !s.missing.length && !s.redirectProblem && !!s.redirectUri,
  };
}
export interface PilotStep { key: string; label: string; done: boolean }
export function pilotChecklist(r: PilotReadiness): PilotStep[] {
  return [
    { key: "host", label: "You are using the preview address registered as the Xero callback", done: r.host === "trusted" },
    { key: "appSettings", label: "The Xero app settings are saved", done: r.appSettings },
    { key: "ids", label: "The named person, business and Xero organisation are saved as server settings", done: r.missingIds.length === 0 },
    { key: "person", label: "You are the named person", done: r.namedPerson },
    { key: "business", label: "This is the named business", done: r.namedBusiness },
    { key: "safeguards", label: "The request limits and audit trail are in the database", done: r.safeguards },
    { key: "storage", label: "The pilot's own server-only sign-in storage is in the database", done: r.storage },
    { key: "ordinary", label: "The ordinary Xero connection is switched off and unused", done: r.ordinaryOff && r.ordinaryUnused },
    { key: "policyStore", label: "The pilot's own notice and acceptance storage is in the database", done: r.policyStore },
    { key: "policy", label: "The pilot's own privacy notice and internal terms are published for this business", done: r.policyPublished },
    { key: "assent", label: "You have accepted that pilot notice and terms yourself", done: r.policyAccepted },
    { key: "switch", label: "The pilot has been switched on", done: r.switchOn },
  ];
}
/** Connecting and reading are offered only when every step is done. The server checks all of it again on each request. */
export const pilotReady = (r: PilotReadiness): boolean => pilotChecklist(r).every((s) => s.done);

/**
 * The pilot's own notice and terms, as handed to the named business's Owner/Admin at a preview address. It is never the
 * ordinary connection's text, and the wording is not part of the app's pages: it arrives only in this answer.
 */
export interface PilotPolicyView {
  version: string; status: "draft" | "published"; title: string; sha256: string; openItems: number;
  sections: { heading: string; paragraphs: string[] }[]; acceptedAt: string | null;
}

/** One manual read, as handed to the person who asked. It exists only in that reply and on their screen. */
export interface PilotView { invoices: XeroInvoice[]; payments: XeroPayment[]; skippedOtherCurrency: number; readAt: string; requests: number }
