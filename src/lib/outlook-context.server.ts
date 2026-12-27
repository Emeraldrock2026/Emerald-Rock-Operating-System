import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { appUserConnectorConfigured, authorizeAppUserOAuth, callAsAppUser, exchangeAppUserOAuthCode, appUserConnectionKeyUnknown, appUserReconnectRequired, disconnectAppUser } from "@/integrations/lovable/appUserConnector";
import { encryptConnectionKey, decryptConnectionKey, outlookProof, verifyOutlookProof } from "./connectionKeyCrypto.server";
import { isDateOnly, startOfWeek } from "./domain/dates";
import { readOutlookWeek } from "./outlook.server";

const GATEWAY = "https://connector-gateway.lovable.dev", CONNECTOR = "microsoft_outlook";
const SCOPES = ["openid", "profile", "email", "offline_access", "Calendars.ReadBasic"];
/** Every path verifies active staff membership and the caller's linked active person before any privileged storage or provider call. */
export async function outlookContext(db: SupabaseClient<Database>, userId: string, tenantId: string) {
  setResponseHeader("Cache-Control", "private, no-store");
  const member = await db.rpc("is_active_member", { _tenant: tenantId });
  if (member.error || member.data !== true) throw new Error("NOT_AUTHORISED: Outlook is for active staff of this business only.");
  const person = await db.from("employees").select("id").eq("tenant_id", tenantId).eq("user_id", userId).eq("active", true).maybeSingle();
  if (person.error || !person.data) throw new Error("NOT_AUTHORISED: Your login must be linked to an active person record.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // This new server-only table has no browser grants. Generated types catch up only after the separately approved migration.
  const admin = supabaseAdmin as unknown as { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = await admin.from("app_user_connections").select("tenant_id, connection_key_ciphertext").eq("user_id", userId).eq("connector_id", CONNECTOR).maybeSingle();
  if (r.error) {
    if (["42P01", "42703", "PGRST204", "PGRST205"].includes(r.error.code ?? "")) return { available: false, key: null, admin };
    throw new Error("Outlook's connection could not be read.");
  }
  const available = appUserConnectorConfigured("MICROSOFT_OUTLOOK_APP_USER_CONNECTOR_CLIENT_API_KEY");
  const key = available && r.data?.tenant_id === tenantId ? decryptConnectionKey(r.data.connection_key_ciphertext) : null;
  return { available, key, admin };
}
export async function startConnection(db: SupabaseClient<Database>, userId: string, tenantId: string) {
  const p = await outlookContext(db, userId, tenantId);
  if (!p.available) throw new Error("Outlook's private connection storage isn't switched on yet. Nothing was connected.");
  const proof = outlookProof(userId, tenantId);
  const request = getRequest();
  const url = new URL(request.url);
  const sandboxHost = url.hostname === "localhost" ? request.headers.get("x-forwarded-host") : null;
  const origin = sandboxHost ? `https://${sandboxHost}` : url.origin;
  const returnUrl = new URL("/api/public/oauth/outlook/return", origin);
  returnUrl.searchParams.set("proof", proof);
  const r = await authorizeAppUserOAuth({ gatewayBaseUrl: GATEWAY, connectorId: CONNECTOR, appUserId: userId,
    clientAPIKey: process.env['MICROSOFT_OUTLOOK_APP_USER_CONNECTOR_CLIENT_API_KEY']!, returnUrl: returnUrl.href,
    credentialsConfiguration: { scopes: SCOPES, domain_hint: "none", prompt: "select_account" } });
  return { authorizationUrl: r.authorizationUrl };
}
export async function completeConnection(db: SupabaseClient<Database>, userId: string, d: { tenantId: string; code: string; proof: string }) {
  const p = await outlookContext(db, userId, d.tenantId);
  if (!p.available || !verifyOutlookProof(d.proof, userId, d.tenantId)) throw new Error("That Outlook connection has expired or belongs to a different space. Connect again.");
  const r = await exchangeAppUserOAuthCode(GATEWAY, d.code);
  if (r.connectorId !== CONNECTOR) throw new Error("The connection was not for Outlook.");
  const saved = await p.admin.from("app_user_connections").upsert({ user_id: userId, connector_id: CONNECTOR, tenant_id: d.tenantId, connection_key_ciphertext: encryptConnectionKey(r.connectionAPIKey), updated_at: new Date().toISOString() }, { onConflict: "user_id,connector_id" });
  if (saved.error) throw new Error("Outlook consent completed, but its private connection could not be saved. Please reconnect.");
  return { ok: true };
}
export async function readConnection(db: SupabaseClient<Database>, userId: string, d: { tenantId: string; monday: string }) {
  if (!isDateOnly(d.monday) || startOfWeek(d.monday) !== d.monday) throw new Error("Choose a valid Monday.");
  const p = await outlookContext(db, userId, d.tenantId);
  if (!p.key) return { connected: false, reconnectRequired: false, overlay: { timed: [], allDay: [], skipped: 0 }, error: null };
  const key = p.key;
  return readOutlookWeek({
    read: (path) => callAsAppUser({ gatewayBaseUrl: GATEWAY, connectionAPIKey: key, connectorId: CONNECTOR, path, requiredScopes: SCOPES, init: { method: "GET", headers: { Prefer: 'outlook.timezone="Europe/London"' } } }),
    reconnect: appUserReconnectRequired, unknown: appUserConnectionKeyUnknown,
    forget: async () => { const r = await p.admin.from("app_user_connections").delete().eq("user_id", userId).eq("connector_id", CONNECTOR).eq("tenant_id", d.tenantId); if (r.error) throw new Error("Outlook could not be disconnected locally."); },
  }, d.monday);
}
export async function removeConnection(db: SupabaseClient<Database>, userId: string, tenantId: string) {
  const p = await outlookContext(db, userId, tenantId);
  if (p.key) await disconnectAppUser({ gatewayBaseUrl: GATEWAY, connectionAPIKey: p.key, connectorId: CONNECTOR });
  if (p.available) {
    const r = await p.admin.from("app_user_connections").delete().eq("user_id", userId).eq("connector_id", CONNECTOR).eq("tenant_id", tenantId);
    if (r.error) throw new Error("Outlook could not be disconnected locally.");
  }
  return { ok: true };
}
