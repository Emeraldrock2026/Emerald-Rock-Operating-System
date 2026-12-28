/** Capability facts from the authenticated database. No owner is inferred from an email, name or the Owner/Admin role. */
/** "library" is separate from the other two: the owner switches it on person by person, and it is off for everyone until then. */
export type RiverScope = "projects" | "integrity" | "library";
export interface RiverGate { ready: boolean; owner: boolean; ownerEstablished: boolean; allowed: boolean; emergencyOff: boolean; scopes: RiverScope[] }
export const RIVER_CLOSED: RiverGate = { ready: false, owner: false, ownerEstablished: false, allowed: false, emergencyOff: false, scopes: [] };
export function parseRiverGate(raw: unknown): RiverGate {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return RIVER_CLOSED;
  const o = raw as Record<string, unknown>;
  if (o["ready"] !== true || typeof o["owner"] !== "boolean" || typeof o["allowed"] !== "boolean" || typeof o["emergencyOff"] !== "boolean" || typeof o["ownerEstablished"] !== "boolean" || !Array.isArray(o["scopes"])) return RIVER_CLOSED;
  const scopes = o["scopes"].filter((s): s is RiverScope => s === "projects" || s === "integrity" || s === "library");
  const established = o["ownerEstablished"] === true;
  return { ready: true, owner: established && o["owner"] === true, ownerEstablished: established, emergencyOff: o["emergencyOff"] === true,
    allowed: established && o["allowed"] === true && o["emergencyOff"] !== true && scopes.length > 0, scopes: established ? scopes : [] };
}
/** These values are operational input/output bounds, not an approved or provider-enforced monetary ceiling. */
export interface RiverControls { requestLimit: number | null; inputCharLimit: number | null; outputTokenLimit: number | null; requestedCreditBudget: number | null; creditCeilingVerified: boolean; usageVerified: boolean }
export function riverCallReady(c: RiverControls | null): boolean {
  return !!c && c.creditCeilingVerified && c.usageVerified && c.requestLimit !== null && c.requestLimit > 0 && c.inputCharLimit !== null && c.inputCharLimit >= 2000 && c.outputTokenLimit !== null && c.outputTokenLimit > 0 && c.requestedCreditBudget !== null && c.requestedCreditBudget > 0;
}
export interface RiverControlPerson { userId: string; label: string; role: string; scopes: RiverScope[]; version: number }
export interface RiverControlView {
 settings: { emergency_off: boolean; request_limit: number | null; input_char_limit: number | null; output_token_limit: number | null; requested_credit_budget: number | null; version: number };
 people: RiverControlPerson[]; events: { action: string; actor_id: string; target_user_id: string | null; occurred_at: string }[];
 provider: "off"; creditCeilingVerified: false; usage: null;
}
/** The server's own reading of the spending controls. Anything missing, malformed or unconfirmed reads as "no controls", which refuses the call. */
export function parseRiverControls(raw: unknown): RiverControls | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { requestLimit: num(o["requestLimit"]), inputCharLimit: num(o["inputCharLimit"]), outputTokenLimit: num(o["outputTokenLimit"]), requestedCreditBudget: num(o["requestedCreditBudget"]),
    creditCeilingVerified: o["creditCeilingVerified"] === true, usageVerified: o["usageVerified"] === true };
}
/** A place taken in this month's allowance before the provider is called, or why none was given. */
export type RiverReservation = { ok: true; id: string } | { ok: false; reason: "limit_reached" | "controls_unverified" };
export type RiverCallOutcome = "answered" | "failed" | "unknown" | "unsent";
