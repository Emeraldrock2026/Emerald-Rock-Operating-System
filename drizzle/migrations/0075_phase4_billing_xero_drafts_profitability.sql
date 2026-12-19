create function pg_temp.patch_fn(_fn regprocedure, _from text, _to text) returns void language plpgsql as $$
declare d text;
begin
  d := pg_get_functiondef(_fn);
  if position(_from in d) = 0 then raise exception 'patch target not found in %: %', _fn, _from; end if;
  execute replace(d, _from, _to);
end $$;

alter table public.invoice_drafts
  add column expense_total numeric(12,2) not null default 0 check (expense_total >= 0),
  add column vat_rate numeric(5,2) check (vat_rate is null or vat_rate between 0 and 100),
  add column batch_id uuid;

create table public.invoice_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null, draft_count integer not null default 0, created_by uuid, created_at timestamptz not null default now(),
  unique (tenant_id, request_id));
grant select on public.invoice_batches to authenticated;
grant all on public.invoice_batches to service_role;
alter table public.invoice_batches enable row level security;
create policy "Owner/Admins with Commercial on read invoice batches" on public.invoice_batches for select to authenticated using (public.finance_admin(tenant_id));

create table public.invoice_draft_expenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, draft_id uuid not null,
  expense_id uuid not null references public.expenses(id),
  expense_date date not null, category text not null, details text not null, person text not null,
  amount numeric(12,2) not null check (amount >= 0), receipt_path text,
  active boolean not null default true, created_at timestamptz not null default now(),
  foreign key (tenant_id, draft_id) references public.invoice_drafts(tenant_id, id));
create unique index invoice_draft_expenses_one_live on public.invoice_draft_expenses (tenant_id, expense_id) where active;
create index invoice_draft_expenses_draft_idx on public.invoice_draft_expenses (tenant_id, draft_id, expense_date);
create index invoice_draft_expenses_source_idx on public.invoice_draft_expenses (expense_id);
grant select on public.invoice_draft_expenses to authenticated;
grant all on public.invoice_draft_expenses to service_role;
alter table public.invoice_draft_expenses enable row level security;
create policy "Owner/Admins with Commercial on read draft expenses" on public.invoice_draft_expenses for select to authenticated using (public.finance_admin(tenant_id));
create trigger invoice_draft_expenses_locked before update or delete on public.invoice_draft_expenses for each row execute function public.guard_invoice_draft_line();

-- Xero draft invoices: opt-in, mapping and the record of each push
alter table public.xero_connections add column write_opt_in_at timestamptz, add column write_opt_in_by uuid;
alter table public.xero_oauth_states add column mode text not null default 'read' check (mode in ('read', 'write'));

create table public.xero_write_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  time_account_code text not null, expense_account_code text not null, tax_type text not null, tracking_category text not null default '',
  updated_at timestamptz not null default now(), updated_by uuid, version integer not null default 1);
create table public.xero_contact_links (
  tenant_id uuid not null references public.tenants(id) on delete cascade, client_id uuid not null,
  xero_contact_id text not null check (xero_contact_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  xero_contact_name text not null check (char_length(xero_contact_name) between 1 and 255),
  updated_at timestamptz not null default now(), updated_by uuid,
  primary key (tenant_id, client_id),
  foreign key (tenant_id, client_id) references public.clients(tenant_id, id) on delete cascade);
create table public.xero_invoice_pushes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, draft_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'unknown', 'created', 'failed', 'released')),
  payload_hash text not null, total numeric(12,2) not null,
  xero_invoice_id text, xero_invoice_number text, attempts integer not null default 1, last_error text,
  confirmed_by uuid, release_reason text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (tenant_id, draft_id) references public.invoice_drafts(tenant_id, id));
create unique index xero_invoice_pushes_one_live on public.xero_invoice_pushes (tenant_id, draft_id) where status in ('pending', 'unknown', 'created');
create index xero_invoice_pushes_draft_idx on public.xero_invoice_pushes (tenant_id, draft_id, created_at);
grant select on public.xero_write_settings, public.xero_contact_links, public.xero_invoice_pushes to authenticated;
grant all on public.xero_write_settings, public.xero_contact_links, public.xero_invoice_pushes to service_role;
alter table public.xero_write_settings enable row level security;
alter table public.xero_contact_links enable row level security;
alter table public.xero_invoice_pushes enable row level security;
create policy "Owner/Admins with Commercial on read Xero invoice settings" on public.xero_write_settings for select to authenticated using (public.finance_admin(tenant_id));
create policy "Owner/Admins with Commercial on read Xero contacts" on public.xero_contact_links for select to authenticated using (public.finance_admin(tenant_id));
create policy "Owner/Admins with Commercial on read Xero invoice pushes" on public.xero_invoice_pushes for select to authenticated using (public.finance_admin(tenant_id));

