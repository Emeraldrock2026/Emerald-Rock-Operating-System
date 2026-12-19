-- Phase 2 Finance, third slice: internal invoice drafts for hourly billing. Additive only.
-- Gate: finance_admin() (active Owner/Admin + Commercial). Nothing here is sent, posted or marked paid,
-- and nothing reaches audit_log. Private notes, pay and employee cost are never copied.

create table public.invoice_draft_counters (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  last_number integer not null default 0
);
revoke all on public.invoice_draft_counters from public, anon, authenticated;
grant all on public.invoice_draft_counters to service_role;
alter table public.invoice_draft_counters enable row level security;

create table public.invoice_drafts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  reference text not null,
  request_id uuid not null,
  project_id uuid not null,
  client_id uuid not null,
  project_reference text not null,
  project_name text not null,
  client_name text not null,
  period_from date not null,
  period_to date not null,
  invoice_date date not null,
  due_date date not null,
  po_reference text not null default '' check (char_length(po_reference) <= 120),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'draft' check (status in ('draft', 'reviewed', 'void')),
  line_count integer not null default 0,
  total_hours numeric(10,2) not null default 0,
  total_value numeric(14,2) not null default 0,
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  constraint invoice_drafts_tenant_id_id_key unique (tenant_id, id),
  constraint invoice_drafts_reference_key unique (tenant_id, reference),
  constraint invoice_drafts_request_key unique (tenant_id, request_id),
  constraint invoice_drafts_period check (period_to >= period_from),
  constraint invoice_drafts_due check (due_date >= invoice_date),
  constraint invoice_drafts_project_fk foreign key (tenant_id, project_id) references public.projects (tenant_id, id),
  constraint invoice_drafts_client_fk foreign key (tenant_id, client_id) references public.clients (tenant_id, id)
);
create index invoice_drafts_project_idx on public.invoice_drafts (tenant_id, project_id, created_at desc);
create index invoice_drafts_client_idx on public.invoice_drafts (tenant_id, client_id);
revoke all on public.invoice_drafts from public, anon, authenticated;
grant select on public.invoice_drafts to authenticated;
grant all on public.invoice_drafts to service_role;
alter table public.invoice_drafts enable row level security;
create policy "Owner/Admins with Commercial on read invoice drafts" on public.invoice_drafts
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.invoice_draft_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  draft_id uuid not null,
  timesheet_line_id uuid not null,
  employee_id uuid not null,
  employee_name text not null,
  work_date date not null,
  hours numeric(6,2) not null check (hours > 0),
  standard_rate numeric(10,2),
  rate numeric(10,2) not null check (rate >= 0),
  rate_overridden boolean not null default false,
  value numeric(14,2) not null,
  narrative text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint invoice_draft_lines_draft_fk foreign key (tenant_id, draft_id) references public.invoice_drafts (tenant_id, id) on delete cascade
);
-- One time entry on one live draft only: this is the guard against billing the same hours twice.
create unique index invoice_draft_lines_one_live on public.invoice_draft_lines (tenant_id, timesheet_line_id) where active;
create index invoice_draft_lines_draft_idx on public.invoice_draft_lines (tenant_id, draft_id, work_date);
create index invoice_draft_lines_source_idx on public.invoice_draft_lines (timesheet_line_id);
revoke all on public.invoice_draft_lines from public, anon, authenticated;
grant select on public.invoice_draft_lines to authenticated;
grant all on public.invoice_draft_lines to service_role;
alter table public.invoice_draft_lines enable row level security;
create policy "Owner/Admins with Commercial on read invoice draft lines" on public.invoice_draft_lines
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.invoice_draft_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  draft_id uuid not null,
  action text not null check (action in ('created', 'reviewed', 'review_withdrawn', 'voided')),
  reason text not null default '',
  actor_id uuid,
  occurred_at timestamptz not null default now(),
  constraint invoice_draft_events_draft_fk foreign key (tenant_id, draft_id) references public.invoice_drafts (tenant_id, id) on delete cascade
);
create index invoice_draft_events_draft_idx on public.invoice_draft_events (tenant_id, draft_id, occurred_at);
revoke all on public.invoice_draft_events from public, anon, authenticated;
grant select on public.invoice_draft_events to authenticated;
grant all on public.invoice_draft_events to service_role;
alter table public.invoice_draft_events enable row level security;
create policy "Owner/Admins with Commercial on read invoice draft history" on public.invoice_draft_events
  for select to authenticated using ((select public.finance_admin(tenant_id)));

