/**
 * The verified identity the ordinary Xero connection is tied to: one named person, in one named business, reading
 * one named Xero organisation. Pure rules only: no network, no database, no environment read of its own.
 *
 * The three identifiers are server settings that already exist. They were saved, and each checked against its source
 * on 27/12/2026, when the restricted trial was prepared, which is why their names begin XERO_PILOT_. This module is the
 * only place the ordinary connection reads them, and it reads nothing else from that trial: not its switch, not its
 * notice, not its acceptances and not its tables. Accepting one flow's wording never opens the other.
 *
 * Fail closed: a missing, malformed, nil or repeated identifier means no sign-in, no choice of organisation and no
 * refresh for anyone. Identifiers are compared exactly, never by name, and their values are never returned or logged.
 */
export const XERO_VERIFIED_SETTINGS = { person: "XERO_PILOT_USER_ID", business: "XERO_PILOT_BUSINESS_ID", organisation: "XERO_PILOT_ORGANISATION_ID" } as const;
export interface VerifiedIdentity { personId: string; businessId: string; organisationId: string }

type Env = Record<string, string | undefined>;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL = "00000000-0000-0000-0000-000000000000";
const lower = (v: unknown): string => (typeof v === "string" && ID.test(v.toLowerCase()) ? v.toLowerCase() : "");
/** Two identifiers are the same only when both are well formed and equal, ignoring case. Anything else is different. */
export const sameId = (a: unknown, b: unknown): boolean => { const x = lower(a); return x !== "" && x === lower(b); };

/** All three identifiers, or null. Each must be a plain lower-case id; the organisation must differ from the other two. */
export function verifiedIdentity(env: Env): VerifiedIdentity | null {
  const read = (name: string) => { const v = env[name] ?? ""; return ID.test(v) && v !== NIL ? v : ""; };
  const personId = read(XERO_VERIFIED_SETTINGS.person), businessId = read(XERO_VERIFIED_SETTINGS.business), organisationId = read(XERO_VERIFIED_SETTINGS.organisation);
  if (!personId || !businessId || !organisationId || organisationId === businessId || organisationId === personId) return null;
  return { personId, businessId, organisationId };
}

export type IdentityRefusal = "XERO_IDENTITY_MISSING" | "XERO_NOT_NAMED";
/**
 * Why a gated step is refused, or null. A different person or a different business gets one answer that names
 * neither. `userId` null is for server code that was not handed the person; the entry points always pass it.
 */
export function identityRefusal(env: Env, userId: string | null, tenantId: string): IdentityRefusal | null {
  const id = verifiedIdentity(env);
  if (!id) return "XERO_IDENTITY_MISSING";
  if (!sameId(tenantId, id.businessId) || (userId !== null && !sameId(userId, id.personId))) return "XERO_NOT_NAMED";
  return null;
}
/** Whether a Xero organisation is the verified one. False when the identifiers are not all in place. */
export function isVerifiedOrganisation(env: Env, xeroTenantId: unknown): boolean {
  const id = verifiedIdentity(env);
  return !!id && sameId(xeroTenantId, id.organisationId);
}

/** What the settings page may be told: booleans only, never an identifier. */
export interface IdentityReadiness { saved: boolean; namedPerson: boolean; namedBusiness: boolean }
export function identityReadiness(env: Env, userId: string, tenantId: string): IdentityReadiness {
  const id = verifiedIdentity(env);
  return { saved: !!id, namedPerson: !!id && sameId(userId, id.personId), namedBusiness: !!id && sameId(tenantId, id.businessId) };
}