create function public.set_xero_write_settings(_tenant uuid, _time_code text, _expense_code text, _tax_type text, _tracking text, _version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v_ver integer; v_t text := btrim(coalesce(_time_code, '')); v_e text := btrim(coalesce(_expense_code, '')); v_x text := btrim(coalesce(_tax_type, '')); v_k text := btrim(coalesce(_tracking, ''));
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: Xero settings need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if v_t !~ '^[A-Za-z0-9.\-]{1,10}$' or v_e !~ '^[A-Za-z0-9.\-]{1,10}$' or v_x !~ '^[A-Za-z0-9]{1,50}$' or char_length(v_k) > 100 then
    raise exception 'XERO_MAPPING: type the account codes and tax type exactly as they appear in Xero' using errcode = 'P0001';
  end if;
  select s.version into v_ver from public.xero_write_settings s where s.tenant_id = _tenant for update;
  if found then
    if _version is distinct from v_ver then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    update public.xero_write_settings set time_account_code = v_t, expense_account_code = v_e, tax_type = v_x, tracking_category = v_k, updated_at = now(), updated_by = auth.uid(), version = version + 1
      where tenant_id = _tenant returning version into v_ver;
  else
    insert into public.xero_write_settings (tenant_id, time_account_code, expense_account_code, tax_type, tracking_category, updated_by) values (_tenant, v_t, v_e, v_x, v_k, auth.uid()) returning version into v_ver;
  end if;
  return v_ver;
end $$;

create function public.set_xero_contact_link(_tenant uuid, _client uuid, _contact_id text, _name text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id text := lower(btrim(coalesce(_contact_id, ''))); v_name text := btrim(coalesce(_name, ''));
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: Xero settings need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.clients c where c.tenant_id = _tenant and c.id = _client) then raise exception 'CROSS_TENANT_REFERENCE: that client is not in this business' using errcode = 'P0001'; end if;
  if v_id = '' then delete from public.xero_contact_links where tenant_id = _tenant and client_id = _client; return; end if;
  if v_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or char_length(v_name) < 1 or char_length(v_name) > 255 then
    raise exception 'XERO_MAPPING: paste the contact''s ID from Xero and type its name exactly' using errcode = 'P0001';
  end if;
  insert into public.xero_contact_links (tenant_id, client_id, xero_contact_id, xero_contact_name, updated_by) values (_tenant, _client, v_id, v_name, auth.uid())
  on conflict (tenant_id, client_id) do update set xero_contact_id = excluded.xero_contact_id, xero_contact_name = excluded.xero_contact_name, updated_at = now(), updated_by = auth.uid();
end $$;

create function public.xero_write_ready(_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select c.status = 'connected' and c.write_opt_in_at is not null and c.scopes ~ '(^| )accounting\.invoices( |$)'
                   from public.xero_connections c where c.tenant_id = _tenant), false)
$$;

create function public.set_xero_write_opt_in(_tenant uuid, _on boolean, _confirmed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: Xero settings need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if coalesce(_on, false) then
    if not coalesce(_confirmed, false) then raise exception 'XERO_WRITE_CONFIRM: confirm that draft invoices may be created in Xero' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.xero_connections c where c.tenant_id = _tenant and c.status = 'connected' and c.scopes ~ '(^| )accounting\.invoices( |$)') then
      raise exception 'XERO_WRITE_SCOPE: Xero has not been authorised to create draft invoices for this business' using errcode = 'P0001';
    end if;
    update public.xero_connections set write_opt_in_at = now(), write_opt_in_by = auth.uid(), updated_at = now() where tenant_id = _tenant;
  else
    update public.xero_connections set write_opt_in_at = null, write_opt_in_by = null, updated_at = now() where tenant_id = _tenant;
  end if;
end $$;

