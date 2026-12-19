-- Phase 2 Finance, sixth slice: per-business read-only Xero connection. Additive only.
-- Tokens and OAuth states are service-role only. Snapshots are a separate read-only copy and never feed cash_position().

create table public.xero_connections (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'connected', 'reauthorise')),
  xero_tenant_id text,
  xero_tenant_name text,
  xero_connection_id text,
  xero_user_id text,
  candidates jsonb not null default '[]'::jsonb,
  scopes text not null default '',
  authorised_by uuid,
  authorised_at timestamptz not null default now(),
  selected_at timestamptz,
  current_run_id uuid,
  last_success_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((status = 'pending') = (xero_tenant_id is null))
);
revoke all on public.xero_connections from public, anon, authenticated;
grant select on public.xero_connections to authenticated;
grant all on public.xero_connections to service_role;
alter table public.xero_connections enable row level security;
create policy "Owner/Admins with Commercial on read the Xero connection" on public.xero_connections
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.xero_tokens (
  tenant_id uuid primary key references public.xero_connections(tenant_id) on delete cascade,
  refresh_token_enc text not null,
  access_token_enc text not null,
  access_expires_at timestamptz not null,
  refresh_lock_until timestamptz,
  rotated_at timestamptz not null default now(),
  version integer not null default 1
);
revoke all on public.xero_tokens from public, anon, authenticated;
grant all on public.xero_tokens to service_role;
alter table public.xero_tokens enable row level security;

create table public.xero_oauth_states (
  state_hash text primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  redirect_uri text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index xero_oauth_states_tenant_idx on public.xero_oauth_states (tenant_id);
revoke all on public.xero_oauth_states from public, anon, authenticated;
grant all on public.xero_oauth_states to service_role;
alter table public.xero_oauth_states enable row level security;

create table public.xero_sync_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  xero_tenant_id text not null,
  status text not null default 'loading' check (status in ('loading', 'complete')),
  started_by uuid,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  invoice_count integer not null default 0,
  payment_count integer not null default 0,
  skipped_other_currency integer not null default 0,
  paid_since date,
  constraint xero_sync_runs_tenant_id_id_key unique (tenant_id, id)
);
create index xero_sync_runs_tenant_idx on public.xero_sync_runs (tenant_id, started_at desc);
revoke all on public.xero_sync_runs from public, anon, authenticated;
grant select on public.xero_sync_runs to authenticated;
grant all on public.xero_sync_runs to service_role;
alter table public.xero_sync_runs enable row level security;
create policy "Owner/Admins with Commercial on read Xero refresh runs" on public.xero_sync_runs
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.xero_invoice_snapshots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  run_id uuid not null,
  xero_invoice_id text not null,
  invoice_number text not null default '',
  contact_name text not null default '',
  status text not null check (status in ('AUTHORISED', 'PAID')),
  issue_date date,
  due_date date,
  total numeric(14,2) not null,
  amount_paid numeric(14,2) not null,
  amount_credited numeric(14,2) not null,
  amount_due numeric(14,2) not null,
  currency text not null default 'GBP' check (currency = 'GBP'),
  constraint xero_invoice_snapshots_once unique (run_id, xero_invoice_id),
  constraint xero_invoice_snapshots_run_fk foreign key (tenant_id, run_id) references public.xero_sync_runs (tenant_id, id) on delete cascade
);
create index xero_invoice_snapshots_run_idx on public.xero_invoice_snapshots (tenant_id, run_id, due_date);
revoke all on public.xero_invoice_snapshots from public, anon, authenticated;
grant select on public.xero_invoice_snapshots to authenticated;
grant all on public.xero_invoice_snapshots to service_role;
alter table public.xero_invoice_snapshots enable row level security;
create policy "Owner/Admins with Commercial on read Xero invoice copies" on public.xero_invoice_snapshots
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.xero_payment_snapshots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  run_id uuid not null,
  xero_payment_id text not null,
  xero_invoice_id text not null,
  payment_date date,
  amount numeric(14,2) not null,
  reference text not null default '',
  constraint xero_payment_snapshots_once unique (run_id, xero_payment_id),
  constraint xero_payment_snapshots_run_fk foreign key (tenant_id, run_id) references public.xero_sync_runs (tenant_id, id) on delete cascade
);
create index xero_payment_snapshots_run_idx on public.xero_payment_snapshots (tenant_id, run_id, xero_invoice_id);
revoke all on public.xero_payment_snapshots from public, anon, authenticated;
grant select on public.xero_payment_snapshots to authenticated;
grant all on public.xero_payment_snapshots to service_role;
alter table public.xero_payment_snapshots enable row level security;
create policy "Owner/Admins with Commercial on read Xero payment copies" on public.xero_payment_snapshots
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- Makes a fully loaded run the one in use, in one step, and removes every other run. Refused if the run is not
-- complete to the row, or the business has since disconnected or chosen another organisation.
create or replace function public.xero_activate_run(_tenant uuid, _run uuid, _invoices integer, _payments integer, _skipped integer)
returns void language plpgsql set search_path = public as $$
declare c public.xero_connections; r public.xero_sync_runs; n integer; m integer;
begin
  select * into c from public.xero_connections x where x.tenant_id = _tenant for update;
  select * into r from public.xero_sync_runs x where x.tenant_id = _tenant and x.id = _run for update;
  if c.tenant_id is null or r.id is null or c.status <> 'connected' or c.xero_tenant_id is distinct from r.xero_tenant_id or r.status <> 'loading' then
    raise exception 'XERO_SYNC_SUPERSEDED: the connection changed while refreshing' using errcode = 'P0001';
  end if;
  select count(*) into n from public.xero_invoice_snapshots s where s.tenant_id = _tenant and s.run_id = _run;
  select count(*) into m from public.xero_payment_snapshots s where s.tenant_id = _tenant and s.run_id = _run;
  if _invoices is null or _payments is null or n <> _invoices or m <> _payments then
    raise exception 'XERO_SYNC_INCOMPLETE: not every row was stored' using errcode = 'P0001';
  end if;
  update public.xero_sync_runs x set status = 'complete', finished_at = now(), invoice_count = n, payment_count = m,
    skipped_other_currency = coalesce(_skipped, 0) where x.id = _run;
  update public.xero_connections x set current_run_id = _run, last_success_at = now(), last_error = null, last_error_at = null, updated_at = now()
    where x.tenant_id = _tenant;
  delete from public.xero_sync_runs x where x.tenant_id = _tenant and x.id <> _run;
end $$;
revoke execute on function public.xero_activate_run(uuid, uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.xero_activate_run(uuid, uuid, integer, integer, integer) to service_role;