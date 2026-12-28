import { isStage, stagePosition } from "./domain/commission";
import { isModuleId, MODULES, type ModuleId } from "./domain/modules";
import type { MembershipContext, MembershipStatus, TenantRole } from "./domain/permissions";
import { PROJECT_STATUS_LABEL, type ProjectStatus } from "./domain/projects";
import { canAttachIntegrity, canUseRiver } from "./domain/river/access";
import { ATTACHMENT_REFUSAL, clipText, readIntegrityAttachment, RIVER_LIMITS, type IntegrityAttachment, type RiverAccessFacts, type RiverLibraryExtract, type RiverMessage, type RiverProjectFacts, type RiverSource } from "./domain/river/context";
import { RIVER_CLOSED, riverCallReady, type RiverGate, type RiverControls, type RiverReservation, type RiverCallOutcome } from "./domain/river/controls";
import { riverMessagesSchema } from "./domain/river/context";
import { buildAssistPrompt, buildRiverPrompt } from "./domain/river/prompt";
import { RIVER_FAILURE, type RiverFailure, type RiverProvider, type RiverProviderRequest, type RiverProviderResult, type RiverUsage } from "./domain/river/provider";

/**
 * Which model connection River uses. "none" keeps River's AI switched off: the page works, shows the context it would use and
 * says plainly that AI is not connected. "lovable-ai" uses the built-in AI already used for project health, billed to the workspace.
 * Changing this line is the reviewed, deliberate step that turns answers on; there is no browser setting for it.
 */
export const RIVER_PROVIDER = "none" as "none" | "lovable-ai";
const MODEL = "openai/gpt-6.1-sol" as const;

/** Whether an answer could be generated at all. Reads only whether the server has its key; never the key itself. */
export function riverProviderState(hasKey: boolean, choice: "none" | "lovable-ai" = RIVER_PROVIDER): { connected: boolean; label: string } {
  return choice === "lovable-ai" && hasKey ? { connected: true, label: "Built-in AI" } : { connected: false, label: "AI not connected" };
}

/** The built-in AI gateway, called once per question with a fixed model, no tools and a bounded reply. */
export function gatewayProvider(): RiverProvider {
  return {
    id: "lovable-ai", label: "Built-in AI",
    async generate(request: RiverProviderRequest, signal?: AbortSignal): Promise<RiverProviderResult> {
      const { streamResponse, GatewayError, PaymentRequiredError, RateLimitError, PermissionDeniedError, CancelledError, AuthenticationError, ConfigurationError } = await import("@lovable.dev/ai-gateway");
      let text = "", completed = false, truncated = false; let usage: RiverUsage | undefined;
      const count = (u: { input_tokens: number; output_tokens: number } | null | undefined) => { if (u) usage = { inputTokens: u.input_tokens, outputTokens: u.output_tokens }; };
      try {
        // Streamed and read to its end here, so a slow answer cannot outlast the request; nothing is retried by this code.
        const stream = await streamResponse({
          model: MODEL, instructions: request.instructions, max_output_tokens: request.maxOutputTokens,
          input: request.input.map((m) => ({ role: m.role, content: m.content })),
        }, signal ? { signal } : {});
        for await (const event of stream) {
          if (event.type === "response.output_text.delta") text += event.delta;
          else if (event.type === "response.completed") { completed = true; count(event.response?.usage); }
          else if (event.type === "response.incomplete") {
            if (event.response.incomplete_details?.reason === "content_filter") return { ok: false, reason: "filtered" };
            truncated = true; completed = true; count(event.response?.usage);
          }
        }
      } catch (error) {
        if (!(error instanceof GatewayError)) { console.error("River: unexpected provider failure"); return { ok: false, reason: "unavailable" }; }
        // Identifiers only: never the question, the context or the answer.
        console.error("River provider", { code: error.code, outcome: error.outcome, ids: error.ids, recovery: error.recovery });
        if (error.remote?.code === "content_filter") return { ok: false, reason: "filtered" };
        if (error instanceof CancelledError) return { ok: false, reason: "stopped" };
        if (error instanceof PaymentRequiredError) return { ok: false, reason: "credits" };
        if (error instanceof RateLimitError) return { ok: false, reason: "busy" };
        if (error instanceof PermissionDeniedError) return { ok: false, reason: "blocked" };
        if (error instanceof AuthenticationError || error instanceof ConfigurationError) return { ok: false, reason: "not_connected" };
        return { ok: false, reason: "unavailable" };
      }
      if (!completed || !text.trim()) return { ok: false, reason: "empty" };
      return { ok: true, text: text.trim(), truncated, ...(usage ? { usage } : {}) };
    },
  };
}

