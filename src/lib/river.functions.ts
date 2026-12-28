import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { riverSourceAllowed } from "./domain/river/access";
import { parseRiverControls, parseRiverGate, RIVER_CLOSED } from "./domain/river/controls";
import { libraryStillCurrent, parseLibraryExtracts, RIVER_LIMITS, riverMessagesSchema } from "./domain/river/context";
import { answerRiver, assistDraft, findInLibrary, gatewayProvider, libraryStill, RIVER_PROVIDER, riverContextView, type RiverReads } from "./river.server";

/** The signed-in person's own restricted client. Only `from().select()` and named capability and access checks are ever used on it. */
interface CallerClient {
  rpc(fn: never, args: never): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: never): { select(columns: string): Filter };
}
interface Filter extends PromiseLike<{ data: unknown; error: { message: string } | null }> {
  eq(column: string, value: string): Filter; order(column: string): Filter; limit(n: number): Filter;
  maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const ok = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error("River could not check your access."); return r.data; };
const projectRow = (v: unknown) => { const r = obj(v); return r && str(r["id"]) ? { id: str(r["id"]), reference: str(r["reference"]), name: str(r["name"]), status: str(r["status"]) } : null; };

/**
 * River's whole view of the database. Each read names the business (and project) and runs as the signed-in person, so row-level
 * access decides the result. Only display fields are selected: no people, money, HR, files or settings.
 */
/** Refuses any table or function that is not on River's short list, before the request is made. Xero and cash sources can never pass. */
function onlyRiverSources(raw: CallerClient): CallerClient {
  const refuse = (): never => { throw new Error("River may not read that."); };
  return {
    rpc: (fn, args) => (riverSourceAllowed("function", String(fn)) ? raw.rpc(fn, args) : refuse()),
    from: (table) => (riverSourceAllowed("table", String(table)) ? raw.from(table) : refuse()),
  };
}

function reads(unguarded: CallerClient, userId: string): RiverReads {
  const sb = onlyRiverSources(unguarded);
  const flag = async (fn: string, args: Record<string, string>) => ok(await sb.rpc(fn as never, args as never)) === true;
  return {
    riverAccess: async (t) => { const r = await sb.rpc("river_access" as never, { _tenant: t } as never); return r.error ? RIVER_CLOSED : parseRiverGate(r.data); },
    // The spending ledger (docs/river/proposed/river_call_ledger.sql) is not in the database yet, so these three fail and every
    // call is refused. Once it is, the database alone says whether the controls are confirmed and whether a call has room.
    callControls: async (t) => { const r = await sb.rpc("river_call_controls" as never, { _tenant: t } as never); return r.error ? null : parseRiverControls(r.data); },
    reserveCall: async (t) => {
      const r = await sb.rpc("river_reserve_call" as never, { _tenant: t } as never);
      if (!r.error && typeof r.data === "string" && r.data) return { ok: true, id: r.data };
      return { ok: false, reason: r.error?.message.includes("RIVER_LIMIT_REACHED") ? "limit_reached" : "controls_unverified" };
    },
    closeCall: async (id, outcome, usage) => { await sb.rpc("river_close_call" as never, { _call: id, _state: outcome, _input_tokens: usage?.inputTokens ?? null, _output_tokens: usage?.outputTokens ?? null } as never); },
    isActiveMember: (t) => flag("is_active_member", { _tenant: t }),
    canViewProject: (t, p) => flag("can_view_project", { _tenant: t, _project: p }),
    programmesOn: (t, p) => flag("project_module_active", { _tenant: t, _project: p, _module: "programmes" }),
    tenant: async (t) => { const r = obj(ok(await sb.from("tenants" as never).select("display_name, status").eq("id", t).maybeSingle())); return r ? { display_name: str(r["display_name"]), status: str(r["status"]) } : null; },
    membership: async (t) => { const r = obj(ok(await sb.from("tenant_memberships" as never).select("role, status, commercial_access").eq("tenant_id", t).eq("user_id", userId).maybeSingle())); return r ? { role: str(r["role"]), status: str(r["status"]), commercial_access: r["commercial_access"] === true } : null; },
    modulesOn: async (t) => { const rows = ok(await sb.from("tenant_modules" as never).select("module_id, enabled").eq("tenant_id", t)); return (Array.isArray(rows) ? rows : []).flatMap((x) => { const r = obj(x); return r && r["enabled"] === true ? [str(r["module_id"])] : []; }); },
    projects: async (t, limit) => { const rows = ok(await sb.from("projects" as never).select("id, reference, name, status").eq("tenant_id", t).order("reference").order("id").limit(limit)); return (Array.isArray(rows) ? rows : []).flatMap((x) => projectRow(x) ?? []); },
    project: async (t, p) => projectRow(ok(await sb.from("projects" as never).select("id, reference, name, status").eq("tenant_id", t).eq("id", p).maybeSingle())),
    librarySearch: async (t, query) => { const r = await sb.rpc("river_library_search" as never, { _tenant: t, _query: query } as never); return r.error ? null : parseLibraryExtracts(r.data); },
    libraryCurrent: async (t, ids) => { const r = await sb.rpc("river_library_current" as never, { _tenant: t, _docs: ids } as never); return r.error ? {} : libraryStillCurrent(r.data); },
    libraryDraft: async (t, d) => { const r = await sb.rpc("river_library_draft" as never, { _tenant: t, _doc: d } as never); const o = r.error ? null : obj(r.data); return o ? { type: str(o["type"]), externalOk: o["external_ok"] === true } : null; },
    workflow: async (t, p) => {
      // The same function the register uses; it already hides next actions the person may not see.
      const rows = ok(await sb.rpc("commission_overview" as never, { _tenant: t } as never));
      for (const x of Array.isArray(rows) ? rows : []) { const r = obj(x); if (r && r["project_id"] === p) return { stage: str(r["stage"]), on_hold: r["on_hold"] === true, action: str(r["action"]), due: str(r["due"]) || null }; }
      return null;
    },
  };
}

