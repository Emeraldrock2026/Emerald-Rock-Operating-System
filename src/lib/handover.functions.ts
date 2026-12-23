import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { HandoverFile } from "@/lib/commission-data";

const token = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) });
export interface HandoverView { state: "open" | "unavailable"; business: string; projectName: string; reference: string; recipient: string; expiresAt: string; files: HandoverFile[]; askFeedback: boolean; answered: boolean }
/** The token is the only authority. The checked function returns only the selected versions' labels, not the private paths or ids. Nothing is logged. */
export const openHandover = createServerFn({ method: "POST" }).inputValidator((d: z.input<typeof token>) => token.parse(d)).handler(async ({ data }): Promise<HandoverView> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: raw, error } = await supabaseAdmin.rpc("commission_handover_open", { _token: data.token });
  const r = (raw ?? {}) as Record<string, unknown>, str = (k: string) => typeof r[k] === "string" ? r[k] as string : "";
  return { state: !error && r["state"] === "open" ? "open" : "unavailable", business: str("business"), projectName: str("project_name"), reference: str("project_reference"), recipient: str("recipient"), expiresAt: str("expires_at"),
    files: Array.isArray(r["files"]) ? r["files"] as unknown as HandoverFile[] : [], askFeedback: r["ask_feedback"] === true, answered: r["answered"] === true };
});
const answer = token.extend({ name: z.string().trim().min(2).max(120), rating: z.string().max(1), comments: z.string().trim().max(3000), testimonial: z.enum(["yes", "no", "not_answered"]), testimonialText: z.string().trim().max(1000) });
/** Feedback and consent are the client's explicit answers, saved once to this handover only; no signed terms or issued evidence is changed. */
export const answerHandover = createServerFn({ method: "POST" }).inputValidator((d: z.input<typeof answer>) => answer.parse(d)).handler(async ({ data }): Promise<{ result: string }> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: result, error } = await supabaseAdmin.rpc("commission_handover_answer", { _token: data.token, _data: { name: data.name, rating: data.rating, comments: data.comments, testimonial: data.testimonial, testimonial_text: data.testimonialText } });
  return { result: error ? "unavailable" : typeof result === "string" ? result : "unavailable" };
});