create function public.xero_push_begin(_tenant uuid, _draft uuid, _expected_version integer, _user uuid, _payload_hash text, _total numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d record; p public.xero_invoice_pushes;
begin
  if not public.xero_write_ready(_tenant) then raise exception 'XERO_WRITE_OFF' using errcode = 'P0001'; end if;
  select x.status, x.version into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft for update;
  if not found then raise exception 'XERO_DRAFT_MISSING' using errcode = 'P0001'; end if;
  if d.status <> 'reviewed' then raise exception 'XERO_DRAFT_NOT_REVIEWED' using errcode = 'P0001'; end if;
  if d.version is distinct from _expected_version then raise exception 'XERO_DRAFT_CHANGED' using errcode = 'P0001'; end if;
  select * into p from public.xero_invoice_pushes x where x.tenant_id = _tenant and x.draft_id = _draft and x.status in ('pending', 'unknown', 'created');
  if found then
    if p.status <> 'created' then
      if p.payload_hash <> _payload_hash then raise exception 'XERO_PUSH_CHANGED' using errcode = 'P0001'; end if;
      update public.xero_invoice_pushes set attempts = attempts + 1, updated_at = now() where id = p.id;
    end if;
    return jsonb_build_object('id', p.id, 'status', p.status, 'xero_invoice_id', p.xero_invoice_id, 'xero_invoice_number', p.xero_invoice_number);
  end if;
  insert into public.xero_invoice_pushes (tenant_id, draft_id, payload_hash, total, confirmed_by) values (_tenant, _draft, _payload_hash, _total, _user) returning * into p;
  return jsonb_build_object('id', p.id, 'status', 'pending', 'xero_invoice_id', null, 'xero_invoice_number', null);
end $$;

create function public.xero_push_finish(_push uuid, _status text, _invoice_id text, _number text, _error text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if _status not in ('created', 'unknown', 'failed') then raise exception 'XERO_PUSH_STATUS' using errcode = 'P0001'; end if;
  update public.xero_invoice_pushes set status = _status, xero_invoice_id = coalesce(_invoice_id, xero_invoice_id), xero_invoice_number = coalesce(_number, xero_invoice_number),
    last_error = _error, updated_at = now() where id = _push and status in ('pending', 'unknown');
end $$;

create function public.xero_push_release(_tenant uuid, _push uuid, _reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_reason text := btrim(coalesce(_reason, ''));
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: Xero settings need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then raise exception 'INVOICE_REASON: say why, for example that the draft invoice was deleted in Xero' using errcode = 'P0001'; end if;
  update public.xero_invoice_pushes set status = 'released', release_reason = v_reason, updated_at = now() where tenant_id = _tenant and id = _push and status in ('pending', 'unknown', 'created');
  if not found then raise exception 'XERO_PUSH_STATUS: that record can no longer be released' using errcode = 'P0001'; end if;
end $$;
revoke execute on function public.xero_push_begin(uuid, uuid, integer, uuid, text, numeric) from public, anon, authenticated;
revoke execute on function public.xero_push_finish(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.xero_push_begin(uuid, uuid, integer, uuid, text, numeric) to service_role;
grant execute on function public.xero_push_finish(uuid, text, text, text, text) to service_role;

-- Voiding releases expenses too, and is refused while a draft invoice for it exists in Xero.
select pg_temp.patch_fn('public.set_invoice_draft_status(uuid,uuid,text,text,integer)'::regprocedure,
  'update public.invoice_draft_lines l set active = false where l.tenant_id = _tenant and l.draft_id = _draft and l.active;',
  E'if exists (select 1 from public.xero_invoice_pushes x where x.tenant_id = _tenant and x.draft_id = _draft and x.status in (''pending'', ''unknown'', ''created'')) then\n      raise exception ''INVOICE_IN_XERO: a draft invoice for this was sent to Xero; delete it in Xero and release it here first'' using errcode = ''P0001'';\n    end if;\n    update public.invoice_draft_lines l set active = false where l.tenant_id = _tenant and l.draft_id = _draft and l.active;\n    update public.invoice_draft_expenses x set active = false where x.tenant_id = _tenant and x.draft_id = _draft and x.active;');
select pg_temp.patch_fn('public.set_invoice_draft_status(uuid,uuid,text,text,integer)'::regprocedure,
  'elsif _action = ''unreview'' and v.status = ''reviewed'' then',
  E'elsif _action = ''unreview'' and v.status = ''reviewed'' then\n    if exists (select 1 from public.xero_invoice_pushes x where x.tenant_id = _tenant and x.draft_id = _draft and x.status in (''pending'', ''unknown'', ''created'')) then\n      raise exception ''INVOICE_IN_XERO: a draft invoice for this was sent to Xero; delete it in Xero and release it here first'' using errcode = ''P0001'';\n    end if;');

create function public.billing_candidates(_tenant uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_time boolean;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: billing needs an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'INVOICE_RANGE: choose a period of up to a year' using errcode = 'P0001'; end if;
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  if not v_time then return jsonb_build_object('time_enabled', false, 'projects', '[]'::jsonb); end if;
  with tl as (
    select l.id, l.project_id, t.employee_id, e.full_name, l.work_date, l.actual_hours, r.charge_out_rate, l.client_narrative, l.activity,
           not public.client_cleared(l.tenant_id, l.project_id, 'time', l.id) as held
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
    left join lateral (select er.charge_out_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date order by er.effective_from desc limit 1) r on true
    where l.tenant_id = _tenant and t.status = 'approved' and l.kind = 'project_chargeable' and l.actual_hours > 0 and l.work_date between _from and _to
      and not exists (select 1 from public.invoice_draft_lines d where d.tenant_id = _tenant and d.timesheet_line_id = l.id and d.active)),
  ex as (
    select x.id, x.project_id, e.full_name, x.expense_date, x.category, x.details, x.recharge_amount, x.receipt_path is not null as has_receipt,
           not public.client_cleared(x.tenant_id, x.project_id, 'expense', x.id) as held
    from public.expenses x
    join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
    where x.tenant_id = _tenant and x.status = 'approved' and x.rechargeable and x.project_id is not null and x.expense_date between _from and _to
      and not exists (select 1 from public.invoice_draft_expenses d where d.tenant_id = _tenant and d.expense_id = x.id and d.active))
  select coalesce(jsonb_agg(jsonb_build_object(
      'project_id', p.id, 'reference', p.reference, 'name', p.name, 'client_id', p.client_id, 'client_name', c.name,
      'po_reference', coalesce((select d.po_reference from public.invoice_drafts d where d.tenant_id = _tenant and d.project_id = p.id and d.status <> 'void' and d.po_reference <> ''
                                order by d.created_at desc limit 1), ''),
      'time', coalesce((select jsonb_agg(jsonb_build_object('id', tl.id, 'employee_id', tl.employee_id, 'person', tl.full_name, 'date', tl.work_date, 'hours', tl.actual_hours,
                 'rate', tl.charge_out_rate, 'narrative', tl.client_narrative, 'activity', tl.activity, 'held', tl.held) order by tl.work_date, tl.full_name, tl.id)
               from tl where tl.project_id = p.id), '[]'::jsonb),
      'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', ex.id, 'person', ex.full_name, 'date', ex.expense_date, 'category', ex.category, 'details', ex.details,
                 'amount', ex.recharge_amount, 'has_receipt', ex.has_receipt, 'held', ex.held) order by ex.expense_date, ex.full_name, ex.id)
               from ex where ex.project_id = p.id), '[]'::jsonb))
    order by c.name nulls last, p.reference, p.id), '[]'::jsonb) into v
  from public.projects p
  left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
  where p.tenant_id = _tenant and (exists (select 1 from tl where tl.project_id = p.id) or exists (select 1 from ex where ex.project_id = p.id));
  return jsonb_build_object('time_enabled', true, 'projects', v);
end $$;

create function public.billing_blockers(_tenant uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: billing needs an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'INVOICE_RANGE: choose a period of up to a year' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'submitted_timesheets', (select count(*) from public.timesheets t where t.tenant_id = _tenant and t.status = 'submitted' and t.week_start <= _to and t.week_start + 6 >= _from),
    'returned_timesheets', (select count(*) from public.timesheets t where t.tenant_id = _tenant and t.status = 'returned' and t.week_start <= _to and t.week_start + 6 >= _from),
    'submitted_expenses', (select count(*) from public.expenses x where x.tenant_id = _tenant and x.status = 'submitted' and x.expense_date between _from and _to),
    'unpriced_expenses', (select count(*) from public.expenses x where x.tenant_id = _tenant and x.status = 'approved' and x.rechargeable and x.recharge_amount is null and x.expense_date between _from and _to),
    'open_client_reviews', (select count(*) from public.client_reviews r where r.tenant_id = _tenant and r.status = 'open' and r.expires_at > now()),
    'unreimbursed', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(x.reimburse_amount), 0)) from public.expenses x
                     where x.tenant_id = _tenant and x.status = 'approved' and x.paid_by = 'employee' and x.reimburse_amount > 0 and x.reimbursed_on is null));