/**
 * Every read River may make, each one a single narrow question asked as the signed-in person, so the database's own access rules
 * decide the answer. There is no general query, no write, no file read and no privileged client.
 */
export interface RiverReads {
  isActiveMember(tenantId: string): Promise<boolean>;
  riverAccess(tenantId: string): Promise<RiverGate>;
  callControls(tenantId: string): Promise<RiverControls | null>;
  /** Takes one place in this month's allowance, atomically in the database. The only write River makes: its own usage record. */
  reserveCall(tenantId: string): Promise<RiverReservation>;
  /** Records how a reserved call ended. It can never lower what the reservation charged. */
  closeCall(callId: string, outcome: RiverCallOutcome, usage: RiverUsage | null): Promise<void>;
  tenant(tenantId: string): Promise<{ display_name: string; status: string } | null>;
  membership(tenantId: string): Promise<{ role: string; status: string; commercial_access: boolean } | null>;
  modulesOn(tenantId: string): Promise<string[]>;
  projects(tenantId: string, limit: number): Promise<RiverProjectRow[]>;
  project(tenantId: string, projectId: string): Promise<RiverProjectRow | null>;
  canViewProject(tenantId: string, projectId: string): Promise<boolean>;
  programmesOn(tenantId: string, projectId: string): Promise<boolean>;
  workflow(tenantId: string, projectId: string): Promise<{ stage: string; on_hold: boolean; action: string; due: string | null } | null>;
  /** Sections of current issued documents this person may read that match their words; null when the database refuses. */
  librarySearch(tenantId: string, query: string): Promise<RiverLibraryExtract[] | null>;
  /** Of these documents, the ones this person may still read, with their current revision number. */
  libraryCurrent(tenantId: string, docIds: string[]): Promise<Record<string, number>>;
  /** Whether this person may ask for wording on this document's open draft, and whether its text may go to a provider. */
  libraryDraft(tenantId: string, docId: string): Promise<{ type: string; externalOk: boolean } | null>;
}
export interface RiverProjectRow { id: string; reference: string; name: string; status: string }

export type RiverRefusal = "no_access" | "project_unavailable";
export const RIVER_REFUSAL: Record<RiverRefusal, string> = {
  no_access: "River isn't available to you in this business. Only the verified business owner or a person they explicitly grant access may use River. Access is unavailable until ownership is established.",
  project_unavailable: "That project isn't available to you. It may not exist, or you may not be on its project team.",
};
const ROLE_LABEL: Record<TenantRole, string> = { owner_admin: "Owner/Admin", resource_manager: "Resource Manager", employee: "Employee" };
const isRole = (r: string): r is TenantRole => r === "owner_admin" || r === "resource_manager" || r === "employee";
const isStatus = (s: string): s is MembershipStatus => s === "invited" || s === "active" || s === "suspended" || s === "removed";

interface Scope { access: MembershipContext; business: string; role: TenantRole; gate: RiverGate }
/** Who is asking, decided only from the database. A suspended, invited or removed member, a stranger and a suspended business all get the same refusal. */
async function loadScope(reads: RiverReads, tenantId: string): Promise<Scope | null> {
  if (!(await reads.isActiveMember(tenantId))) return null;
  const gate = await reads.riverAccess(tenantId).catch(() => RIVER_CLOSED);
  if (!gate.allowed || !gate.ready || gate.emergencyOff) return null;
  const [tenant, membership, modules] = await Promise.all([reads.tenant(tenantId), reads.membership(tenantId), reads.modulesOn(tenantId)]);
  if (!tenant || !membership || !isRole(membership.role) || !isStatus(membership.status)) return null;
  const access: MembershipContext = { role: membership.role, status: membership.status, commercialAccess: membership.commercial_access === true, tenantActive: tenant.status === "active", enabledModules: new Set<ModuleId>(modules.filter(isModuleId)) };
  return canUseRiver(access, gate) ? { access, business: tenant.display_name, role: membership.role, gate } : null;
}

