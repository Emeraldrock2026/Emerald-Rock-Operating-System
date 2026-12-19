-- Phase 2 Finance, fifth slice: cash flow and payment tracking. Additive only.
-- Everything is typed by the owner: nothing is assumed issued, received or paid, and nothing is sent anywhere.

create or replace function public.cash_today(_tenant uuid)
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce(nullif(t.timezone, ''), 'Europe/London'))::date from public.tenants t where t.id = _tenant
$$;
revoke execute on function public.cash_today(uuid) from public, anon, authenticated;

create or replace function public.cash_guard(_tenant uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: cash flow needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.cash_guard(uuid) from public, anon, authenticated;

create or replace function public.cash_money_ok(_amount numeric)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(_amount > 0 and _amount <= 99999999999.99 and round(_amount, 2) = _amount, false)
$$;
revoke execute on function public.cash_money_ok(numeric) from public, anon, authenticated;

-- ===== Issued invoices =====
create table public.issued_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null,
  source text not null default 'manual' check (source in ('manual', 'xero')),
  external_id text,
  client_id uuid not null,
  client_name text not null,
  invoice_number text not null check (char_length(invoice_number) between 1 and 50),
  issue_date date not null,
  due_date date not null,
  gross_total numeric(14,2) not null check (gross_total > 0),
  currency text not null default 'GBP' check (currency = 'GBP'),
  draft_id uuid,
  note text not null default '' check (char_length(note) <= 500),
  expected_date date,
  follow_up_note text not null default '' check (char_length(follow_up_note) <= 1000),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  check (due_date >= issue_date),
  constraint issued_invoices_tenant_id_id_key unique (tenant_id, id),
  constraint issued_invoices_request_key unique (tenant_id, request_id),
  constraint issued_invoices_client_fk foreign key (tenant_id, client_id) references public.clients (tenant_id, id),
  constraint issued_invoices_draft_fk foreign key (tenant_id, draft_id) references public.invoice_drafts (tenant_id, id)
);
create unique index issued_invoices_number_live on public.issued_invoices (tenant_id, lower(invoice_number)) where cancelled_at is null;
create unique index issued_invoices_draft_live on public.issued_invoices (tenant_id, draft_id) where draft_id is not null and cancelled_at is null;
create index issued_invoices_client_idx on public.issued_invoices (tenant_id, client_id);
create index issued_invoices_due_idx on public.issued_invoices (tenant_id, due_date);
revoke all on public.issued_invoices from public, anon, authenticated;
grant select on public.issued_invoices to authenticated;
grant all on public.issued_invoices to service_role;
alter table public.issued_invoices enable row level security;
create policy "Owner/Admins with Commercial on read issued invoices" on public.issued_invoices
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.invoice_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_id uuid not null,
  request_id uuid not null,
  source text not null default 'manual' check (source in ('manual', 'xero')),
  external_id text,
  received_on date not null,
  amount numeric(14,2) not null check (amount <> 0),
  reverses_id uuid references public.invoice_receipts(id),
  note text not null default '' check (char_length(note) <= 500),
  recorded_by uuid,
  recorded_at timestamptz not null default now(),
  check ((reverses_id is null and amount > 0) or (reverses_id is not null and amount < 0)),
  constraint invoice_receipts_request_key unique (tenant_id, request_id),
  constraint invoice_receipts_invoice_fk foreign key (tenant_id, invoice_id) references public.issued_invoices (tenant_id, id) on delete cascade
);
create unique index invoice_receipts_reversed_once on public.invoice_receipts (reverses_id) where reverses_id is not null;
create index invoice_receipts_invoice_idx on public.invoice_receipts (tenant_id, invoice_id, received_on);
create index invoice_receipts_day_idx on public.invoice_receipts (tenant_id, received_on);
revoke all on public.invoice_receipts from public, anon, authenticated;
grant select on public.invoice_receipts to authenticated;
grant all on public.invoice_receipts to service_role;
alter table public.invoice_receipts enable row level security;
create policy "Owner/Admins with Commercial on read invoice receipts" on public.invoice_receipts
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.issued_invoice_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  invoice_id uuid not null,
  action text not null check (action in ('recorded', 'receipt', 'reversal', 'follow_up', 'cancelled')),
  detail text not null default '',
  amount numeric(14,2),
  actor_id uuid,
  occurred_at timestamptz not null default now(),
  constraint issued_invoice_events_invoice_fk foreign key (tenant_id, invoice_id) references public.issued_invoices (tenant_id, id) on delete cascade
);
create index issued_invoice_events_invoice_idx on public.issued_invoice_events (tenant_id, invoice_id, occurred_at);
revoke all on public.issued_invoice_events from public, anon, authenticated;
grant select on public.issued_invoice_events to authenticated;
grant all on public.issued_invoice_events to service_role;
alter table public.issued_invoice_events enable row level security;
create policy "Owner/Admins with Commercial on read issued invoice history" on public.issued_invoice_events
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- ===== Opening balance, outflows, reserve =====
create table public.cash_balances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  source text not null default 'manual' check (source in ('manual', 'xero')),
  balance_date date not null,
  amount numeric(14,2) not null,
  note text not null default '' check (char_length(note) <= 500),
  recorded_by uuid,
  recorded_at timestamptz not null default now()
);
create index cash_balances_latest_idx on public.cash_balances (tenant_id, recorded_at desc);
revoke all on public.cash_balances from public, anon, authenticated;
grant select on public.cash_balances to authenticated;
grant all on public.cash_balances to service_role;
alter table public.cash_balances enable row level security;
create policy "Owner/Admins with Commercial on read cash balances" on public.cash_balances
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.cash_outflows (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null,
  source text not null default 'manual' check (source in ('manual', 'xero')),
  planned_date date not null,
  description text not null check (char_length(description) between 1 and 200),
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'planned' check (status in ('planned', 'paid', 'cancelled')),
  paid_on date,
  paid_amount numeric(14,2) check (paid_amount > 0),
  cancel_reason text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  check ((status = 'paid') = (paid_on is not null and paid_amount is not null)),
  constraint cash_outflows_tenant_id_id_key unique (tenant_id, id),
  constraint cash_outflows_request_key unique (tenant_id, request_id)
);
create index cash_outflows_planned_idx on public.cash_outflows (tenant_id, status, planned_date);
create index cash_outflows_paid_idx on public.cash_outflows (tenant_id, paid_on) where status = 'paid';
revoke all on public.cash_outflows from public, anon, authenticated;
grant select on public.cash_outflows to authenticated;
grant all on public.cash_outflows to service_role;
alter table public.cash_outflows enable row level security;
create policy "Owner/Admins with Commercial on read cash outflows" on public.cash_outflows
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.cash_outflow_changes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  outflow_id uuid not null,
  action text not null check (action in ('added', 'changed', 'paid', 'payment_withdrawn', 'cancelled')),
  old_values jsonb,
  new_values jsonb,
  reason text not null default '',
  changed_by uuid,
  changed_at timestamptz not null default now(),
  constraint cash_outflow_changes_outflow_fk foreign key (tenant_id, outflow_id) references public.cash_outflows (tenant_id, id) on delete cascade
);
create index cash_outflow_changes_outflow_idx on public.cash_outflow_changes (tenant_id, outflow_id, changed_at);
revoke all on public.cash_outflow_changes from public, anon, authenticated;
grant select on public.cash_outflow_changes to authenticated;
grant all on public.cash_outflow_changes to service_role;
alter table public.cash_outflow_changes enable row level security;
create policy "Owner/Admins with Commercial on read cash outflow history" on public.cash_outflow_changes
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.cash_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  reserve numeric(14,2) check (reserve >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1
);
revoke all on public.cash_settings from public, anon, authenticated;
grant select on public.cash_settings to authenticated;
grant all on public.cash_settings to service_role;
alter table public.cash_settings enable row level security;
create policy "Owner/Admins with Commercial on read cash settings" on public.cash_settings
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- Kept history: receipts, invoice history, balances and outflow history never change.
create or replace function public.guard_cash_history()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'CASH_HISTORY_LOCKED: cash records are kept as recorded and cannot be changed' using errcode = 'P0001';
end $$;
create trigger invoice_receipts_locked before update on public.invoice_receipts for each row execute function public.guard_cash_history();
create trigger issued_invoice_events_locked before update on public.issued_invoice_events for each row execute function public.guard_cash_history();
create trigger cash_balances_locked before update on public.cash_balances for each row execute function public.guard_cash_history();
create trigger cash_outflow_changes_locked before update on public.cash_outflow_changes for each row execute function public.guard_cash_history();

