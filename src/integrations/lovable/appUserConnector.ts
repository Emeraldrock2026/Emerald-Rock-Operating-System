/** Server-only connector helpers. Import only inside authenticated server handlers, never in browser code. */
function requireApiKey(): string {
  const key = process.env['LOVABLE_API_KEY'];
  if (!key) throw new Error("LOVABLE_API_KEY is not set");
  return key;
}
export async function authorizeAppUserOAuth(p: { gatewayBaseUrl: string; connectorId: string; appUserId: string; clientAPIKey: string; returnUrl: string; credentialsConfiguration?: Record<string, unknown> }) {
  const res = await fetch(`${p.gatewayBaseUrl}/api/v1/app-users/oauth2/authorize`, {
    method: "POST", headers: { Authorization: `Bearer ${requireApiKey()}`, "Content-Type": "application/json", "X-Client-Api-Key": p.clientAPIKey },
    body: JSON.stringify({ connector_id: p.connectorId, app_user_id: p.appUserId, return_url: p.returnUrl, credentials_configuration: p.credentialsConfiguration }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`App User OAuth start failed (${res.status}): ${text}`);
  const body = JSON.parse(text) as { authorization_url?: string; session_id?: string };
  if (!body.authorization_url) throw new Error("OAuth start returned no address");
  return { authorizationUrl: body.authorization_url, sessionId: body.session_id ?? "" };
}
export async function callAsAppUser(p: { gatewayBaseUrl: string; connectionAPIKey: string; connectorId: string; path: string; init?: RequestInit; requiredScopes?: string[] }) {
  const headers = new Headers(p.init?.headers);
  headers.set("Authorization", `Bearer ${requireApiKey()}`);
  headers.set("X-Connection-Api-Key", p.connectionAPIKey);
  if (p.requiredScopes?.length) headers.set("X-Lovable-Required-Scopes", p.requiredScopes.join(" "));
  return fetch(`${p.gatewayBaseUrl}/${p.connectorId}${p.path.startsWith("/") ? p.path : `/${p.path}`}`, { ...p.init, headers });
}
export async function appUserReconnectRequired(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  const body = await res.clone().json().catch(() => null) as { type?: unknown } | null;
  return typeof body?.type === "string" && body.type.startsWith("credential_");
}
export async function appUserConnectionKeyUnknown(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  const body = await res.clone().json().catch(() => null) as { type?: unknown } | null;
  return body?.type === "unknown_connection_api_key";
}
export async function disconnectAppUser(p: { gatewayBaseUrl: string; connectionAPIKey: string; connectorId: string }) {
  const res = await fetch(`${p.gatewayBaseUrl}/api/v1/app-users/connection`, { method: "DELETE", headers: { Authorization: `Bearer ${requireApiKey()}`, "X-Connection-Api-Key": p.connectionAPIKey, "Content-Type": "application/json" }, body: JSON.stringify({ connector_id: p.connectorId }) });
  const text = await res.text();
  if (!res.ok) throw new Error(`App User disconnect failed (${res.status}): ${text}`);
}
export async function exchangeAppUserOAuthCode(gatewayBaseUrl: string, code: string) {
  const res = await fetch(`${gatewayBaseUrl}/api/v1/app-users/oauth2/exchange`, { method: "POST", headers: { Authorization: `Bearer ${requireApiKey()}`, "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  const text = await res.text();
  if (!res.ok) throw new Error(`App User exchange failed (${res.status}): ${text}`);
  const body = JSON.parse(text) as { api_key?: string; connector_id?: string };
  if (!body.api_key || !body.connector_id) throw new Error("OAuth exchange returned no connection");
  return { connectionAPIKey: body.api_key, connectorId: body.connector_id };
}

/** Checks provisioned connector configuration without exposing any credential. Server-only. */
export function appUserConnectorConfigured(clientSecretName: string): boolean {
  return !!process.env['LOVABLE_API_KEY'] && !!process.env['APP_USER_CONNECTION_KEY_SECRET'] && !!process.env[clientSecretName];
}
