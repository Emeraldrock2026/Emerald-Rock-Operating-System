-- PROPOSED - NOT APPLIED. Awaiting Dan's approval (see docs/xero/README.md, "Approval Requested").
-- Xero compliance controls: versioned acceptance of the privacy notice and terms, a metadata-only audit trail,
-- a per-business request budget with a refresh lease and cooldown, and one purge step for disconnect.
-- Additive only: creates five tables and nine functions. It changes no existing table, row, function or grant.
-- The only statements that delete anything are inside xero_disconnect_purge(), which runs solely when an
-- Owner/Admin disconnects a business from Xero. Applying this file deletes nothing.
-- Prerequisites: migrations 0059, 0061, 0062, 0075 and 0076 (the xero_* tables and finance_admin()).
-- Rollback: docs/xero/rollback/xero_compliance_controls_rollback.sql

-- ===== 1. Policy versions and acceptance =====
-- A version exists here only after Dan has reviewed the text and approved publishing it. Until then the table is
-- empty, nobody can accept, and every gated Xero step is refused.
create table public.xero_policy_versions (
  version text primary key check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$'),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  retired_at timestamptz
);
revoke all on public.xero_policy_versions from public, anon, authenticated;
grant all on public.xero_policy_versions to service_role;
alter table public.xero_policy_versions enable row level security;

create table public.xero_assents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  user_id uuid not null,
  policy_version text not null references public.xero_policy_versions(version),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  assented_at timestamptz not null default now(),
  constraint xero_assents_once unique (tenant_id, user_id, policy_version)
);
revoke all on public.xero_assents from public, anon, authenticated;
grant select on public.xero_assents to authenticated;
grant all on public.xero_assents to service_role;
alter table public.xero_assents enable row level security;
create policy "Owner/Admins with Commercial on read Xero policy acceptances" on public.xero_assents
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- ===== 2. Audit trail: metadata only =====
-- Who, which step, a short outcome code, how many calls. No names, Xero identifiers, amounts, tokens or payloads:
-- there is no free-text column to put them in.
create table public.xero_audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  actor_id uuid,
  action text not null check (action in ('assent', 'connect_start', 'connect_complete', 'choose', 'refresh', 'disconnect')),
  outcome text not null check (outcome ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  request_count integer check (request_count between 0 and 1000),
  policy_version text check (policy_version is null or policy_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]{1,2})?$'),
  created_at timestamptz not null default now()
);
create index xero_audit_events_tenant_idx on public.xero_audit_events (tenant_id, created_at desc);
revoke all on public.xero_audit_events from public, anon, authenticated;
grant select on public.xero_audit_events to authenticated;
grant all on public.xero_audit_events to service_role;
alter table public.xero_audit_events enable row level security;
create policy "Owner/Admins with Commercial on read the Xero audit trail" on public.xero_audit_events
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- Acceptances and audit lines are kept as written: no update, no delete, for anyone including the server.
create function public.xero_append_only() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'XERO_APPEND_ONLY: % rows are never changed or removed', tg_table_name using errcode = 'P0001';
end $$;
revoke execute on function public.xero_append_only() from public, anon, authenticated;
create trigger xero_assents_append_only before update or delete on public.xero_assents for each row execute function public.xero_append_only();
create trigger xero_assents_no_truncate before truncate on public.xero_assents for each statement execute function public.xero_append_only();
create trigger xero_audit_events_append_only before update or delete on public.xero_audit_events for each row execute function public.xero_append_only();
create trigger xero_audit_events_no_truncate before truncate on public.xero_audit_events for each statement execute function public.xero_append_only();

create function public.xero_audit_write(_tenant uuid, _actor uuid, _action text, _outcome text, _requests integer)
returns void language sql set search_path = public as $$
  insert into public.xero_audit_events (tenant_id, actor_id, action, outcome, request_count) values (_tenant, _actor, _action, _outcome, _requests)
