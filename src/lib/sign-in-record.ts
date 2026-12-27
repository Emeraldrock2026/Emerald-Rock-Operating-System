import { supabase } from "@/integrations/supabase/client";

/**
 * First OS sign-in of the day. Called once when a person has just signed in. The database takes the time from the verified
 * session itself (never from this browser), so a reload, a refreshed session or a second call records nothing new. Any failure,
 * including the feature not being switched on yet, is ignored: signing in must never depend on it.
 */
const asked = new Set<string>();
export async function recordSignIn(userId: string, signedInAt: string | null | undefined): Promise<void> {
  const key = `${userId}|${signedInAt ?? ""}`;
  const at = signedInAt ? Date.parse(signedInAt) : NaN;
  if (!Number.isFinite(at) || Date.now() - at > 120_000 || at > Date.now() + 120_000 || asked.has(key)) return;
  asked.add(key);
  try { await (supabase as unknown as { rpc(fn: string): PromiseLike<unknown> }).rpc("record_os_sign_in"); } catch { /* not switched on, or offline */ }
}