export interface RiverContextView {
  provider: { connected: boolean; label: string };
  access: RiverAccessFacts;
  projects: { id: string; reference: string; name: string; status: string }[];
  project: RiverProjectFacts | null;
}
const statusLabel = (s: string) => PROJECT_STATUS_LABEL[s as ProjectStatus] ?? "Unknown";

async function loadProject(reads: RiverReads, tenantId: string, projectId: string, workflowAllowed = true): Promise<RiverProjectFacts | null> {
  // Both must agree: the row is readable under the person's own access, and the project-team rule says yes.
  const [row, allowed] = await Promise.all([reads.project(tenantId, projectId), reads.canViewProject(tenantId, projectId)]);
  if (!row || !allowed || row.id !== projectId) return null;
  const [flow, programmesOn] = await Promise.all([workflowAllowed ? reads.workflow(tenantId, projectId) : Promise.resolve(null), reads.programmesOn(tenantId, projectId)]);
  const stage = flow && isStage(flow.stage) ? flow.stage : null;
  return {
    id: row.id, reference: row.reference, name: row.name, status: statusLabel(row.status),
    stage: stage ? stagePosition(stage) : null, onHold: flow ? flow.on_hold === true : null,
    nextAction: flow?.action ? flow.action : null, nextActionDue: flow?.due ?? null, programmesOn,
  };
}

async function loadFacts(reads: RiverReads, scope: Scope, tenantId: string): Promise<{ access: RiverAccessFacts; projects: RiverProjectRow[] }> {
  const rows = scope.gate.scopes.includes("projects") ? await reads.projects(tenantId, RIVER_LIMITS.projects + 1) : [];
  const projects = rows.slice(0, RIVER_LIMITS.projects);
  return {
    projects,
    access: {
      business: scope.business, role: ROLE_LABEL[scope.role], modulesOn: [...scope.access.enabledModules].map((m) => MODULES[m].name).sort(),
      projectCount: projects.length, projectListCut: rows.length > RIVER_LIMITS.projects, integrityAllowed: canAttachIntegrity(scope.access, scope.gate), libraryAllowed: scope.gate.scopes.includes("library"),
    },
  };
}

/** What the River page shows before anything is asked: the person's own access, their own projects and the chosen project's register entry. */
export async function riverContextView(reads: RiverReads, input: { tenantId: string; projectId: string | null }, hasKey: boolean): Promise<{ ok: true; view: RiverContextView } | { ok: false; refusal: RiverRefusal; message: string }> {
  const scope = await loadScope(reads, input.tenantId);
  if (!scope) return { ok: false, refusal: "no_access", message: RIVER_REFUSAL.no_access };
  const facts = await loadFacts(reads, scope, input.tenantId);
  let project: RiverProjectFacts | null = null;
  if (input.projectId) {
    if (!scope.gate.scopes.includes("projects") && !scope.gate.scopes.includes("integrity")) return { ok: false, refusal: "project_unavailable", message: RIVER_REFUSAL.project_unavailable };
    project = await loadProject(reads, input.tenantId, input.projectId, scope.gate.scopes.includes("projects"));
    if (!project) return { ok: false, refusal: "project_unavailable", message: RIVER_REFUSAL.project_unavailable };
  }
  return { ok: true, view: { provider: riverProviderState(hasKey), access: facts.access, projects: facts.projects.map((p) => ({ id: p.id, reference: p.reference, name: p.name, status: statusLabel(p.status) })), project } };
}

export interface RiverAskInput { tenantId: string; projectId: string | null; messages: RiverMessage[]; integrity: unknown; integrityConfirmed: boolean }
export type RiverAnswer =
  | { ok: true; text: string; truncated: boolean; sources: RiverSource[]; provider: string; library: RiverLibraryExtract[] }
  | { ok: false; reason: RiverFailure | RiverRefusal | "attachment" | "unconfirmed" | "controls_unverified" | "limit_reached" | "invalid_input" | "library_changed"; message: string };

/**
 * One question, one answer. Order matters: who is asking, then the project, then the attachment, and only then the provider.
 * A refusal at any step means the provider is never called. The only thing written is River's own usage record: a reservation
 * taken immediately before the provider is called, which always counts in full against the month even when the call fails.
 */
