/**
 * Where someone lands straight after signing in (the automatic step only).
 * `platformAdmin` must be the database's own answer (is_platform_admin()), never a browser-held role or an email.
 * An explicit request to choose (`choose`) is never redirected, so moving between Platform Administration and a
 * business by hand cannot bounce back.
 */
export type Landing = { to: "admin" } | { to: "choose" } | { to: "business"; tenantId: string };

export function landing(input: {
  platformAdmin: boolean;
  choose: boolean;
  /** Businesses the person can work in right now, in the order shown. */
  usableTenantIds: readonly string[];
  /** The business last opened on this device, if any. May be stale or no longer theirs. */
  lastTenantId: string | null;
}): Landing {
  if (input.choose) return { to: "choose" };
  if (input.platformAdmin) return { to: "admin" };
  if (input.lastTenantId && input.usableTenantIds.includes(input.lastTenantId)) return { to: "business", tenantId: input.lastTenantId };
  const only = input.usableTenantIds.length === 1 ? input.usableTenantIds[0] : undefined;
  return only ? { to: "business", tenantId: only } : { to: "choose" };
}