end $$;

create function public.create_invoice_batch(_tenant uuid, _request_id uuid, _invoice_date date, _due_date date, _vat_rate numeric, _items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare it record; v_batch uuid; v_ids uuid[] := '{}'; v_id uuid; v_number integer; v_proj record; v_lines uuid[]; v_exps uuid[];
  v_n integer; v_hours numeric; v_value numeric; v_en integer; v_etotal numeric; v_from date; v_to date;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoice drafts need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then raise exception 'INVOICE_TIME_OFF: Timesheets is switched off, so there is nothing approved to draft' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001'; end if;
  if _invoice_date is null or _due_date is null or _due_date < _invoice_date or _due_date - _invoice_date > 366 then
    raise exception 'INVOICE_DATES: the due date must be on or after the invoice date, within a year' using errcode = 'P0001';
  end if;
  if _vat_rate is not null and (_vat_rate < 0 or _vat_rate > 100 or _vat_rate <> round(_vat_rate, 2)) then raise exception 'INVOICE_VAT: enter the VAT rate as a percentage' using errcode = 'P0001'; end if;
  if _items is null or jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) < 1 or jsonb_array_length(_items) > 50 then
    raise exception 'INVOICE_NOTHING: choose what to draft (up to 50 drafts at a time)' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_batch:' || _tenant::text, 0));
  select b.id into v_batch from public.invoice_batches b where b.tenant_id = _tenant and b.request_id = _request_id;
  if found then
    return jsonb_build_object('batch_id', v_batch, 'repeat', true, 'drafts', coalesce((select jsonb_agg(d.id order by d.reference) from public.invoice_drafts d where d.tenant_id = _tenant and d.batch_id = v_batch), '[]'::jsonb));
  end if;
  insert into public.invoice_batches (tenant_id, request_id, created_by) values (_tenant, _request_id, auth.uid()) returning id into v_batch;
  for it in select * from jsonb_to_recordset(_items) as x(project_id uuid, po_reference text, note text, line_ids jsonb, expense_ids jsonb, expected_value numeric) loop
    v_lines := array(select jsonb_array_elements_text(coalesce(it.line_ids, '[]'::jsonb))::uuid);
    v_exps := array(select jsonb_array_elements_text(coalesce(it.expense_ids, '[]'::jsonb))::uuid);
    if cardinality(v_lines) + cardinality(v_exps) = 0 then raise exception 'INVOICE_NOTHING: each draft needs some time or expenses' using errcode = 'P0001'; end if;
    if char_length(coalesce(it.po_reference, '')) > 120 or char_length(coalesce(it.note, '')) > 500 then
      raise exception 'INVOICE_TEXT: keep the reference to 120 characters and the note to 500' using errcode = 'P0001';
    end if;
    select p.id, p.reference, p.name, p.client_id, c.name as client_name into v_proj
    from public.projects p left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id where p.tenant_id = _tenant and p.id = it.project_id;
    if not found then raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001'; end if;
    if v_proj.client_id is null then raise exception 'INVOICE_NO_CLIENT: % has no client to invoice', v_proj.reference using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || it.project_id::text, 0));
    select min(q.d), max(q.d) into v_from, v_to from (
      select l.work_date as d from public.timesheet_lines l where l.tenant_id = _tenant and l.project_id = it.project_id and l.id = any (v_lines)
      union all select x.expense_date from public.expenses x where x.tenant_id = _tenant and x.project_id = it.project_id and x.id = any (v_exps)) q;
    if v_from is null then raise exception 'STALE_PREVIEW: what is available changed since the preview; check it again' using errcode = 'P0001'; end if;
    insert into public.invoice_draft_counters (tenant_id, last_number) values (_tenant, 1)
    on conflict (tenant_id) do update set last_number = public.invoice_draft_counters.last_number + 1 returning last_number into v_number;
    v_id := gen_random_uuid();
    insert into public.invoice_drafts (id, tenant_id, reference, request_id, project_id, client_id, project_reference, project_name, client_name,
      period_from, period_to, invoice_date, due_date, po_reference, note, vat_rate, batch_id, created_by)
    values (v_id, _tenant, 'DRAFT-' || lpad(v_number::text, 4, '0'), gen_random_uuid(), it.project_id, v_proj.client_id, v_proj.reference, v_proj.name, v_proj.client_name,
      v_from, v_to, _invoice_date, _due_date, btrim(coalesce(it.po_reference, '')), btrim(coalesce(it.note, '')), _vat_rate, v_batch, auth.uid());
    begin
      with ins as (
        insert into public.invoice_draft_lines (tenant_id, draft_id, timesheet_line_id, employee_id, employee_name, work_date, hours, standard_rate, rate, rate_overridden, value, narrative)
        select _tenant, v_id, e.line_id, e.employee_id, e.employee_name, e.work_date, e.hours, e.rate, e.rate, false, round(e.hours * e.rate, 2), e.narrative
        from public.invoice_eligible_lines(_tenant, it.project_id, v_from, v_to) e where e.line_id = any (v_lines)
        returning hours, value)
      select count(*), coalesce(sum(hours), 0), coalesce(sum(value), 0) into v_n, v_hours, v_value from ins;
      with ins as (
        insert into public.invoice_draft_expenses (tenant_id, draft_id, expense_id, expense_date, category, details, person, amount, receipt_path)
        select _tenant, v_id, x.id, x.expense_date, x.category, x.details, e.full_name, x.recharge_amount, x.receipt_path
        from public.expenses x join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
        where x.tenant_id = _tenant and x.project_id = it.project_id and x.status = 'approved' and x.rechargeable and x.recharge_amount is not null and x.id = any (v_exps)
          and public.client_cleared(_tenant, x.project_id, 'expense', x.id)
        returning amount)
      select count(*), coalesce(sum(amount), 0) into v_en, v_etotal from ins;
    exception
      when unique_violation then raise exception 'INVOICE_DUPLICATE: some of this time or these expenses are already on another draft' using errcode = 'P0001';
      when not_null_violation then raise exception 'INVOICE_RATE_MISSING: some hours have no charge rate; set the rate first' using errcode = 'P0001';
    end;
    if v_n <> cardinality(v_lines) or v_en <> cardinality(v_exps) or it.expected_value is null or round(it.expected_value, 2) <> v_value + v_etotal then
      raise exception 'STALE_PREVIEW: what is available changed since the preview; check it again' using errcode = 'P0001';
    end if;
    update public.invoice_drafts d set line_count = v_n, total_hours = v_hours, total_value = v_value, expense_total = v_etotal where d.tenant_id = _tenant and d.id = v_id;
    insert into public.invoice_draft_events (tenant_id, draft_id, action, actor_id) values (_tenant, v_id, 'created', auth.uid());
    v_ids := v_ids || v_id;
  end loop;
  update public.invoice_batches set draft_count = cardinality(v_ids) where id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'repeat', false, 'drafts', to_jsonb(v_ids));