$$;
revoke execute on function public.xero_audit_write(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.xero_audit_write(uuid, uuid, text, text, integer) to service_role;

-- What the server asks, as the signed-in person, before any gated step: the current published text and whether
-- this person has accepted exactly that text for this business. A retired or replaced version counts for nothing.
create function public.xero_gate(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v public.xero_policy_versions;
begin
  if not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  select * into v from public.xero_policy_versions x order by x.published_at desc, x.version desc limit 1;
  if not found or v.retired_at is not null then
    return jsonb_build_object('policyVersion', null, 'contentSha256', null, 'assented', false);
  end if;
  return jsonb_build_object('policyVersion', v.version, 'contentSha256', v.content_sha256, 'assented', coalesce(exists (
    select 1 from public.xero_assents a where a.tenant_id = _tenant and a.user_id = auth.uid()
      and a.policy_version = v.version and a.content_sha256 = v.content_sha256), false));
end $$;
revoke execute on function public.xero_gate(uuid) from public, anon;
grant execute on function public.xero_gate(uuid) to authenticated, service_role;

create function public.record_xero_assent(_tenant uuid, _version text, _content_sha256 text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v public.xero_policy_versions; t timestamptz;
begin
  if auth.uid() is null or not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  select * into v from public.xero_policy_versions x order by x.published_at desc, x.version desc limit 1;
  if not found or v.retired_at is not null then
    raise exception 'XERO_POLICY_UNPUBLISHED: there is no published privacy notice and terms to accept' using errcode = 'P0001';
  end if;
  if _version is distinct from v.version or _content_sha256 is distinct from v.content_sha256 then
    raise exception 'XERO_POLICY_CHANGED: that is not the current published text' using errcode = 'P0001';
  end if;
  insert into public.xero_assents (tenant_id, user_id, policy_version, content_sha256) values (_tenant, auth.uid(), v.version, v.content_sha256)
    on conflict on constraint xero_assents_once do nothing returning assented_at into t;
  if t is not null then
    insert into public.xero_audit_events (tenant_id, actor_id, action, outcome, policy_version) values (_tenant, auth.uid(), 'assent', 'OK', v.version);
  else
    select a.assented_at into t from public.xero_assents a where a.tenant_id = _tenant and a.user_id = auth.uid() and a.policy_version = v.version;
  end if;
  return t;
end $$;
revoke execute on function public.record_xero_assent(uuid, text, text) from public, anon;
grant execute on function public.record_xero_assent(uuid, text, text) to authenticated, service_role;

-- ===== 3. Request budget, refresh lease, cooldown =====
-- Xero's published limits: 60 calls a minute and 1,000 calls a day per connected organisation on the free plan,
-- with a Retry-After header when either is exceeded. The default budget is 800 in any 24 hours, leaving headroom;
-- it can never be set above 1,000 here.
create table public.xero_limits (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  daily_budget integer not null default 800 check (daily_budget between 1 and 1000),
  lease_id uuid,
  lease_until timestamptz,
  cooldown_until timestamptz,
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);
create table public.xero_request_usage (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  hour timestamptz not null,
  requests integer not null check (requests >= 0),
  primary key (tenant_id, hour)
);
revoke all on public.xero_limits, public.xero_request_usage from public, anon, authenticated;
grant select on public.xero_limits, public.xero_request_usage to authenticated;
grant all on public.xero_limits, public.xero_request_usage to service_role;
alter table public.xero_limits enable row level security;
alter table public.xero_request_usage enable row level security;
create policy "Owner/Admins with Commercial on read Xero request limits" on public.xero_limits
  for select to authenticated using ((select public.finance_admin(tenant_id)));
create policy "Owner/Admins with Commercial on read Xero request usage" on public.xero_request_usage
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- Counts _n calls for this business before they are sent. The row lock makes concurrent callers queue, so the
-- budget can never be passed by two requests arriving together. Usage is summed over the last 25 hourly buckets,
-- which is never less than the true last 24 hours. With _enforce false (disconnect only) the calls are counted but
-- never refused. Returns what is left.
create function public.xero_requests_reserve(_tenant uuid, _n integer, _lease uuid, _enforce boolean) returns integer
language plpgsql set search_path = public as $$
declare l public.xero_limits; used integer;
begin
  if _n is null or _n not between 1 and 50 then raise exception 'XERO_LIMIT_INPUT: between 1 and 50 calls at a time' using errcode = 'P0001'; end if;
  insert into public.xero_limits (tenant_id) values (_tenant) on conflict (tenant_id) do nothing;
  select * into l from public.xero_limits x where x.tenant_id = _tenant for update;
  select coalesce(sum(u.requests), 0) into used from public.xero_request_usage u where u.tenant_id = _tenant and u.hour > now() - interval '25 hours';
  if coalesce(_enforce, true) then
    if _lease is not null and (l.lease_id is distinct from _lease or l.lease_until is null or l.lease_until <= now()) then
      raise exception 'XERO_BUSY: this refresh no longer holds the connection' using errcode = 'P0001';
    end if;
    if l.blocked_until is not null and l.blocked_until > now() then
      raise exception 'XERO_COOLDOWN: Xero asked this app to wait' using errcode = 'P0001';
    end if;
    if used + _n > l.daily_budget then
      raise exception 'XERO_DAILY_BUDGET: the daily request budget for this business is used up' using errcode = 'P0001';
    end if;
  end if;
  insert into public.xero_request_usage (tenant_id, hour, requests) values (_tenant, date_trunc('hour', now()), _n)
    on conflict (tenant_id, hour) do update set requests = public.xero_request_usage.requests + excluded.requests;
  delete from public.xero_request_usage u where u.tenant_id = _tenant and u.hour < now() - interval '72 hours';
  return greatest(l.daily_budget - used - _n, 0);
end $$;

-- One refresh at a time per business. Refused while another holds the lease, during the cooldown after the last
-- refresh, while Xero's Retry-After is running, or when the budget cannot cover even the smallest refresh.
create function public.xero_refresh_begin(_tenant uuid, _min_requests integer) returns uuid
language plpgsql set search_path = public as $$
declare l public.xero_limits; used integer; v_lease uuid := gen_random_uuid();
begin
  insert into public.xero_limits (tenant_id) values (_tenant) on conflict (tenant_id) do nothing;
  select * into l from public.xero_limits x where x.tenant_id = _tenant for update;
  if l.lease_until is not null and l.lease_until > now() then
    raise exception 'XERO_BUSY: another refresh is running for this business' using errcode = 'P0001';
  end if;
  if greatest(coalesce(l.cooldown_until, '-infinity'), coalesce(l.blocked_until, '-infinity')) > now() then
    raise exception 'XERO_COOLDOWN: wait before refreshing again' using errcode = 'P0001';
  end if;
  select coalesce(sum(u.requests), 0) into used from public.xero_request_usage u where u.tenant_id = _tenant and u.hour > now() - interval '25 hours';
  if used + greatest(coalesce(_min_requests, 1), 1) > l.daily_budget then
    raise exception 'XERO_DAILY_BUDGET: the daily request budget for this business is used up' using errcode = 'P0001';
  end if;
  update public.xero_limits x set lease_id = v_lease, lease_until = now() + interval '3 minutes', updated_at = now() where x.tenant_id = _tenant;
  return v_lease;
end $$;

-- Ends the refresh that holds this lease, once. Success: five minutes before the next. Failure: one minute.
-- Rate limited: nothing more is sent until Xero's Retry-After has passed (15 minutes when it gave none; 1 minute to 1 day).
create function public.xero_refresh_end(_tenant uuid, _lease uuid, _outcome text, _retry_after integer) returns boolean
language plpgsql set search_path = public as $$
declare l public.xero_limits; v_wait interval;
begin
  select * into l from public.xero_limits x where x.tenant_id = _tenant for update;
  if not found or l.lease_id is null or l.lease_id is distinct from _lease then return false; end if;
  v_wait := case _outcome when 'ok' then interval '5 minutes' when 'rate_limited' then make_interval(secs => least(greatest(coalesce(_retry_after, 900), 60), 86400)) else interval '1 minute' end;
  update public.xero_limits x set lease_id = null, lease_until = null, cooldown_until = now() + v_wait,
    blocked_until = case when _outcome = 'rate_limited' then greatest(coalesce(x.blocked_until, '-infinity'), now() + v_wait) else x.blocked_until end,
    updated_at = now() where x.tenant_id = _tenant;
  return true;
end $$;

-- A "too many requests" answer outside a refresh (sign-in or choosing an organisation).
create function public.xero_note_rate_limit(_tenant uuid, _retry_after integer) returns void
language plpgsql set search_path = public as $$
begin
  insert into public.xero_limits (tenant_id) values (_tenant) on conflict (tenant_id) do nothing;
  update public.xero_limits x set blocked_until = greatest(coalesce(x.blocked_until, '-infinity'),
    now() + make_interval(secs => least(greatest(coalesce(_retry_after, 900), 60), 86400))), updated_at = now() where x.tenant_id = _tenant;
end $$;

-- ===== 4. Disconnect: remove every copy taken from Xero =====
-- Removes: the copy of invoices and payments, balances chosen for the cash forecast (including ones already removed
-- from it), contact links, tokens, pending sign-ins and the connection itself; blanks Xero identifiers on any export
-- record. Keeps: invoices, receipts, drafts and cash entries recorded in this app, the audit trail, acceptances and the
-- request counters (so reconnecting cannot reset the daily budget). Returns counts only.
create function public.xero_disconnect_purge(_tenant uuid) returns jsonb
language plpgsql set search_path = public as $$
declare v_inv integer; v_pay integer; v_sel integer; v_links integer;
begin
  perform 1 from public.xero_connections x where x.tenant_id = _tenant for update;
  select count(*) into v_inv from public.xero_invoice_snapshots s where s.tenant_id = _tenant;
  select count(*) into v_pay from public.xero_payment_snapshots s where s.tenant_id = _tenant;
  delete from public.xero_sync_runs r where r.tenant_id = _tenant;
  delete from public.xero_cash_selections s where s.tenant_id = _tenant;
  get diagnostics v_sel = row_count;
  delete from public.xero_contact_links k where k.tenant_id = _tenant;
  get diagnostics v_links = row_count;
  update public.xero_invoice_pushes p set xero_invoice_id = null, xero_invoice_number = null, updated_at = now()
    where p.tenant_id = _tenant and (p.xero_invoice_id is not null or p.xero_invoice_number is not null);
  delete from public.xero_connections x where x.tenant_id = _tenant;
  delete from public.xero_oauth_states s where s.tenant_id = _tenant;
  update public.xero_limits x set lease_id = null, lease_until = null, updated_at = now() where x.tenant_id = _tenant;
  return jsonb_build_object('invoices', v_inv, 'payments', v_pay, 'selections', v_sel, 'contactLinks', v_links);
end $$;

revoke execute on function public.xero_requests_reserve(uuid, integer, uuid, boolean), public.xero_refresh_begin(uuid, integer),
  public.xero_refresh_end(uuid, uuid, text, integer), public.xero_note_rate_limit(uuid, integer), public.xero_disconnect_purge(uuid)
  from public, anon, authenticated;
grant execute on function public.xero_requests_reserve(uuid, integer, uuid, boolean), public.xero_refresh_begin(uuid, integer),
  public.xero_refresh_end(uuid, uuid, text, integer), public.xero_note_rate_limit(uuid, integer), public.xero_disconnect_purge(uuid)
  to service_role;