export async function answerRiver(reads: RiverReads, provider: RiverProvider | null, input: RiverAskInput, signal?: AbortSignal): Promise<RiverAnswer> {
  const valid = riverMessagesSchema.safeParse(input.messages);
  if (!valid.success) return { ok: false, reason: "invalid_input", message: "That question or conversation is too long or malformed. Clear the chat and try a shorter question." };
  const scope = await loadScope(reads, input.tenantId);
  if (!scope) return { ok: false, reason: "no_access", message: RIVER_REFUSAL.no_access };
  let project: RiverProjectFacts | null = null;
  if (input.projectId) {
    if (!scope.gate.scopes.includes("projects") && !scope.gate.scopes.includes("integrity")) return { ok: false, reason: "project_unavailable", message: RIVER_REFUSAL.project_unavailable };
    project = await loadProject(reads, input.tenantId, input.projectId, scope.gate.scopes.includes("projects"));
    if (!project) return { ok: false, reason: "project_unavailable", message: RIVER_REFUSAL.project_unavailable };
  }
  let integrity: IntegrityAttachment | null = null;
  if (input.integrity != null) {
    if (!input.integrityConfirmed) return { ok: false, reason: "unconfirmed", message: "The programme findings weren't sent because sharing them wasn't confirmed." };
    if (!canAttachIntegrity(scope.access, scope.gate) || (project && !project.programmesOn)) return { ok: false, reason: "attachment", message: "Programme findings can't be shared here because Programmes isn't switched on for this business or project." };
    const read = readIntegrityAttachment(input.integrity, input.tenantId, project?.id ?? null);
    if (!read.ok) return { ok: false, reason: "attachment", message: ATTACHMENT_REFUSAL[read.reason] };
    integrity = read.value;
  }
  if (!provider) return { ok: false, reason: "not_connected", message: RIVER_FAILURE.not_connected };
  const controls = await reads.callControls(input.tenantId);
  if (!riverCallReady(controls)) return { ok: false, reason: "controls_unverified", message: "River cannot call AI until its approved usage controls and a genuine provider credit ceiling are verified. Nothing was sent." };
  const facts = await loadFacts(reads, scope, input.tenantId);
  // With the Library scope on, the person's own question is looked up locally first. Only Public and Internal extracts go on
  // to the provider; Confidential and Restricted ones come back to the person's screen and nowhere else.
  const found = scope.gate.scopes.includes("library") ? (await reads.librarySearch(input.tenantId, input.messages[input.messages.length - 1]!.content).catch(() => null)) ?? [] : [];
  const sent = found.filter((e) => e.externalOk).slice(0, RIVER_LIMITS.librarySent);
  const prompt = buildRiverPrompt({ access: facts.access, project, integrity, messages: input.messages, library: sent });
  const chars = prompt.input.reduce((n, m) => n + m.content.length, prompt.instructions.length);
  if (chars > controls!.inputCharLimit!) return { ok: false, reason: "invalid_input", message: "The selected context is larger than the configured input limit. Remove the attachment or shorten the conversation." };
  // Revalidate at the last possible point before sending, and again before returning: a revocation never releases an answer.
  const live = await reads.riverAccess(input.tenantId);
  if (!live.allowed || live.emergencyOff || (input.projectId && !live.scopes.includes("projects") && !live.scopes.includes("integrity")) || (integrity && !live.scopes.includes("integrity")) || (sent.length > 0 && !live.scopes.includes("library"))) return { ok: false, reason: "no_access", message: RIVER_REFUSAL.no_access };
  // No reservation, no call: the database decides, under one lock per business, whether this month's limits have room.
  const reserved = await reads.reserveCall(input.tenantId).catch((): RiverReservation => ({ ok: false, reason: "controls_unverified" }));
  if (!reserved.ok) return reserved.reason === "limit_reached"
    ? { ok: false, reason: "limit_reached", message: "River has reached this month's approved limit, so nothing was sent. The business owner can review the limit in Control Centre." }
    : { ok: false, reason: "controls_unverified", message: "River cannot call AI until its approved usage controls and a genuine provider credit ceiling are verified. Nothing was sent." };
  const close = (outcome: RiverCallOutcome, usage: RiverUsage | null) => reads.closeCall(reserved.id, outcome, usage).catch(() => undefined);
  let result: RiverProviderResult;
  try { result = await provider.generate({ instructions: prompt.instructions, input: prompt.input, maxOutputTokens: Math.min(RIVER_LIMITS.outputTokens, controls!.outputTokenLimit!) }, signal); }
  catch { await close("unknown", null); return { ok: false, reason: "unavailable", message: RIVER_FAILURE.unavailable }; }
  // "unsent" only for refusals the provider never ran; a stop or an unclear failure may still have been billed.
  await close(result.ok ? "answered" : result.reason === "not_connected" || result.reason === "credits" || result.reason === "busy" || result.reason === "blocked" ? "unsent" : result.reason === "filtered" || result.reason === "empty" ? "failed" : "unknown", result.ok ? result.usage ?? null : null);
  const after = await reads.riverAccess(input.tenantId);
  if (!after.allowed || after.emergencyOff || (input.projectId && ((!after.scopes.includes("projects") && !after.scopes.includes("integrity")) || !(await reads.canViewProject(input.tenantId, input.projectId)))) || (integrity && !after.scopes.includes("integrity"))) return { ok: false, reason: "no_access", message: RIVER_REFUSAL.no_access };
  // An answer that drew on a document is released only while every such document is still current and readable for this person.
  if (found.length) {
    if (!after.scopes.includes("library")) return { ok: false, reason: "no_access", message: RIVER_REFUSAL.no_access };
    const still = await reads.libraryCurrent(input.tenantId, [...new Set(found.map((e) => e.docId))]).catch((): Record<string, number> => ({}));
    if (found.some((e) => still[e.docId] !== e.revNo)) return { ok: false, reason: "library_changed", message: LIBRARY_REFUSAL.changed };
  }
  if (!result.ok) return { ok: false, reason: result.reason, message: RIVER_FAILURE[result.reason] };
  return { ok: true, text: clipText(result.text, RIVER_LIMITS.replyChars), truncated: result.truncated, sources: prompt.sources, provider: provider.label, library: found };
}