-- The frozen copy never changes: a line can only be released (active true -> false), history can only be added to.
create or replace function public.guard_invoice_draft_line()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.active and not new.active
     and (to_jsonb(new) - 'active') = (to_jsonb(old) - 'active') then
    return new;
  end if;
  raise exception 'INVOICE_LINES_LOCKED: draft lines are a frozen copy and cannot be changed' using errcode = 'P0001';
end $$;
create trigger invoice_draft_lines_locked before update on public.invoice_draft_lines
  for each row execute function public.guard_invoice_draft_line();

create or replace function public.guard_invoice_draft_event()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'INVOICE_HISTORY_LOCKED: draft history cannot be changed' using errcode = 'P0001';
end $$;
create trigger invoice_draft_events_locked before update on public.invoice_draft_events
  for each row execute function public.guard_invoice_draft_event();

-- Internal: approved chargeable time entries not on a live draft, with the charge rate in force on the day worked.
-- Only the client narrative is read; the private note never is.
create or replace function public.invoice_eligible_lines(_tenant uuid, _project uuid, _from date, _to date)
returns table (line_id uuid, project_id uuid, employee_id uuid, employee_name text, work_date date, hours numeric, rate numeric, narrative text)
language sql stable security definer set search_path = public as $$
  select l.id, l.project_id, t.employee_id, e.full_name, l.work_date, l.actual_hours, r.charge_out_rate, coalesce(l.client_narrative, '')
  from public.timesheet_lines l
  join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
  join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
  left join lateral (
    select er.charge_out_rate from public.employee_rates er
    where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date
    order by er.effective_from desc limit 1) r on true
  where l.tenant_id = _tenant and t.status = 'approved' and l.kind = 'project_chargeable' and l.actual_hours > 0
    and l.work_date between _from and _to
    and (_project is null or l.project_id = _project)
    and not exists (select 1 from public.invoice_draft_lines d
      where d.tenant_id = _tenant and d.timesheet_line_id = l.id and d.active)
