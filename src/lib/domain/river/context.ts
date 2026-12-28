import { z } from "zod";

/** Hard bounds on everything that goes to, or comes back from, the model. */
export const RIVER_LIMITS = {
  /** One question typed by a person. */
  messageChars: 2000,
  /** A stored earlier reply may be longer than a question. */
  replyChars: 12000,
  /** Messages accepted from the browser, and the most recent ones actually sent on. */
  messagesAccepted: 24, messagesSent: 8,
  /** Projects offered in the selector. */
  projects: 200,
  /** The serialised programme integrity excerpt. */
  attachmentBytes: 60_000, findings: 40, samples: 15, text: 160,
  /** Upper limit on a reply, including the model's own working. */
  outputTokens: 2500,
} as const;

// Control characters (other than tab and new line) can hide text from a reader; they are never passed on.
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "");
export const clipText = (s: string, max: number = RIVER_LIMITS.text) => { const c = clean(s); return c.length > max ? c.slice(0, max) + "…" : c; };

/** Only plain values survive, shortened and bounded in depth and width. Imported names stay data. */
export function boundValue(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return clipText(v);
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean" || v === null) return v;
  if (Array.isArray(v)) return depth > 2 ? [] : v.slice(0, 25).map((x) => boundValue(x, depth + 1));
  if (typeof v === "object" && v) return depth > 2 ? {} : Object.fromEntries(Object.entries(v as Record<string, unknown>).slice(0, 20).map(([k, x]) => [clipText(k, 60), boundValue(x, depth + 1)]));
  return null;
}

const text = (max: number = RIVER_LIMITS.text) => z.string().max(max * 4).transform((s) => clipText(s, max));
const num = z.number().finite().nullable();
const count = z.number().int().min(0).max(10_000_000);
const uuid = z.string().uuid();
const finding = z.object({
  id: text(60), status: z.enum(["fail", "notAssessed"]), value: num, threshold: num, numerator: num, denominator: num, note: text(240), totalFindings: count,
  sample: z.array(z.unknown()).max(RIVER_LIMITS.samples).transform((a) => a.map((x) => boundValue(x, 1))),
});
/**
 * The only shape of programme integrity excerpt River accepts: exactly what `riverContext()` produces. Unknown fields are dropped,
 * every string is shortened, and nothing in it can mark evidence verified or change a result. It is always session-supplied.
 */
export const integrityAttachmentSchema = z.object({
  binding: z.object({ tenantId: uuid, projectId: uuid.nullable(), sourceSha256: z.string().regex(/^[0-9a-f]{64}$/), assessedAt: z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s))) }),
  payload: z.object({
    programme: z.object({ name: text(), sourceFormat: text(40), dataDate: text(40).nullable(), projectId: text(80).nullable() }),
    summary: z.object({
      activities: count, eligible: count, remaining: count, relationships: count, excludedActivities: count, excludedRelationships: count,
      score: num, coverage: num, provisional: z.boolean(), requiresReview: z.boolean(), passed: count, failed: count, notAssessed: count, notApplicable: count,
    }),
    profileId: text(80), engineVersion: text(40),
    findings: z.array(finding).max(RIVER_LIMITS.findings),
  }),
});
export type IntegrityAttachment = z.infer<typeof integrityAttachmentSchema>;

export type AttachmentRefusal = "malformed" | "too_large" | "other_business" | "other_project";
export const ATTACHMENT_REFUSAL: Record<AttachmentRefusal, string> = {
  malformed: "Those programme findings aren't in the form River accepts. Run the check again and use Ask River from the result.",
  too_large: "Those programme findings are too large to send. Run the check again and use Ask River from the result.",
  other_business: "Those programme findings belong to a different business, so they weren't sent.",
  other_project: "Those programme findings were labelled with a different project, so they weren't sent. Choose that project, or remove the findings.",
};
/** Reads an untrusted excerpt from the browser. Never throws; refuses anything oversized, malformed or bound elsewhere. */
export function readIntegrityAttachment(raw: unknown, tenantId: string, projectId: string | null): { ok: true; value: IntegrityAttachment } | { ok: false; reason: AttachmentRefusal } {
  let size = 0;
  try { size = JSON.stringify(raw)?.length ?? 0; } catch { return { ok: false, reason: "malformed" }; }
  if (size > RIVER_LIMITS.attachmentBytes) return { ok: false, reason: "too_large" };
  const parsed = integrityAttachmentSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "malformed" };
  if (parsed.data.binding.tenantId !== tenantId) return { ok: false, reason: "other_business" };
  if (parsed.data.binding.projectId !== null && parsed.data.binding.projectId !== projectId) return { ok: false, reason: "other_project" };
  return { ok: true, value: parsed.data };
}

export const riverMessageSchema = z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(RIVER_LIMITS.replyChars) });
export type RiverMessage = z.infer<typeof riverMessageSchema>;
/** A conversation as the browser sends it: bounded, ending in the person's own question. */
export const riverMessagesSchema = z.array(riverMessageSchema).min(1).max(RIVER_LIMITS.messagesAccepted)
  .refine((m) => m[m.length - 1]?.role === "user", "The last message must be the question.")
  .refine((m) => m.every((x) => x.role !== "user" || x.content.length <= RIVER_LIMITS.messageChars), "A question is too long.")
  .refine((m) => (m[m.length - 1]?.content.trim().length ?? 0) > 0, "The question is empty.");

/** What River was given for one answer. Links are built by the app from these ids, never from the model's words. */
export type RiverSource =
  | { ref: string; kind: "access"; label: string }
  | { ref: string; kind: "project"; label: string; projectId: string }
  | { ref: string; kind: "integrity"; label: string; projectId: string | null };

export interface RiverAccessFacts { business: string; role: string; modulesOn: string[]; projectCount: number; projectListCut: boolean; integrityAllowed: boolean }
export interface RiverProjectFacts { id: string; reference: string; name: string; status: string; stage: string | null; onHold: boolean | null; nextAction: string | null; nextActionDue: string | null; programmesOn: boolean }

/** Starting points, worded for the context on screen. A suggestion is only a question the person can send; it holds no answer. */
export function riverSuggestions(i: { project: boolean; integrity: boolean }): string[] {
  return [
    ...(i.project ? ["Summarise this project"] : []),
    ...(i.integrity ? ["What are the programme integrity findings?", "Identify programme risks and actions", "Draft a programme review narrative"] : []),
    "Explain what I can access",
  ];
}

/**
 * Starter prompts for the floating River panel, chosen from the page the person is on. They only ever ask about what River
 * is actually given (the person's access, one chosen project, findings they shared), so no prompt implies wider sight.
 */
export function riverStarters(i: { project: boolean; integrity: boolean; area: string }): string[] {
  const out: string[] = [];
  if (i.project) out.push("Summarise this project", "What is the next action on this project and when is it due?");
  if (i.integrity) out.push("What are the programme integrity findings?", "Identify programme risks and actions");
  if (!i.project && i.area === "projects") out.push("How many projects can I open, and what can you tell me about one?");
  if (!i.integrity && (i.area === "integrity" || i.area === "plan")) out.push("What can you do with a PlanSure check I choose to share?");
  out.push("Explain what I can access");
  return out.slice(0, 4);
}