-- The original amounts and identity of an issued invoice never change.
create or replace function public.guard_issued_invoice()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.gross_total is distinct from old.gross_total or new.invoice_number is distinct from old.invoice_number
     or new.client_id is distinct from old.client_id or new.client_name is distinct from old.client_name
     or new.issue_date is distinct from old.issue_date or new.due_date is distinct from old.due_date
     or new.draft_id is distinct from old.draft_id or new.tenant_id is distinct from old.tenant_id
     or new.request_id is distinct from old.request_id or old.cancelled_at is not null then
    raise exception 'CASH_HISTORY_LOCKED: an issued invoice keeps its original details' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger issued_invoices_guard before update on public.issued_invoices for each row execute function public.guard_issued_invoice();

-- A reviewed draft recorded as issued can't be voided or sent back to draft, so its hours can't be billed again.
create or replace function public.guard_issued_draft()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'reviewed' and new.status <> 'reviewed' and exists (
      select 1 from public.issued_invoices i where i.tenant_id = old.tenant_id and i.draft_id = old.id and i.cancelled_at is null) then
    raise exception 'DRAFT_ISSUED: this draft is recorded as an issued invoice and cannot be voided or changed' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoice_drafts_issued_guard before update on public.invoice_drafts for each row execute function public.guard_issued_draft();

