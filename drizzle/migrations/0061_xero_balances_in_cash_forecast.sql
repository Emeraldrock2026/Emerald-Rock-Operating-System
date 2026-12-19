-- Phase 2 Finance, seventh slice: explicitly chosen Xero balances in the cash forecast. Additive only.
-- A choice follows one Xero invoice by organisation + InvoiceID. Its current figures always come from the latest
-- complete copy; nothing from Xero is ever written into issued_invoices, invoice_receipts or cash_balances.

create table public.xero_cash_selections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null,
  xero_tenant_id text not null,
  xero_invoice_id text not null,
  invoice_number text not null default '',
  contact_name text not null default '',
  due_date date,
  total numeric(14,2) not null,
  amount_due numeric(14,2) not null check (amount_due > 0),
  expected_date date,
  selected_by uuid,
  selected_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid,
  version integer not null default 1,
  constraint xero_cash_selections_request_key unique (tenant_id, request_id, xero_invoice_id)
);
create unique index xero_cash_selections_live on public.xero_cash_selections (tenant_id, xero_tenant_id, xero_invoice_id) where removed_at is null;
revoke all on public.xero_cash_selections from public, anon, authenticated;
grant select on public.xero_cash_selections to authenticated;
grant all on public.xero_cash_selections to service_role;
alter table public.xero_cash_selections enable row level security;
create policy "Owner/Admins with Commercial on read Xero balances chosen for the forecast" on public.xero_cash_selections
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- Every live choice with its current figures and whether it counts. Internal: callers check access first.
create or replace function public.xero_cash_items(_tenant uuid)
returns table (id uuid, xero_invoice_id text, invoice_number text, contact_name text, due_date date, expected_date date,
               total numeric, amount_paid numeric, amount_credited numeric, amount_due numeric, state text, version integer)
language sql stable security definer set search_path = public as $$
  select s.id, s.xero_invoice_id,
    case when i.id is null then s.invoice_number else i.invoice_number end,
    case when i.id is null then s.contact_name else i.contact_name end,
    case when i.id is null then s.due_date else i.due_date end,
    s.expected_date,
    case when i.id is null then s.total else i.total end,
    i.amount_paid, i.amount_credited,
    case when i.id is null then s.amount_due else i.amount_due end,
    case
      when c.tenant_id is null then 'disconnected'
      when c.xero_tenant_id is distinct from s.xero_tenant_id then 'other_organisation'
      when c.current_run_id is null or c.last_success_at is null then 'no_copy'
      when c.last_success_at < now() - interval '7 days' then 'too_old'
      when i.id is null then 'missing'
      when i.status = 'PAID' then 'paid'
      when i.amount_due <= 0 then 'nothing_due'
      when i.invoice_number <> '' and exists (select 1 from public.issued_invoices m where m.tenant_id = s.tenant_id
             and m.cancelled_at is null and lower(m.invoice_number) = lower(i.invoice_number)) then 'recorded_by_hand'
      else 'counted'
    end,
    s.version
  from public.xero_cash_selections s
  left join public.xero_connections c on c.tenant_id = s.tenant_id
  left join public.xero_invoice_snapshots i on i.tenant_id = s.tenant_id and i.run_id = c.current_run_id
       and c.xero_tenant_id = s.xero_tenant_id and i.xero_invoice_id = s.xero_invoice_id
  where s.tenant_id = _tenant and s.removed_at is null
$$;
revoke execute on function public.xero_cash_items(uuid) from public, anon, authenticated;

create or replace function public.select_xero_invoices_for_cash(_tenant uuid, _run uuid, _invoice_ids text[], _request_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare c public.xero_connections; i public.xero_invoice_snapshots; v_id text; n integer := 0;
begin
  perform public.cash_guard(_tenant);
  if _request_id is null then raise exception 'CASH_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  if _invoice_ids is null or coalesce(array_length(_invoice_ids, 1), 0) not between 1 and 200
     or (select count(distinct x) from unnest(_invoice_ids) x) <> array_length(_invoice_ids, 1) then
    raise exception 'XERO_CASH_CHOICE: choose between 1 and 200 different invoices' using errcode = 'P0001';
  end if;
  -- The same lock as recording an invoice by hand, so the two can never pass each other.
  perform pg_advisory_xact_lock(hashtextextended('issued_invoice:' || _tenant::text, 0));
  select count(*) into n from public.xero_cash_selections s where s.tenant_id = _tenant and s.request_id = _request_id;
  if n > 0 then return n; end if;
  select * into c from public.xero_connections x where x.tenant_id = _tenant for share;
  if not found or c.status <> 'connected' or c.current_run_id is null or c.current_run_id is distinct from _run then
    raise exception 'XERO_CASH_COPY_CHANGED: the Xero copy changed or the connection is not live' using errcode = 'P0001';
  end if;
  if c.last_success_at is null or c.last_success_at < now() - interval '24 hours' then
    raise exception 'XERO_CASH_STALE: the Xero copy is older than 24 hours' using errcode = 'P0001';
  end if;
  foreach v_id in array _invoice_ids loop
    select * into i from public.xero_invoice_snapshots s where s.tenant_id = _tenant and s.run_id = _run and s.xero_invoice_id = v_id;
    if not found then raise exception 'XERO_CASH_NOT_FOUND: that invoice is not in the Xero copy' using errcode = 'P0001'; end if;
    if i.status <> 'AUTHORISED' or i.amount_due <= 0 then
      raise exception 'XERO_CASH_NOT_OWED: nothing is outstanding on that invoice in Xero' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.xero_cash_selections s where s.tenant_id = _tenant and s.xero_tenant_id = c.xero_tenant_id
               and s.xero_invoice_id = v_id and s.removed_at is null) then
      raise exception 'XERO_CASH_SELECTED: that invoice is already in the forecast' using errcode = 'P0001';
    end if;
    if i.invoice_number <> '' and exists (select 1 from public.issued_invoices m where m.tenant_id = _tenant and m.cancelled_at is null
               and lower(m.invoice_number) = lower(i.invoice_number)) then
      raise exception 'XERO_CASH_RECORDED_BY_HAND: an invoice with that number is already recorded by hand' using errcode = 'P0001';
    end if;
    insert into public.xero_cash_selections (tenant_id, request_id, xero_tenant_id, xero_invoice_id, invoice_number, contact_name, due_date, total, amount_due, selected_by)
    values (_tenant, _request_id, c.xero_tenant_id, v_id, i.invoice_number, i.contact_name, i.due_date, i.total, i.amount_due, auth.uid());
  end loop;
  return array_length(_invoice_ids, 1);