end $$;

create function public.project_profitability(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: profitability needs an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
      'expense_count', x.n, 'expense_cost', x.cost, 'expense_vat_unknown', x.vat_unknown, 'expense_recharge', x.recharge, 'expense_unpriced', x.unpriced,
      'drafted_time', d.time_value, 'drafted_expenses', d.exp_value) order by f.project_reference, f.project_id), '[]'::jsonb) into v
  from public.project_fee_performance(_tenant, null) f
  left join lateral (
    select count(*) as n, coalesce(sum(e.cost_amount - coalesce(e.vat_amount, 0)), 0) as cost, count(*) filter (where e.vat_amount is null and e.miles is null) as vat_unknown,
           coalesce(sum(e.recharge_amount) filter (where e.rechargeable), 0) as recharge, count(*) filter (where e.rechargeable and e.recharge_amount is null) as unpriced
    from public.expenses e where e.tenant_id = _tenant and e.project_id = f.project_id and e.status = 'approved') x on true
  left join lateral (
    select coalesce(sum(i.total_value), 0) as time_value, coalesce(sum(i.expense_total), 0) as exp_value
    from public.invoice_drafts i where i.tenant_id = _tenant and i.project_id = f.project_id and i.status <> 'void') d on true;
  return v;
end $$;

do $$
declare f text;
begin
  foreach f in array array['set_xero_write_settings(uuid,text,text,text,text,integer)', 'set_xero_contact_link(uuid,uuid,text,text)', 'xero_write_ready(uuid)',
    'set_xero_write_opt_in(uuid,boolean,boolean)', 'xero_push_release(uuid,uuid,text)', 'billing_candidates(uuid,date,date)', 'billing_blockers(uuid,date,date)',
    'create_invoice_batch(uuid,uuid,date,date,numeric,jsonb)', 'project_profitability(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;