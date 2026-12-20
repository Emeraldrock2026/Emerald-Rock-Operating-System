import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { todayIn } from "@/lib/domain/dates";
import { ONBOARD_TOKEN, checkOnboarding, isKind, onboardingSchema, type OnboardingForm, type OnboardingKind } from "@/lib/domain/onboarding";

/**
 * The client's side of an onboarding link. There is no sign-in: the long random token in the link is the only key. The database
 * stores only its fingerprint, and the link works once, expires and can be withdrawn. These functions return what the inviter typed
 * (and, after a correction request, the person's own earlier answers) and nothing from the business's records. The token is never logged.
 */
const token = z.object({ token: z.string().regex(ONBOARD_TOKEN) });
const submission = z.object({ token: z.string().regex(ONBOARD_TOKEN), form: z.unknown() });
type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export interface OnboardingView {
  state: "open" | "answered" | "unavailable";
  business: string; colour: string; kind: OnboardingKind; name: string; company: string; email: string; expiresAt: string; correctionNote: string; previous: OnboardingForm | null;
}
const EMPTY: OnboardingView = { state: "unavailable", business: "", colour: "", kind: "prospect", name: "", company: "", email: "", expiresAt: "", correctionNote: "", previous: null };

export const openOnboarding = createServerFn({ method: "POST" })
  .inputValidator((d: z.input<typeof token>) => token.parse(d))
  .handler(async ({ data }): Promise<OnboardingView> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc("client_onboarding_open", { _token: data.token });
    if (r.error) { console.error("[onboarding] open failed"); return EMPTY; }
    const d = (r.data ?? {}) as Obj;
    const state = d["state"] === "open" ? "open" : d["state"] === "answered" ? "answered" : "unavailable";
    if (state !== "open" || !isKind(d["kind"])) return { ...EMPTY, state: state === "open" ? "unavailable" : state };
    const previous = d["previous"] ? onboardingSchema.safeParse(d["previous"]) : null;
    return { state, business: str(d["business"]), colour: /^#[0-9a-f]{6}$/i.test(str(d["colour"])) ? str(d["colour"]) : "", kind: d["kind"], name: str(d["name"]), company: str(d["company"]),
      email: str(d["email"]), expiresAt: str(d["expires_at"]), correctionNote: str(d["correction_note"]), previous: previous?.success ? previous.data : null };
  });

export type SubmitResult = { result: "submitted" | "answered" | "unavailable" } | { result: "check"; errors: Record<string, string> };
export const submitOnboarding = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; form: unknown }) => submission.parse(d))
  .handler(async ({ data }): Promise<SubmitResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const open = await supabaseAdmin.rpc("client_onboarding_open", { _token: data.token });
    const o = (open.data ?? {}) as Obj;
    if (open.error || o["state"] === "unavailable" || (o["state"] === "open" && !isKind(o["kind"]))) return { result: "unavailable" };
    if (o["state"] !== "open") return { result: "answered" };
    // Every field is checked again here; the date of the declaration is the day it is received, in UK time, not what the browser says.
    const checked = checkOnboarding(o["kind"] as OnboardingKind, data.form);
    if (!checked.ok) return { result: "check", errors: checked.errors };
    const form: OnboardingForm = { ...checked.value, declaration: { ...checked.value.declaration, date: todayIn("Europe/London") } };
    const r = await supabaseAdmin.rpc("client_onboarding_submit", { _token: data.token, _data: form });
    if (r.error) { console.error("[onboarding] submit failed"); return { result: "unavailable" }; }
    return r.data === "submitted" || r.data === "answered" ? { result: r.data } : r.data === "check" ? { result: "check", errors: { form: "Some answers couldn't be accepted. Check the form and try again." } } : { result: "unavailable" };
  });