end $$;

create or replace function public.set_xero_cash_expected_date(_tenant uuid, _selection uuid, _expected_date date, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare s public.xero_cash_selections;
begin
  perform public.cash_guard(_tenant);
  select * into s from public.xero_cash_selections x where x.tenant_id = _tenant and x.id = _selection and x.removed_at is null for update;
  if not found then raise exception 'CASH_NOT_FOUND: that Xero balance is no longer in the forecast' using errcode = 'P0001'; end if;
  if _expected_version is null or s.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if _expected_date is not null and _expected_date is distinct from s.expected_date and _expected_date < public.cash_today(_tenant) then
    raise exception 'CASH_DATE: the expected date cannot be in the past' using errcode = 'P0001';
  end if;
  update public.xero_cash_selections x set expected_date = _expected_date, version = x.version + 1 where x.id = _selection;
  return s.version + 1;
end $$;

create or replace function public.remove_xero_cash_selection(_tenant uuid, _selection uuid, _expected_version integer)
returns void language plpgsql security definer set search_path = public as $$
declare s public.xero_cash_selections;
begin
  perform public.cash_guard(_tenant);
  select * into s from public.xero_cash_selections x where x.tenant_id = _tenant and x.id = _selection and x.removed_at is null for update;
  if not found then raise exception 'CASH_NOT_FOUND: that Xero balance is no longer in the forecast' using errcode = 'P0001'; end if;
  if _expected_version is null or s.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  update public.xero_cash_selections x set removed_at = now(), removed_by = auth.uid(), version = x.version + 1 where x.id = _selection;
end $$;

revoke execute on function public.select_xero_invoices_for_cash(uuid, uuid, text[], uuid) from public, anon;
revoke execute on function public.set_xero_cash_expected_date(uuid, uuid, date, integer) from public, anon;
revoke execute on function public.remove_xero_cash_selection(uuid, uuid, integer) from public, anon;
grant execute on function public.select_xero_invoices_for_cash(uuid, uuid, text[], uuid) to authenticated, service_role;
grant execute on function public.set_xero_cash_expected_date(uuid, uuid, date, integer) to authenticated, service_role;
grant execute on function public.remove_xero_cash_selection(uuid, uuid, integer) to authenticated, service_role;

-- The other direction: an invoice cannot be recorded by hand while a Xero balance with that number is counted.
create or replace function public.guard_issued_vs_xero()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.xero_cash_items(new.tenant_id) x where x.state = 'counted' and x.invoice_number <> ''
             and lower(x.invoice_number) = lower(new.invoice_number)) then
    raise exception 'CASH_NUMBER_IN_XERO: that invoice number is already counted in the forecast from Xero' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.guard_issued_vs_xero() from public, anon, authenticated;
create trigger issued_invoices_vs_xero before insert on public.issued_invoices
  for each row execute function public.guard_issued_vs_xero();

-- cash_position as before, plus the chosen Xero balances. Xero payments are reported, never added to the balance.
create or replace function public.cash_position(_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date; b public.cash_balances; v_open jsonb; v_in jsonb := '[]'::jsonb; v_out jsonb := '[]'::jsonb; v_inv jsonb; v_plan jsonb; s public.cash_settings;
  c public.xero_connections; v_items jsonb; v_paid numeric; v_xero jsonb;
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

  select * into c from public.xero_connections x where x.tenant_id = _tenant;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'xero_invoice_id', x.xero_invoice_id, 'invoice_number', x.invoice_number, 'contact_name', x.contact_name,
      'due_date', x.due_date, 'expected_date', x.expected_date, 'total', x.total, 'amount_paid', x.amount_paid, 'amount_credited', x.amount_credited,
      'amount_due', x.amount_due, 'state', x.state, 'version', x.version) order by x.due_date nulls last, x.invoice_number, x.id), '[]'::jsonb) into v_items
  from public.xero_cash_items(_tenant) x;
  if b.id is not null and c.current_run_id is not null then
    select sum(p.amount) into v_paid from public.xero_payment_snapshots p
    join public.xero_cash_selections sel on sel.tenant_id = p.tenant_id and sel.xero_invoice_id = p.xero_invoice_id and sel.removed_at is null and sel.xero_tenant_id = c.xero_tenant_id
    where p.tenant_id = _tenant and p.run_id = c.current_run_id and p.payment_date > b.balance_date and p.payment_date <= v_today;
  end if;
  v_xero := jsonb_build_object('status', c.status, 'organisation', c.xero_tenant_name, 'last_success_at', c.last_success_at, 'last_error', c.last_error,
    'paid_after_balance', v_paid, 'items', v_items);

  return jsonb_build_object('today', v_today, 'opening', v_open, 'reserve', s.reserve, 'reserve_version', s.version,
    'actual_in', v_in, 'actual_out', v_out, 'open_invoices', v_inv, 'planned_out', v_plan, 'xero', v_xero);
end $$;