-- Each invoice with what has been received against it. Reads as the caller, so the table rules above apply.
create view public.issued_invoice_balances with (security_invoker = true) as
  select i.id, i.tenant_id, i.source, i.client_id, i.client_name, i.invoice_number, i.issue_date, i.due_date, i.gross_total, i.draft_id, i.note,
         i.expected_date, i.follow_up_note, i.cancelled_at, i.cancel_reason, i.created_at, i.version,
         coalesce(r.received, 0)::numeric(14,2) as received, (i.gross_total - coalesce(r.received, 0))::numeric(14,2) as outstanding, r.last_received_on
  from public.issued_invoices i
  left join lateral (select sum(x.amount) as received, max(x.received_on) filter (where x.amount > 0) as last_received_on
                     from public.invoice_receipts x where x.tenant_id = i.tenant_id and x.invoice_id = i.id) r on true;
revoke all on public.issued_invoice_balances from public, anon, authenticated;
grant select on public.issued_invoice_balances to authenticated, service_role;

-- ===== Actions =====
create or replace function public.record_issued_invoice(
  _tenant uuid, _client uuid, _invoice_number text, _issue_date date, _due_date date, _gross_total numeric, _draft uuid, _note text, _request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_name text; d record; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.cash_guard(_tenant);
  if _request_id is null then raise exception 'CASH_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('issued_invoice:' || _tenant::text, 0));
  select i.id into v_id from public.issued_invoices i where i.tenant_id = _tenant and i.request_id = _request_id;
  if found then return v_id; end if;
  if not public.invoice_export_text_ok(_invoice_number, 50, true) or char_length(v_note) > 500 then
    raise exception 'CASH_TEXT: the invoice number is needed, up to 50 characters, and notes up to 500' using errcode = 'P0001';
  end if;
  if _issue_date is null or _due_date is null or _issue_date > public.cash_today(_tenant) or _due_date < _issue_date then
    raise exception 'CASH_DATE: the issue date cannot be in the future and the due date cannot be before it' using errcode = 'P0001';
  end if;
  if not public.cash_money_ok(_gross_total) then
    raise exception 'CASH_AMOUNT: the amount must be above 0, in pounds and pence' using errcode = 'P0001';
  end if;
  select c.name into v_name from public.clients c where c.tenant_id = _tenant and c.id = _client;
  if not found then raise exception 'CASH_CLIENT: choose a client of this business' using errcode = 'P0001'; end if;
  if exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and lower(i.invoice_number) = lower(_invoice_number) and i.cancelled_at is null) then
    raise exception 'CASH_NUMBER_USED: that invoice number is already recorded' using errcode = 'P0001';
  end if;
  if _draft is not null then
    select x.status, x.client_id into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft for update;
    if not found or d.status <> 'reviewed' then
      raise exception 'CASH_DRAFT_NOT_REVIEWED: only a reviewed draft that has not been voided can be linked' using errcode = 'P0001';
    end if;
    if d.client_id <> _client then
      raise exception 'CASH_DRAFT_CLIENT: that draft is for a different client' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and i.draft_id = _draft and i.cancelled_at is null) then
      raise exception 'CASH_DRAFT_LINKED: that draft is already recorded as an issued invoice' using errcode = 'P0001';
    end if;
  end if;
  insert into public.issued_invoices (tenant_id, request_id, client_id, client_name, invoice_number, issue_date, due_date, gross_total, draft_id, note, created_by)
  values (_tenant, _request_id, _client, v_name, _invoice_number, _issue_date, _due_date, _gross_total, _draft, v_note, auth.uid())
  returning id into v_id;
  insert into public.issued_invoice_events (tenant_id, invoice_id, action, amount, actor_id) values (_tenant, v_id, 'recorded', _gross_total, auth.uid());
  return v_id;
