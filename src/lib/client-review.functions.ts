import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { TOKEN } from "@/lib/domain/client-review";

/**
 * The client's side of a review link. There is no sign-in: the long random token in the link is the only key, it is
 * checked by the database (which stores only its fingerprint), works once, expires and can be withdrawn. These functions
 * return only the frozen client-safe list for that one project, and never say why a link doesn't work.
 */
const token = z.object({ token: z.string().regex(TOKEN) });
const decision = z.object({ token: z.string().regex(TOKEN), approve: z.boolean(), name: z.string().trim().min(2).max(120), note: z.string().trim().max(2000) });
type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);

export interface ClientReviewView {
  state: "open" | "answered" | "unavailable";
  business: string; projectReference: string; projectName: string; periodFrom: string; periodTo: string; expiresAt: string; note: string;
  time: { date: string; person: string; hours: number; activity: string; narrative: string }[];
  expenses: { date: string; person: string; category: string; details: string; amount: number }[];
}
const EMPTY: ClientReviewView = { state: "unavailable", business: "", projectReference: "", projectName: "", periodFrom: "", periodTo: "", expiresAt: "", note: "", time: [], expenses: [] };

export const openClientReview = createServerFn({ method: "POST" })
  .inputValidator((d: z.input<typeof token>) => token.parse(d))
  .handler(async ({ data }): Promise<ClientReviewView> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc("client_review_open", { _token: data.token });
    if (r.error) { console.error("[client-review] open failed"); return EMPTY; }
    const d = (r.data ?? {}) as Obj;
    const state = d["state"] === "open" ? "open" : d["state"] === "answered" ? "answered" : "unavailable";
    if (state !== "open") return { ...EMPTY, state };
    return {
      state, business: str(d["business"]), projectReference: str(d["project_reference"]), projectName: str(d["project_name"]), periodFrom: str(d["period_from"]),
      periodTo: str(d["period_to"]), expiresAt: str(d["expires_at"]), note: str(d["note"]),
      time: list(d["time"]).map((t) => ({ date: str(t["date"]), person: str(t["person"]), hours: Number(t["hours"] ?? 0), activity: str(t["activity"]), narrative: str(t["narrative"]) })),
      expenses: list(d["expenses"]).map((e) => ({ date: str(e["date"]), person: str(e["person"]), category: str(e["category"]), details: str(e["details"]), amount: Number(e["amount"] ?? 0) })),
    };
  });

export const decideClientReview = createServerFn({ method: "POST" })
  .inputValidator((d: z.input<typeof decision>) => decision.parse(d))
  .handler(async ({ data }): Promise<{ result: "approved" | "returned" | "answered" | "unavailable" | "check" }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc("client_review_decide", { _token: data.token, _approve: data.approve, _name: data.name, _note: data.note });
    if (r.error) return { result: /REVIEW_(NAME|REASON)/.test(r.error.message) ? "check" : "unavailable" };
    const v = r.data;
    return { result: v === "approved" || v === "returned" || v === "answered" ? v : "unavailable" };
  });