export const LIBRARY_REFUSAL = {
  off: "River's Library access isn't switched on for you. Only the verified business owner can switch it on, person by person.",
  changed: "A Library document changed or was withdrawn while River was answering, so the answer was not shown. Ask again to use what is current.",
  draft: "River can only help the author, the owner or an Owner/Admin with an open draft, and only with River's Library access switched on for them.",
} as const;

export type RiverLibraryFind = { ok: true; query: string; extracts: RiverLibraryExtract[] } | { ok: false; reason: "no_access" | "library_off" | "invalid_input"; message: string };
/**
 * Local retrieval only: the database finds matching sections of current issued documents as the signed-in person and they are
 * shown as they are. No AI provider is involved, nothing is sent anywhere and nothing is written.
 */
export async function findInLibrary(reads: RiverReads, input: { tenantId: string; query: string }): Promise<RiverLibraryFind> {
  const query = clipText(input.query.trim(), 400);
  if (query.length < 3) return { ok: false, reason: "invalid_input", message: "Type a few words to look for." };
  const scope = await loadScope(reads, input.tenantId);
  if (!scope) return { ok: false, reason: "no_access", message: RIVER_REFUSAL.no_access };
  if (!scope.gate.scopes.includes("library")) return { ok: false, reason: "library_off", message: LIBRARY_REFUSAL.off };
  const extracts = await reads.librarySearch(input.tenantId, query).catch(() => null);
  if (extracts === null) return { ok: false, reason: "library_off", message: LIBRARY_REFUSAL.off };
  return { ok: true, query, extracts };
}

/** What is still current for this person among documents already on their screen. Empty when access has gone, which clears them all. */
export async function libraryStill(reads: RiverReads, input: { tenantId: string; docIds: string[] }): Promise<Record<string, number>> {
  const scope = await loadScope(reads, input.tenantId);
  if (!scope || !scope.gate.scopes.includes("library") || !input.docIds.length) return {};
  return reads.libraryCurrent(input.tenantId, input.docIds.slice(0, 50)).catch((): Record<string, number> => ({}));
}

export interface RiverAssistInput { tenantId: string; docId: string; heading: string; instruction: string; sectionText: string | null }
export type RiverAssist =
  | { ok: true; text: string; truncated: boolean; provider: string; sectionSent: boolean }
  | { ok: false; reason: RiverFailure | "no_access" | "controls_unverified" | "limit_reached" | "invalid_input"; message: string };