end $$;

create or replace function public.record_invoice_receipt(
  _tenant uuid, _invoice uuid, _received_on date, _amount numeric, _note text, _expected_version integer, _request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare i public.issued_invoices; v_id uuid; v_received numeric; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.cash_guard(_tenant);
  if _request_id is null then raise exception 'CASH_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  select * into i from public.issued_invoices x where x.tenant_id = _tenant and x.id = _invoice for update;
  if not found then raise exception 'CASH_NOT_FOUND: that invoice no longer exists' using errcode = 'P0001'; end if;
  select r.id into v_id from public.invoice_receipts r where r.tenant_id = _tenant and r.request_id = _request_id;
  if found then return v_id; end if;
  if i.cancelled_at is not null then raise exception 'CASH_CANCELLED: that invoice record was cancelled' using errcode = 'P0001'; end if;
  if _expected_version is null or i.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then raise exception 'CASH_TEXT: keep notes to 500 characters' using errcode = 'P0001'; end if;
  if _received_on is null or _received_on > public.cash_today(_tenant) then
    raise exception 'CASH_DATE: a receipt cannot be dated in the future' using errcode = 'P0001';
  end if;
  if not public.cash_money_ok(_amount) then
    raise exception 'CASH_AMOUNT: the amount must be above 0, in pounds and pence' using errcode = 'P0001';
  end if;
  select coalesce(sum(r.amount), 0) into v_received from public.invoice_receipts r where r.tenant_id = _tenant and r.invoice_id = _invoice;
  if _amount > i.gross_total - v_received then
    raise exception 'CASH_OVER: that is more than is outstanding on this invoice' using errcode = 'P0001';
  end if;
  insert into public.invoice_receipts (tenant_id, invoice_id, request_id, received_on, amount, note, recorded_by)
  values (_tenant, _invoice, _request_id, _received_on, _amount, v_note, auth.uid()) returning id into v_id;
  update public.issued_invoices x set version = x.version + 1, updated_at = now() where x.tenant_id = _tenant and x.id = _invoice;
  insert into public.issued_invoice_events (tenant_id, invoice_id, action, detail, amount, actor_id)
  values (_tenant, _invoice, 'receipt', to_char(_received_on, 'DD/MM/YYYY'), _amount, auth.uid());
  return v_id;
end $$;

create or replace function public.reverse_invoice_receipt(
  _tenant uuid, _receipt uuid, _reversed_on date, _reason text, _expected_version integer, _request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.invoice_receipts; i public.issued_invoices; v_id uuid; v_reason text := btrim(coalesce(_reason, ''));
begin
  perform public.cash_guard(_tenant);
  if _request_id is null then raise exception 'CASH_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  select * into r from public.invoice_receipts x where x.tenant_id = _tenant and x.id = _receipt and x.reverses_id is null;
  if not found then raise exception 'CASH_NOT_FOUND: that receipt no longer exists' using errcode = 'P0001'; end if;
  select * into i from public.issued_invoices x where x.tenant_id = _tenant and x.id = r.invoice_id for update;
  select x.id into v_id from public.invoice_receipts x where x.tenant_id = _tenant and x.request_id = _request_id;
  if found then return v_id; end if;
  if _expected_version is null or i.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoice_receipts x where x.reverses_id = _receipt) then
    raise exception 'CASH_REVERSED: that receipt has already been reversed' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'CASH_REASON: say why, in up to 500 characters' using errcode = 'P0001';
  end if;
  if _reversed_on is null or _reversed_on < r.received_on or _reversed_on > public.cash_today(_tenant) then
    raise exception 'CASH_DATE: the reversal date must be on or after the receipt and not in the future' using errcode = 'P0001';
  end if;
  insert into public.invoice_receipts (tenant_id, invoice_id, request_id, received_on, amount, reverses_id, note, recorded_by)
  values (_tenant, r.invoice_id, _request_id, _reversed_on, -r.amount, _receipt, v_reason, auth.uid()) returning id into v_id;
  update public.issued_invoices x set version = x.version + 1, updated_at = now() where x.tenant_id = _tenant and x.id = r.invoice_id;
  insert into public.issued_invoice_events (tenant_id, invoice_id, action, detail, amount, actor_id)
  values (_tenant, r.invoice_id, 'reversal', v_reason, -r.amount, auth.uid());
  return v_id;
end $$;

create or replace function public.set_invoice_follow_up(_tenant uuid, _invoice uuid, _expected_date date, _note text, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare i public.issued_invoices; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.cash_guard(_tenant);
  select * into i from public.issued_invoices x where x.tenant_id = _tenant and x.id = _invoice for update;
  if not found then raise exception 'CASH_NOT_FOUND: that invoice no longer exists' using errcode = 'P0001'; end if;
  if i.cancelled_at is not null then raise exception 'CASH_CANCELLED: that invoice record was cancelled' using errcode = 'P0001'; end if;
  if _expected_version is null or i.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 1000 then raise exception 'CASH_TEXT: keep the follow-up note to 1,000 characters' using errcode = 'P0001'; end if;
  if _expected_date is not null and _expected_date is distinct from i.expected_date and _expected_date < public.cash_today(_tenant) then
    raise exception 'CASH_DATE: the expected date cannot be in the past' using errcode = 'P0001';
  end if;
  update public.issued_invoices x set expected_date = _expected_date, follow_up_note = v_note, version = x.version + 1, updated_at = now()
    where x.tenant_id = _tenant and x.id = _invoice;
  insert into public.issued_invoice_events (tenant_id, invoice_id, action, detail, actor_id)
  values (_tenant, _invoice, 'follow_up', case when _expected_date is null then 'No expected date' else 'Expected ' || to_char(_expected_date, 'DD/MM/YYYY') end
    || case when v_note = '' then '' else ' — ' || v_note end, auth.uid());
  return i.version + 1;
end $$;

create or replace function public.cancel_issued_invoice(_tenant uuid, _invoice uuid, _reason text, _expected_version integer)
returns void language plpgsql security definer set search_path = public as $$
declare i public.issued_invoices; v_reason text := btrim(coalesce(_reason, ''));
begin
  perform public.cash_guard(_tenant);
  select * into i from public.issued_invoices x where x.tenant_id = _tenant and x.id = _invoice for update;
  if not found then raise exception 'CASH_NOT_FOUND: that invoice no longer exists' using errcode = 'P0001'; end if;
  if i.cancelled_at is not null then raise exception 'CASH_CANCELLED: that invoice record was already cancelled' using errcode = 'P0001'; end if;
  if _expected_version is null or i.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'CASH_REASON: say why, in up to 500 characters' using errcode = 'P0001';
  end if;
  if (select coalesce(sum(r.amount), 0) from public.invoice_receipts r where r.tenant_id = _tenant and r.invoice_id = _invoice) <> 0 then
    raise exception 'CASH_HAS_RECEIPTS: reverse the receipts on this invoice first' using errcode = 'P0001';
  end if;
  update public.issued_invoices x set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason, version = x.version + 1, updated_at = now()
    where x.tenant_id = _tenant and x.id = _invoice;
  insert into public.issued_invoice_events (tenant_id, invoice_id, action, detail, actor_id) values (_tenant, _invoice, 'cancelled', v_reason, auth.uid());
end $$;

create or replace function public.set_cash_opening_balance(_tenant uuid, _date date, _amount numeric, _note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.cash_guard(_tenant);
  if _date is null or _date > public.cash_today(_tenant) then
    raise exception 'CASH_DATE: the balance date cannot be in the future' using errcode = 'P0001';
  end if;
  if _amount is null or abs(_amount) > 99999999999.99 or round(_amount, 2) <> _amount then
    raise exception 'CASH_AMOUNT: enter the balance in pounds and pence' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then raise exception 'CASH_TEXT: keep notes to 500 characters' using errcode = 'P0001'; end if;
  insert into public.cash_balances (tenant_id, balance_date, amount, note, recorded_by) values (_tenant, _date, _amount, v_note, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_cash_reserve(_tenant uuid, _reserve numeric, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  perform public.cash_guard(_tenant);
  if _reserve is not null and (_reserve < 0 or _reserve > 99999999999.99 or round(_reserve, 2) <> _reserve) then
    raise exception 'CASH_AMOUNT: the reserve must be 0 or more, in pounds and pence' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cash_settings:' || _tenant::text, 0));
  select s.version into v from public.cash_settings s where s.tenant_id = _tenant for update;
  if not found then
    if _expected_version is not null then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    insert into public.cash_settings (tenant_id, reserve, updated_by) values (_tenant, _reserve, auth.uid());
    return 1;
  end if;
  if _expected_version is null or v <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  update public.cash_settings s set reserve = _reserve, version = s.version + 1, updated_at = now(), updated_by = auth.uid() where s.tenant_id = _tenant;
  return v + 1;
end $$;

create or replace function public.save_cash_outflow(
  _tenant uuid, _planned_date date, _description text, _amount numeric, _request_id uuid,
  _paid_on date default null, _outflow uuid default null, _expected_version integer default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare o public.cash_outflows; v_id uuid; v_desc text := btrim(coalesce(_description, ''));
begin
  perform public.cash_guard(_tenant);
  if _planned_date is null then raise exception 'CASH_DATE: a date is needed' using errcode = 'P0001'; end if;
  if char_length(v_desc) < 1 or char_length(v_desc) > 200 then
    raise exception 'CASH_TEXT: describe the outflow in up to 200 characters' using errcode = 'P0001';
  end if;
  if not public.cash_money_ok(_amount) then
    raise exception 'CASH_AMOUNT: the amount must be above 0, in pounds and pence' using errcode = 'P0001';
  end if;
  if _outflow is null then
    if _request_id is null then raise exception 'CASH_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtextextended('cash_outflow:' || _tenant::text, 0));
    select x.id into v_id from public.cash_outflows x where x.tenant_id = _tenant and x.request_id = _request_id;
    if found then return v_id; end if;
    if _paid_on is not null and _paid_on > public.cash_today(_tenant) then
      raise exception 'CASH_DATE: a payment cannot be dated in the future' using errcode = 'P0001';
    end if;
    insert into public.cash_outflows (tenant_id, request_id, planned_date, description, amount, status, paid_on, paid_amount, created_by)
    values (_tenant, _request_id, _planned_date, v_desc, _amount, case when _paid_on is null then 'planned' else 'paid' end, _paid_on,
            case when _paid_on is null then null else _amount end, auth.uid())
    returning * into o;
    insert into public.cash_outflow_changes (tenant_id, outflow_id, action, new_values, changed_by)
    values (_tenant, o.id, 'added', jsonb_build_object('planned_date', o.planned_date, 'description', o.description, 'amount', o.amount, 'status', o.status, 'paid_on', o.paid_on), auth.uid());
    return o.id;
  end if;
  select * into o from public.cash_outflows x where x.tenant_id = _tenant and x.id = _outflow for update;
  if not found then raise exception 'CASH_NOT_FOUND: that outflow no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or o.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if o.status <> 'planned' then
    raise exception 'CASH_OUTFLOW_LOCKED: only a planned outflow can be changed' using errcode = 'P0001';
  end if;
  update public.cash_outflows x set planned_date = _planned_date, description = v_desc, amount = _amount, version = x.version + 1, updated_at = now()
    where x.tenant_id = _tenant and x.id = _outflow;
  insert into public.cash_outflow_changes (tenant_id, outflow_id, action, old_values, new_values, changed_by)
  values (_tenant, _outflow, 'changed', jsonb_build_object('planned_date', o.planned_date, 'description', o.description, 'amount', o.amount),
          jsonb_build_object('planned_date', _planned_date, 'description', v_desc, 'amount', _amount), auth.uid());
  return _outflow;
end $$;

create or replace function public.set_cash_outflow_status(
  _tenant uuid, _outflow uuid, _action text, _paid_on date, _paid_amount numeric, _reason text, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare o public.cash_outflows; v_reason text := btrim(coalesce(_reason, ''));
begin
  perform public.cash_guard(_tenant);
  select * into o from public.cash_outflows x where x.tenant_id = _tenant and x.id = _outflow for update;
  if not found then raise exception 'CASH_NOT_FOUND: that outflow no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or o.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 500 then raise exception 'CASH_REASON: say why, in up to 500 characters' using errcode = 'P0001'; end if;
  if _action = 'pay' and o.status = 'planned' then
    if _paid_on is null or _paid_on > public.cash_today(_tenant) then
      raise exception 'CASH_DATE: a payment cannot be dated in the future' using errcode = 'P0001';
    end if;
    if not public.cash_money_ok(_paid_amount) then
      raise exception 'CASH_AMOUNT: the amount must be above 0, in pounds and pence' using errcode = 'P0001';
    end if;
    update public.cash_outflows x set status = 'paid', paid_on = _paid_on, paid_amount = _paid_amount, version = x.version + 1, updated_at = now()
      where x.tenant_id = _tenant and x.id = _outflow;
    insert into public.cash_outflow_changes (tenant_id, outflow_id, action, new_values, changed_by)
    values (_tenant, _outflow, 'paid', jsonb_build_object('paid_on', _paid_on, 'paid_amount', _paid_amount), auth.uid());
  elsif _action = 'unpay' and o.status = 'paid' then
    if char_length(v_reason) < 3 then raise exception 'CASH_REASON: say why, in up to 500 characters' using errcode = 'P0001'; end if;
    update public.cash_outflows x set status = 'planned', paid_on = null, paid_amount = null, version = x.version + 1, updated_at = now()
      where x.tenant_id = _tenant and x.id = _outflow;
    insert into public.cash_outflow_changes (tenant_id, outflow_id, action, old_values, reason, changed_by)
    values (_tenant, _outflow, 'payment_withdrawn', jsonb_build_object('paid_on', o.paid_on, 'paid_amount', o.paid_amount), v_reason, auth.uid());
  elsif _action = 'cancel' and o.status = 'planned' then
    if char_length(v_reason) < 3 then raise exception 'CASH_REASON: say why, in up to 500 characters' using errcode = 'P0001'; end if;
    update public.cash_outflows x set status = 'cancelled', cancel_reason = v_reason, version = x.version + 1, updated_at = now()
      where x.tenant_id = _tenant and x.id = _outflow;
    insert into public.cash_outflow_changes (tenant_id, outflow_id, action, reason, changed_by) values (_tenant, _outflow, 'cancelled', v_reason, auth.uid());
  else
    raise exception 'BAD_TRANSITION: a % outflow cannot be changed that way', o.status using errcode = 'P0001';
  end if;
  return o.version + 1;
end $$;

-- Everything the cash screen needs in one read. Movements on or before the balance date are taken to be inside the
-- balance; movements after it (up to today) are returned once, by day. Nothing is forecast here: bucketing is a tested rule in the app.
create or replace function public.cash_position(_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date; b public.cash_balances; v_open jsonb; v_in jsonb := '[]'::jsonb; v_out jsonb := '[]'::jsonb; v_inv jsonb; v_plan jsonb; s public.cash_settings;
begin
  perform public.cash_guard(_tenant);
  v_today := public.cash_today(_tenant);
  select * into b from public.cash_balances x where x.tenant_id = _tenant order by x.recorded_at desc, x.id desc limit 1;
  if found then
    v_open := jsonb_build_object('id', b.id, 'balance_date', b.balance_date, 'amount', b.amount, 'note', b.note, 'recorded_at', b.recorded_at);
    select coalesce(jsonb_agg(jsonb_build_object('day', q.day, 'amount', q.amount) order by q.day), '[]'::jsonb) into v_in from (
      select r.received_on as day, sum(r.amount) as amount from public.invoice_receipts r
      where r.tenant_id = _tenant and r.received_on > b.balance_date and r.received_on <= v_today group by r.received_on) q;
    select coalesce(jsonb_agg(jsonb_build_object('day', q.day, 'amount', q.amount) order by q.day), '[]'::jsonb) into v_out from (
      select o.paid_on as day, sum(o.paid_amount) as amount from public.cash_outflows o
      where o.tenant_id = _tenant and o.status = 'paid' and o.paid_on > b.balance_date and o.paid_on <= v_today group by o.paid_on) q;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'invoice_number', i.invoice_number, 'client_id', i.client_id, 'client_name', i.client_name,
      'issue_date', i.issue_date, 'due_date', i.due_date, 'gross_total', i.gross_total, 'received', i.received, 'outstanding', i.outstanding,
      'expected_date', i.expected_date, 'follow_up_note', i.follow_up_note, 'last_received_on', i.last_received_on, 'version', i.version)
      order by i.due_date, i.invoice_number, i.id), '[]'::jsonb) into v_inv
  from public.issued_invoice_balances i where i.tenant_id = _tenant and i.cancelled_at is null and i.outstanding > 0;
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'planned_date', o.planned_date, 'description', o.description, 'amount', o.amount, 'version', o.version)
      order by o.planned_date, o.id), '[]'::jsonb) into v_plan
  from public.cash_outflows o where o.tenant_id = _tenant and o.status = 'planned';
  select * into s from public.cash_settings x where x.tenant_id = _tenant;
  return jsonb_build_object('today', v_today, 'opening', v_open, 'reserve', s.reserve, 'reserve_version', s.version,
    'actual_in', v_in, 'actual_out', v_out, 'open_invoices', v_inv, 'planned_out', v_plan);
end $$;

revoke execute on function public.record_issued_invoice(uuid, uuid, text, date, date, numeric, uuid, text, uuid) from public, anon;
revoke execute on function public.record_invoice_receipt(uuid, uuid, date, numeric, text, integer, uuid) from public, anon;
revoke execute on function public.reverse_invoice_receipt(uuid, uuid, date, text, integer, uuid) from public, anon;
revoke execute on function public.set_invoice_follow_up(uuid, uuid, date, text, integer) from public, anon;
revoke execute on function public.cancel_issued_invoice(uuid, uuid, text, integer) from public, anon;
revoke execute on function public.set_cash_opening_balance(uuid, date, numeric, text) from public, anon;
revoke execute on function public.set_cash_reserve(uuid, numeric, integer) from public, anon;
revoke execute on function public.save_cash_outflow(uuid, date, text, numeric, uuid, date, uuid, integer) from public, anon;
revoke execute on function public.set_cash_outflow_status(uuid, uuid, text, date, numeric, text, integer) from public, anon;
revoke execute on function public.cash_position(uuid) from public, anon;
grant execute on function public.record_issued_invoice(uuid, uuid, text, date, date, numeric, uuid, text, uuid) to authenticated, service_role;
grant execute on function public.record_invoice_receipt(uuid, uuid, date, numeric, text, integer, uuid) to authenticated, service_role;
grant execute on function public.reverse_invoice_receipt(uuid, uuid, date, text, integer, uuid) to authenticated, service_role;
grant execute on function public.set_invoice_follow_up(uuid, uuid, date, text, integer) to authenticated, service_role;
grant execute on function public.cancel_issued_invoice(uuid, uuid, text, integer) to authenticated, service_role;
grant execute on function public.set_cash_opening_balance(uuid, date, numeric, text) to authenticated, service_role;
grant execute on function public.set_cash_reserve(uuid, numeric, integer) to authenticated, service_role;
grant execute on function public.save_cash_outflow(uuid, date, text, numeric, uuid, date, uuid, integer) to authenticated, service_role;
grant execute on function public.set_cash_outflow_status(uuid, uuid, text, date, numeric, text, integer) to authenticated, service_role;
grant execute on function public.cash_position(uuid) to authenticated, service_role;