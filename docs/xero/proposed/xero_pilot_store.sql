-- PROPOSED, NOT APPLIED. Needs Dan's explicit approval before it is applied through the project's migration workflow.
-- Restricted Xero pilot: server-only storage for ONE sign-in. Additive only: two new tables, no change to any
-- existing table, function, policy or grant. Undo with docs/xero/rollback/xero_pilot_store_rollback.sql.
--
-- Why it is needed: the pilot must keep Xero's sign-in tokens on the server between the sign-in and each manual read,
-- and it must not use xero_connections / xero_tokens, because the published site reads those. These tables hold no
-- invoice, payment, amount, contact or organisation name: only ids, sealed tokens, times and a short outcome code.
-- No signed-in user can read or write them (no grants, no policies); only the server's privileged client can.

create table public.xero_pilot_connections (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  xero_tenant_id uuid not null,
  xero_connection_id uuid not null,
  xero_user_id text not null default '' check (length(xero_user_id) <= 64),
  scopes text not null default '' check (length(scopes) <= 400),
  refresh_token_enc text not null check (refresh_token_enc like 'v1.%'),
  access_token_enc text not null check (access_token_enc like 'v1.%'),
  access_expires_at timestamptz not null,
  refresh_lock_until timestamptz,
  authorised_at timestamptz not null default now(),
  rotated_at timestamptz,
  last_read_at timestamptz,
  last_error text check (last_error is null or last_error ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  last_error_at timestamptz
);
-- At most one pilot sign-in can exist at all, whatever the application asks for.
create unique index xero_pilot_connections_single on public.xero_pilot_connections ((true));

create table public.xero_pilot_states (
  state_hash text primary key check (state_hash ~ '^[0-9a-f]{64}$'),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  redirect_uri text not null check (length(redirect_uri) <= 300),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.xero_pilot_connections enable row level security;
alter table public.xero_pilot_states enable row level security;
revoke all on public.xero_pilot_connections, public.xero_pilot_states from public, anon, authenticated;
grant select, insert, update, delete on public.xero_pilot_connections, public.xero_pilot_states to service_role;

comment on table public.xero_pilot_connections is 'Restricted Xero pilot: one server-only sign-in. No financial data. Never read by signed-in users or by Finance, cash, exports or AI.';
comment on table public.xero_pilot_states is 'Restricted Xero pilot: single-use sign-in states (hash only). Server-only.';