$$;
revoke execute on function public.invoice_eligible_lines(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.invoice_eligible_lines(uuid, uuid, date, date) to service_role;

create or replace function public.invoice_check_range(_from date, _to date)
returns void language plpgsql immutable set search_path = public as $$
begin
  if _from is null or _to is null or _to < _from or _to - _from > 366 or _from < date '2000-01-01' or _to > date '2100-12-31' then
    raise exception 'BAD_RANGE: choose a start and end date no more than a year apart' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.invoice_check_range(date, date) from public, anon, authenticated;

-- What could be drafted for a date range, by project, with the source time entries.
create or replace function public.invoice_eligible(_tenant uuid, _from date, _to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_time boolean; v_projects jsonb := '[]'::jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: invoice preparation needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  perform public.invoice_check_range(_from, _to);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  if v_time then
    select coalesce(jsonb_agg(jsonb_build_object(
        'project_id', p.id, 'reference', p.reference, 'name', p.name, 'client_id', p.client_id, 'client_name', c.name,
        'agreed_fee', pc.agreed_fee,
        'drafted_value', (select coalesce(sum(d.total_value), 0) from public.invoice_drafts d
                          where d.tenant_id = _tenant and d.project_id = p.id and d.status <> 'void'),
        'lines', x.lines) order by p.reference, p.id), '[]'::jsonb) into v_projects
    from (
      select e.project_id, jsonb_agg(jsonb_build_object(
          'line_id', e.line_id, 'employee_id', e.employee_id, 'employee_name', e.employee_name, 'work_date', e.work_date,
          'hours', e.hours, 'rate', e.rate, 'narrative', e.narrative) order by e.work_date, e.employee_name, e.line_id) as lines
      from public.invoice_eligible_lines(_tenant, null, _from, _to) e
      group by e.project_id) x
    join public.projects p on p.tenant_id = _tenant and p.id = x.project_id
    left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
    left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id;
  end if;
  return jsonb_build_object('from', _from, 'to', _to, 'time_enabled', v_time, 'projects', v_projects);
end $$;
revoke execute on function public.invoice_eligible(uuid, date, date) from public, anon;
grant execute on function public.invoice_eligible(uuid, date, date) to authenticated, service_role;

-- Confirm a draft. _overrides: [{employee_id, standard_rate (null = no rate in force), rate}] for this draft only.
-- _expected_* are what the preview showed; if the eligible hours changed since, the draft is refused.
create or replace function public.create_invoice_draft(
  _tenant uuid, _project uuid, _from date, _to date, _invoice_date date, _due_date date, _po_reference text, _note text,
  _overrides jsonb, _expected_lines integer, _expected_hours numeric, _expected_value numeric, _request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_number integer; v_proj record; v_lines integer; v_hours numeric; v_value numeric; v_missing integer; v_bad integer;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: invoice drafts need an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  if not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'INVOICE_TIME_OFF: Timesheets is switched off, so there is no approved time to draft' using errcode = 'P0001';
  end if;
  if _request_id is null then
    raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001';
  end if;
  select d.id into v_id from public.invoice_drafts d where d.tenant_id = _tenant and d.request_id = _request_id;
  if found then return v_id; end if;
  perform public.invoice_check_range(_from, _to);
  if _invoice_date is null or _due_date is null or _due_date < _invoice_date or _due_date - _invoice_date > 366 then
    raise exception 'INVOICE_DATES: the due date must be on or after the invoice date, within a year' using errcode = 'P0001';
  end if;
  if char_length(coalesce(_po_reference, '')) > 120 or char_length(coalesce(_note, '')) > 500 then
    raise exception 'INVOICE_TEXT: keep the reference to 120 characters and the note to 500' using errcode = 'P0001';
  end if;
  select p.id, p.reference, p.name, p.client_id, c.name as client_name into v_proj
  from public.projects p left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
  where p.tenant_id = _tenant and p.id = _project;
  if not found then
    raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001';
  end if;
  if v_proj.client_id is null then
    raise exception 'INVOICE_NO_CLIENT: this project has no client to invoice' using errcode = 'P0001';
  end if;
  -- One draft at a time per project; a repeated confirm that waited here finds the first one.
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || _project::text, 0));
  select d.id into v_id from public.invoice_drafts d where d.tenant_id = _tenant and d.request_id = _request_id;
  if found then return v_id; end if;

  select count(*) filter (where o.rate is null or o.rate < 0 or o.rate > 99999.99 or o.employee_id is null),
         count(*) - count(distinct (o.employee_id, o.standard_rate))
    into v_bad, v_missing
  from jsonb_to_recordset(coalesce(_overrides, '[]'::jsonb)) as o(employee_id uuid, standard_rate numeric, rate numeric);
  if v_bad > 0 or v_missing > 0 then
    raise exception 'INVOICE_OVERRIDE: each changed rate must be 0 or more and given once' using errcode = 'P0001';
  end if;

  select count(*) filter (where coalesce(o.rate, e.rate) is null) into v_missing
  from public.invoice_eligible_lines(_tenant, _project, _from, _to) e
  left join jsonb_to_recordset(coalesce(_overrides, '[]'::jsonb)) as o(employee_id uuid, standard_rate numeric, rate numeric)
    on o.employee_id = e.employee_id and o.standard_rate is not distinct from e.rate;
  if v_missing > 0 then
    raise exception 'INVOICE_RATE_MISSING: some hours have no charge rate; set the rate or enter one for this draft' using errcode = 'P0001';
  end if;

  insert into public.invoice_draft_counters (tenant_id, last_number) values (_tenant, 1)
  on conflict (tenant_id) do update set last_number = public.invoice_draft_counters.last_number + 1
  returning last_number into v_number;
  v_id := gen_random_uuid();
  insert into public.invoice_drafts (id, tenant_id, reference, request_id, project_id, client_id, project_reference, project_name, client_name,
    period_from, period_to, invoice_date, due_date, po_reference, note, created_by)
  values (v_id, _tenant, 'DRAFT-' || lpad(v_number::text, 4, '0'), _request_id, _project, v_proj.client_id, v_proj.reference, v_proj.name, v_proj.client_name,
    _from, _to, _invoice_date, _due_date, btrim(coalesce(_po_reference, '')), btrim(coalesce(_note, '')), auth.uid());

  begin
    with ins as (
      insert into public.invoice_draft_lines (tenant_id, draft_id, timesheet_line_id, employee_id, employee_name, work_date, hours,
        standard_rate, rate, rate_overridden, value, narrative)
      select _tenant, v_id, e.line_id, e.employee_id, e.employee_name, e.work_date, e.hours, e.rate, coalesce(o.rate, e.rate),
             o.employee_id is not null and o.rate is distinct from e.rate, round(e.hours * coalesce(o.rate, e.rate), 2), e.narrative
      from public.invoice_eligible_lines(_tenant, _project, _from, _to) e
      left join jsonb_to_recordset(coalesce(_overrides, '[]'::jsonb)) as o(employee_id uuid, standard_rate numeric, rate numeric)
        on o.employee_id = e.employee_id and o.standard_rate is not distinct from e.rate
      returning hours, value)
    select count(*), coalesce(sum(hours), 0), coalesce(sum(value), 0) into v_lines, v_hours, v_value from ins;
  exception
    when unique_violation then
      raise exception 'INVOICE_DUPLICATE: some of these hours are already on another draft' using errcode = 'P0001';
    when not_null_violation then
      raise exception 'INVOICE_RATE_MISSING: some hours have no charge rate; set the rate or enter one for this draft' using errcode = 'P0001';
  end;
  if v_lines = 0 then
    raise exception 'INVOICE_NOTHING: there are no approved chargeable hours left to draft for these dates' using errcode = 'P0001';
  end if;
  if _expected_lines is null or _expected_hours is null or _expected_value is null
     or v_lines <> _expected_lines or v_hours <> _expected_hours or v_value <> round(_expected_value, 2) then
    raise exception 'STALE_PREVIEW: the hours or rates changed since the preview; check it again' using errcode = 'P0001';
  end if;
  update public.invoice_drafts d set line_count = v_lines, total_hours = v_hours, total_value = v_value where d.tenant_id = _tenant and d.id = v_id;
  insert into public.invoice_draft_events (tenant_id, draft_id, action, actor_id) values (_tenant, v_id, 'created', auth.uid());
  return v_id;
end $$;
revoke execute on function public.create_invoice_draft(uuid, uuid, date, date, date, date, text, text, jsonb, integer, numeric, numeric, uuid) from public, anon;
grant execute on function public.create_invoice_draft(uuid, uuid, date, date, date, date, text, text, jsonb, integer, numeric, numeric, uuid) to authenticated, service_role;

-- Mark reviewed, withdraw the review, or void (reason required). Voiding releases the hours and cannot be undone.
create or replace function public.set_invoice_draft_status(_tenant uuid, _draft uuid, _action text, _reason text, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare v record; v_reason text := btrim(coalesce(_reason, ''));
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: invoice drafts need an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  select d.status, d.version into v from public.invoice_drafts d where d.tenant_id = _tenant and d.id = _draft for update;
  if not found then
    raise exception 'INVOICE_NOT_FOUND: that draft no longer exists' using errcode = 'P0001';
  end if;
  if _expected_version is null or v.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'INVOICE_TEXT: keep the reason to 500 characters' using errcode = 'P0001';
  end if;
  if _action = 'review' and v.status = 'draft' then
    update public.invoice_drafts d set status = 'reviewed', reviewed_at = now(), reviewed_by = auth.uid(), updated_at = now(), version = d.version + 1
      where d.tenant_id = _tenant and d.id = _draft;
    insert into public.invoice_draft_events (tenant_id, draft_id, action, reason, actor_id) values (_tenant, _draft, 'reviewed', v_reason, auth.uid());
  elsif _action = 'unreview' and v.status = 'reviewed' then
    update public.invoice_drafts d set status = 'draft', reviewed_at = null, reviewed_by = null, updated_at = now(), version = d.version + 1
      where d.tenant_id = _tenant and d.id = _draft;
    insert into public.invoice_draft_events (tenant_id, draft_id, action, reason, actor_id) values (_tenant, _draft, 'review_withdrawn', v_reason, auth.uid());
  elsif _action = 'void' and v.status in ('draft', 'reviewed') then
    if char_length(v_reason) < 3 then
      raise exception 'INVOICE_REASON: say why this draft is being voided' using errcode = 'P0001';
    end if;
    update public.invoice_draft_lines l set active = false where l.tenant_id = _tenant and l.draft_id = _draft and l.active;
    update public.invoice_drafts d set status = 'void', void_reason = v_reason, voided_at = now(), voided_by = auth.uid(), updated_at = now(), version = d.version + 1
      where d.tenant_id = _tenant and d.id = _draft;
    insert into public.invoice_draft_events (tenant_id, draft_id, action, reason, actor_id) values (_tenant, _draft, 'voided', v_reason, auth.uid());
  else
    raise exception 'BAD_TRANSITION: a % draft cannot be changed that way', v.status using errcode = 'P0001';
  end if;
  return v.version + 1;
end $$;
revoke execute on function public.set_invoice_draft_status(uuid, uuid, text, text, integer) from public, anon;
grant execute on function public.set_invoice_draft_status(uuid, uuid, text, text, integer) to authenticated, service_role;