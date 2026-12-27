-- Separate approval from My Diary storage. Outlook credentials only, never meetings or mailbox copies.
-- Each user's one Outlook grant is bound to the business where they connected it; reconnecting elsewhere replaces it.
create table public.app_user_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  connector_id text not null,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  connection_key_ciphertext text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, connector_id)
);
create index app_user_connections_tenant_idx on public.app_user_connections (tenant_id);
revoke all on public.app_user_connections from public, anon, authenticated;
grant select, insert, update, delete on public.app_user_connections to service_role;
alter table public.app_user_connections enable row level security;
comment on table public.app_user_connections is 'Encrypted server-only per-user connector handles, bound to the business where consent completed. No browser access; no meetings, tokens or email copies.';