/**
 * Suggested wording for one section of a draft, for a person to read and place themselves. The same order as a question: who is
 * asking, whether they may edit this draft, then the usage controls, and only then the provider. The section's current text is
 * sent only when the author chose to include it AND the document is Public or Internal; a Confidential or Restricted draft's
 * text never leaves the OS. Nothing is saved by this: the only write is River's own usage record.
 */
export async function assistDraft(reads: RiverReads, provider: RiverProvider | null, input: RiverAssistInput, signal?: AbortSignal): Promise<RiverAssist> {
  const refuse = { ok: false as const, reason: "no_access" as const, message: LIBRARY_REFUSAL.draft };
  const heading = input.heading.trim(), instruction = input.instruction.trim();
  if (!heading || heading.length > RIVER_LIMITS.assistHeading || instruction.length < 3 || instruction.length > RIVER_LIMITS.assistInstruction || (input.sectionText?.length ?? 0) > RIVER_LIMITS.assistSection)
    return { ok: false, reason: "invalid_input", message: "Give the section a heading and say briefly what you want it to cover." };
  const scope = await loadScope(reads, input.tenantId);
  if (!scope || !scope.gate.scopes.includes("library")) return refuse;
  const draft = await reads.libraryDraft(input.tenantId, input.docId).catch(() => null);
  if (!draft) return refuse;
  if (!provider) return { ok: false, reason: "not_connected", message: RIVER_FAILURE.not_connected };
  const controls = await reads.callControls(input.tenantId);
  if (!riverCallReady(controls)) return { ok: false, reason: "controls_unverified", message: "River cannot call AI until its approved usage controls and a genuine provider credit ceiling are verified. Nothing was sent." };
  const sectionText = draft.externalOk && input.sectionText !== null && input.sectionText.trim() ? input.sectionText : null;
  // A Confidential or Restricted draft gives the provider nothing the author wrote in the document, its headings included.
  const prompt = buildAssistPrompt({ documentType: draft.type, heading: draft.externalOk ? heading : "Not provided", instruction, sectionText });
  if (prompt.input.reduce((n, m) => n + m.content.length, prompt.instructions.length) > controls!.inputCharLimit!) return { ok: false, reason: "invalid_input", message: "That request is larger than the configured input limit. Shorten it, or leave the section text out." };
  const live = await reads.riverAccess(input.tenantId);
  if (!live.allowed || live.emergencyOff || !live.scopes.includes("library") || !(await reads.libraryDraft(input.tenantId, input.docId).catch(() => null))) return refuse;
  const reserved = await reads.reserveCall(input.tenantId).catch((): RiverReservation => ({ ok: false, reason: "controls_unverified" }));
  if (!reserved.ok) return reserved.reason === "limit_reached"
    ? { ok: false, reason: "limit_reached", message: "River has reached this month's approved limit, so nothing was sent. The business owner can review the limit in Control Centre." }
    : { ok: false, reason: "controls_unverified", message: "River cannot call AI until its approved usage controls and a genuine provider credit ceiling are verified. Nothing was sent." };
  const close = (outcome: RiverCallOutcome, usage: RiverUsage | null) => reads.closeCall(reserved.id, outcome, usage).catch(() => undefined);
  let result: RiverProviderResult;
  try { result = await provider.generate({ instructions: prompt.instructions, input: prompt.input, maxOutputTokens: Math.min(RIVER_LIMITS.outputTokens, controls!.outputTokenLimit!) }, signal); }
  catch { await close("unknown", null); return { ok: false, reason: "unavailable", message: RIVER_FAILURE.unavailable }; }
  await close(result.ok ? "answered" : result.reason === "not_connected" || result.reason === "credits" || result.reason === "busy" || result.reason === "blocked" ? "unsent" : result.reason === "filtered" || result.reason === "empty" ? "failed" : "unknown", result.ok ? result.usage ?? null : null);
  const after = await reads.riverAccess(input.tenantId);
  if (!after.allowed || after.emergencyOff || !after.scopes.includes("library") || !(await reads.libraryDraft(input.tenantId, input.docId).catch(() => null))) return refuse;
  if (!result.ok) return { ok: false, reason: result.reason, message: RIVER_FAILURE[result.reason] };
  return { ok: true, text: clipText(result.text, RIVER_LIMITS.replyChars), truncated: result.truncated, provider: provider.label, sectionSent: sectionText !== null };
}