const uuid = z.string().uuid();
const contextSchema = z.object({ tenantId: uuid, projectId: uuid.nullable().default(null) });
/** The page's own facts: who you are here, which projects you may choose and whether AI is connected. Read-only. */
export const getRiverContext = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof contextSchema>) => contextSchema.parse(input))
  .handler(async ({ data, context }) => riverContextView(reads(context.supabase as unknown as CallerClient, context.userId), data, !!process.env["LOVABLE_API_KEY"]));

const askSchema = z.object({ tenantId: uuid, projectId: uuid.nullable().default(null), messages: riverMessagesSchema, integrity: z.unknown().optional(), integrityConfirmed: z.boolean().default(false) });
/** One question to River. The business, role, project and attachment are all re-checked here; the browser's word is never taken for any of them. */
export const askRiver = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof askSchema>) => askSchema.parse(input))
  .handler(async ({ data, context }) => {
    const provider = RIVER_PROVIDER === "lovable-ai" && process.env["LOVABLE_API_KEY"] ? gatewayProvider() : null;
    // The request's own signal: an answer is only ever abandoned because the person pressed Stop or left.
    let signal: AbortSignal | undefined;
    try { signal = getRequest().signal; } catch { signal = undefined; }
    return answerRiver(reads(context.supabase as unknown as CallerClient, context.userId), provider, { tenantId: data.tenantId, projectId: data.projectId, messages: data.messages, integrity: data.integrity ?? null, integrityConfirmed: data.integrityConfirmed }, signal);
  });

const currentProvider = () => (RIVER_PROVIDER === "lovable-ai" && process.env["LOVABLE_API_KEY"] ? gatewayProvider() : null);
const findSchema = z.object({ tenantId: uuid, query: z.string().max(RIVER_LIMITS.messageChars) });
/** Looks words up in the Library as the signed-in person and returns the matching extracts. No AI provider is called. */
export const findRiverLibrary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof findSchema>) => findSchema.parse(input))
  .handler(async ({ data, context }) => findInLibrary(reads(context.supabase as unknown as CallerClient, context.userId), data));

const stillSchema = z.object({ tenantId: uuid, docIds: z.array(uuid).max(50) });
/** Which Library documents already on the person's screen they may still read. Anything missing is cleared by the page. */
export const checkRiverLibrary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof stillSchema>) => stillSchema.parse(input))
  .handler(async ({ data, context }) => libraryStill(reads(context.supabase as unknown as CallerClient, context.userId), data));

const assistSchema = z.object({ tenantId: uuid, docId: uuid, heading: z.string().max(400), instruction: z.string().max(2000), sectionText: z.string().max(RIVER_LIMITS.assistSection).nullable().default(null) });
/** Suggested wording for one section of a draft. Returns text for a person to review; it never saves, submits, approves or publishes. */
export const assistRiverDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.input<typeof assistSchema>) => assistSchema.parse(input))
  .handler(async ({ data, context }) => {
    let signal: AbortSignal | undefined;
    try { signal = getRequest().signal; } catch { signal = undefined; }
    return assistDraft(reads(context.supabase as unknown as CallerClient, context.userId), currentProvider(), data, signal);
  });
