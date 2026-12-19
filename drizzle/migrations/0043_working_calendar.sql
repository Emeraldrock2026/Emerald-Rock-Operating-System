-- Working calendar: bank holidays and company shutdowns per business; approved leave and closure days
-- block availability. Additive: existing bookings, timesheets and leave are left exactly as they are.

-- ============ Settings and closure days ============
create table public.tenant_calendar_settings (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  holiday_region text check (holiday_region in ('england-and-wales', 'scotland', 'northern-ireland')),
  holidays_refreshed_at timestamptz,
  holidays_refreshed_by uuid,
  holidays_from date,
  holidays_to date,
  updated_at timestamptz not null default now()
);
grant select on public.tenant_calendar_settings to authenticated;
grant all on public.tenant_calendar_settings to service_role;
alter table public.tenant_calendar_settings enable row level security;
create policy "Members read the working calendar settings" on public.tenant_calendar_settings for select to authenticated
  using ((select public.is_active_member(tenant_id)));

create table public.calendar_closures (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  kind text not null check (kind in ('bank_holiday', 'shutdown')),
  name text not null check (length(btrim(name)) between 1 and 120),
  starts_on date not null,
  ends_on date not null,
  region text check (region is null or region in ('england-and-wales', 'scotland', 'northern-ireland')),
  created_at timestamptz not null default now(),
  created_by uuid,
  check (ends_on >= starts_on and ends_on - starts_on <= 60),
  check (kind <> 'bank_holiday' or starts_on = ends_on)
);
create unique index calendar_closures_bank_holiday_idx on public.calendar_closures (tenant_id, starts_on) where kind = 'bank_holiday';
create unique index calendar_closures_shutdown_idx on public.calendar_closures (tenant_id, starts_on, ends_on) where kind = 'shutdown';
create index calendar_closures_range_idx on public.calendar_closures (tenant_id, ends_on, starts_on);
grant select on public.calendar_closures to authenticated;
grant all on public.calendar_closures to service_role;
alter table public.calendar_closures enable row level security;
create policy "Members read closure days" on public.calendar_closures for select to authenticated
  using ((select public.is_active_member(tenant_id)));
-- No write policies: closure days change only through the functions below.

create or replace function public.calendar_closure_name(_tenant uuid, _day date) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(distinct c.name, ', ') from public.calendar_closures c
  where c.tenant_id = _tenant and c.starts_on <= _day and c.ends_on >= _day
$$;
revoke execute on function public.calendar_closure_name(uuid, date) from public, anon, authenticated;

create or replace function public.calendar_audit(_tenant uuid, _action text, _id text, _old jsonb, _new jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if auth.uid() is not null then select email into v_email from auth.users where id = auth.uid(); end if;
  insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
  values (_tenant, 'tenant', _action, 'calendar_closures', _id, auth.uid(), v_email, _old, _new);
end $$;
revoke execute on function public.calendar_audit(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;

-- ============ Bank holidays: the validated official list, applied in one step ============
create or replace function public.import_bank_holidays(_tenant uuid, _region text, _events jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_added integer := 0; v_removed integer := 0; v_renamed integer := 0;
  v_min date; v_max date; v_n integer; v_bad integer; v_list jsonb; v_year date := date_trunc('year', current_date)::date;
begin
  if auth.uid() is null or not coalesce(public.is_tenant_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the working calendar' using errcode = 'P0001';
  end if;
  if _region is null or _region not in ('england-and-wales', 'scotland', 'northern-ireland') then
    raise exception 'CALENDAR_BAD_REGION: choose England and Wales, Scotland or Northern Ireland' using errcode = 'P0001';
  end if;
  if _events is null or jsonb_typeof(_events) <> 'array' or jsonb_array_length(_events) not between 1 and 500 then
    raise exception 'CALENDAR_BAD_LIST: the bank holiday list is missing or too long' using errcode = 'P0001';
  end if;
  select count(*) filter (where (e->>'date') is null or (e->>'date') !~ '^\d{4}-\d{2}-\d{2}$'
                             or length(btrim(coalesce(e->>'title', ''))) not between 1 and 120)
    into v_bad from jsonb_array_elements(_events) e;
  if v_bad > 0 then
    raise exception 'CALENDAR_BAD_LIST: the bank holiday list has entries without a valid date and name' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('calendar:' || _tenant::text, 0));
  select jsonb_agg(jsonb_build_object('day', q.day, 'title', q.title)) into v_list from (
    select distinct on ((e->>'date')::date) (e->>'date')::date as day, btrim(e->>'title') as title
    from jsonb_array_elements(_events) e order by (e->>'date')::date) q;
  select min(day), max(day), count(*) into v_min, v_max, v_n from jsonb_to_recordset(v_list) as b(day date, title text);
  if v_max < current_date then
    raise exception 'CALENDAR_STALE_LIST: the bank holiday list has no dates from today onwards' using errcode = 'P0001';
  end if;
  -- Future bank holidays no longer in the official list for this region are removed; past ones are kept as they were.
  delete from public.calendar_closures c
  where c.tenant_id = _tenant and c.kind = 'bank_holiday' and c.starts_on >= current_date
    and not exists (select 1 from jsonb_to_recordset(v_list) as b(day date, title text) where b.day = c.starts_on);
  get diagnostics v_removed = row_count;
  update public.calendar_closures c set name = b.title, region = _region
  from jsonb_to_recordset(v_list) as b(day date, title text) where c.tenant_id = _tenant and c.kind = 'bank_holiday' and c.starts_on = b.day and b.day >= v_year
    and (c.name <> b.title or c.region is distinct from _region);
  get diagnostics v_renamed = row_count;
  insert into public.calendar_closures (tenant_id, kind, name, starts_on, ends_on, region, created_by)
  select _tenant, 'bank_holiday', b.title, b.day, b.day, _region, auth.uid() from jsonb_to_recordset(v_list) as b(day date, title text) where b.day >= v_year
  on conflict (tenant_id, starts_on) where kind = 'bank_holiday' do nothing;
  get diagnostics v_added = row_count;
  insert into public.tenant_calendar_settings (tenant_id, holiday_region, holidays_refreshed_at, holidays_refreshed_by, holidays_from, holidays_to)
  values (_tenant, _region, now(), auth.uid(), greatest(v_min, v_year), v_max)
  on conflict (tenant_id) do update set holiday_region = excluded.holiday_region, holidays_refreshed_at = excluded.holidays_refreshed_at,
    holidays_refreshed_by = excluded.holidays_refreshed_by, holidays_from = excluded.holidays_from, holidays_to = excluded.holidays_to, updated_at = now();
  perform public.calendar_audit(_tenant, 'update', _tenant::text, null,
    jsonb_build_object('bank_holidays', _region, 'added', v_added, 'removed', v_removed, 'renamed', v_renamed, 'covered_to', v_max));
  return jsonb_build_object('added', v_added, 'removed', v_removed, 'renamed', v_renamed, 'covered_from', greatest(v_min, v_year), 'covered_to', v_max);
end $$;

create or replace function public.add_shutdown(_tenant uuid, _name text, _from date, _to date)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null or not coalesce(public.is_tenant_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the working calendar' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(_name, ''))) not between 1 and 120 then
    raise exception 'CALENDAR_NAME: give the shutdown a name of up to 120 characters' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 60 then
    raise exception 'CALENDAR_BAD_DATES: choose a first and last day, up to 61 days' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.calendar_closures where tenant_id = _tenant and kind = 'shutdown' and starts_on = _from and ends_on = _to) then
    raise exception 'CALENDAR_DUPLICATE: there is already a shutdown for exactly those dates' using errcode = 'P0001';
  end if;
  insert into public.calendar_closures (tenant_id, kind, name, starts_on, ends_on, created_by)
  values (_tenant, 'shutdown', btrim(_name), _from, _to, auth.uid()) returning id into v_id;
  perform public.calendar_audit(_tenant, 'insert', v_id::text, null, jsonb_build_object('kind', 'shutdown', 'name', btrim(_name), 'starts_on', _from, 'ends_on', _to));
  return v_id;
end $$;

create or replace function public.remove_shutdown(_tenant uuid, _closure uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.calendar_closures;
begin
  if auth.uid() is null or not coalesce(public.is_tenant_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the working calendar' using errcode = 'P0001';
  end if;
  delete from public.calendar_closures where id = _closure and tenant_id = _tenant and kind = 'shutdown' returning * into c;
  if not found then
    raise exception 'CALENDAR_NOT_FOUND: that shutdown no longer exists' using errcode = 'P0001';
  end if;
  perform public.calendar_audit(_tenant, 'delete', c.id::text, jsonb_build_object('kind', 'shutdown', 'name', c.name, 'starts_on', c.starts_on, 'ends_on', c.ends_on), null);
end $$;

-- ============ Availability: only "who is unavailable on which day", never why ============
create or replace function public.availability_blocks(_tenant uuid, _from date, _to date)
returns table (employee_id uuid, day date)
language plpgsql stable security definer set search_path = public as $$
declare v_all boolean; v_me uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then return; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 100 then
    raise exception 'BAD_RANGE: choose up to 100 days' using errcode = 'P0001';
  end if;
  v_all := coalesce(public.is_tenant_manager(_tenant), false) and coalesce(public.module_enabled(_tenant, 'resource_planning'), false);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid();
  return query
    select distinct r.employee_id, d::date
    from public.leave_requests r
    cross join lateral generate_series(greatest(r.starts_on, _from)::timestamp, least(r.ends_on, _to)::timestamp, interval '1 day') d
    where r.tenant_id = _tenant and r.status = 'approved' and r.starts_on <= _to and r.ends_on >= _from
      and (v_all or r.employee_id = v_me);
end $$;

-- ============ Leave hours leave out closure days from now on ============
create or replace function public.leave_day_hours(_tenant uuid, _employee uuid, _from date, _to date)
returns table (day date, hours numeric, has_pattern boolean)
language sql stable security definer set search_path = public as $$
  select d::date,
         case when exists (select 1 from public.calendar_closures c where c.tenant_id = _tenant and c.starts_on <= d::date and c.ends_on >= d::date)
              then 0 else coalesce(w.h, 0) end,
         w.h is not null
  from generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
  left join lateral (
    select (array[wp.mon_hours, wp.tue_hours, wp.wed_hours, wp.thu_hours, wp.fri_hours, wp.sat_hours, wp.sun_hours])[extract(isodow from d)::int] as h
    from public.working_patterns wp
    where wp.tenant_id = _tenant and wp.employee_id = _employee and wp.effective_from <= d::date
    order by wp.effective_from desc limit 1) w on true
$$;
revoke execute on function public.leave_day_hours(uuid, uuid, date, date) from public, anon, authenticated;

-- Pending or booked leave that still counts hours on a day that has since become a closure day.
create or replace function public.leave_calendar_conflicts(_tenant uuid)
returns table (request_id uuid, employee_id uuid, employee_name text, starts_on date, ends_on date, status text, version integer, day date, hours numeric, closure text)
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean; v_me uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then return; end if;
  v_admin := public.hr_admin(_tenant);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  return query
    select r.id, r.employee_id, e.full_name, r.starts_on, r.ends_on, r.status, r.version, (x->>'date')::date, (x->>'hours')::numeric,
           public.calendar_closure_name(_tenant, (x->>'date')::date)
    from public.leave_requests r
    join public.employees e on e.id = r.employee_id
    cross join lateral jsonb_array_elements(r.day_hours) x
    where r.tenant_id = _tenant and r.status in ('pending', 'approved') and (v_admin or r.employee_id = v_me)
      and (x->>'hours')::numeric > 0
      and exists (select 1 from public.calendar_closures c where c.tenant_id = _tenant and c.starts_on <= (x->>'date')::date and c.ends_on >= (x->>'date')::date)
    order by (x->>'date')::date, e.full_name;
end $$;

-- An Owner/Admin's explicit step: take closure days out of one request. Nothing is repriced without it.
create or replace function public.reconcile_leave_closures(_tenant uuid, _request uuid, _version integer)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_emp uuid; r public.leave_requests; v_days jsonb; v_hours numeric;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can reconcile leave with the working calendar' using errcode = 'P0001';
  end if;
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status not in ('pending', 'approved') then raise exception 'LEAVE_NOT_OPEN: only pending or booked leave can be reconciled' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(x order by x->>'date'), '[]'::jsonb), coalesce(sum((x->>'hours')::numeric), 0) into v_days, v_hours
  from jsonb_array_elements(r.day_hours) x
  where not exists (select 1 from public.calendar_closures c where c.tenant_id = _tenant and c.starts_on <= (x->>'date')::date and c.ends_on >= (x->>'date')::date);
  if v_hours = r.hours then raise exception 'LEAVE_NOTHING_TO_RECONCILE: this request has no hours on a closure day' using errcode = 'P0001'; end if;
  if v_hours <= 0 then
    raise exception 'LEAVE_ALL_CLOSED: every day of this request is now a closure day; cancel or withdraw it instead' using errcode = 'P0001';
  end if;
  update public.leave_requests set hours = v_hours, day_hours = v_days where id = _request;
  return v_hours;
end $$;

-- Bookings from today onwards that sit on a closure day (kept, never moved).
create or replace function public.calendar_booking_clashes(_tenant uuid)
returns table (day date, closure text, bookings bigint, hours numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_tenant_admin(_tenant), false)
     or not coalesce(public.module_enabled(_tenant, 'resource_planning'), false) then return; end if;
  return query
    select a.allocation_date, public.calendar_closure_name(_tenant, a.allocation_date), count(*), sum(a.hours)
    from public.allocations a
    where a.tenant_id = _tenant and a.allocation_date >= current_date
      and exists (select 1 from public.calendar_closures c where c.tenant_id = _tenant and c.starts_on <= a.allocation_date and c.ends_on >= a.allocation_date)
    group by a.allocation_date order by a.allocation_date;
end $$;

revoke execute on function public.import_bank_holidays(uuid, text, jsonb), public.add_shutdown(uuid, text, date, date), public.remove_shutdown(uuid, uuid),
  public.availability_blocks(uuid, date, date), public.leave_calendar_conflicts(uuid), public.reconcile_leave_closures(uuid, uuid, integer),
  public.calendar_booking_clashes(uuid) from public, anon;
grant execute on function public.import_bank_holidays(uuid, text, jsonb), public.add_shutdown(uuid, text, date, date), public.remove_shutdown(uuid, uuid),
  public.availability_blocks(uuid, date, date), public.leave_calendar_conflicts(uuid), public.reconcile_leave_closures(uuid, uuid, integer),
  public.calendar_booking_clashes(uuid) to authenticated, service_role;

-- ============ New bookings are refused on closure days and booked leave (every path, bulk included) ============
create or replace function public.guard_allocation()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_status public.project_status;
  v_active boolean;
  v_closure text;
begin
  select active into v_active from public.employees where tenant_id = new.tenant_id and id = new.employee_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that person does not belong to this business' using errcode = '23503';
  end if;
  select status into v_status from public.projects where tenant_id = new.tenant_id and id = new.project_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that project does not belong to this business' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.employee_id <> old.employee_id) and not v_active then
    raise exception 'EMPLOYEE_INACTIVE: inactive people cannot receive new allocations' using errcode = 'P0001';
  end if;
  if (tg_op = 'INSERT' or new.project_id <> old.project_id or new.allocation_date <> old.allocation_date)
     and v_status in ('draft', 'completed', 'archived') then
    raise exception 'PROJECT_NOT_ALLOCATABLE: % projects cannot receive allocations', v_status using errcode = 'P0001';
  end if;
  -- Work already booked stays; only new work, moved work and extra hours are checked.
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date or new.hours > old.hours then
    v_closure := public.calendar_closure_name(new.tenant_id, new.allocation_date);
    if v_closure is not null then
      raise exception 'DATE_CLOSED: the business is closed on that date (%)', v_closure using errcode = 'P0001';
    end if;
    if exists (select 1 from public.leave_requests r where r.tenant_id = new.tenant_id and r.employee_id = new.employee_id
               and r.status = 'approved' and r.starts_on <= new.allocation_date and r.ends_on >= new.allocation_date) then
      raise exception 'PERSON_UNAVAILABLE: that person is not available on that date' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- ============ Draft timesheet from planned work: skip days the person is not available ============
create or replace function public.open_timesheet(_tenant uuid, _week_start date, _generate boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid;
  v_new uuid;
  v_sheet public.timesheets;
  v_n integer := 0;
  v_skipped integer := 0;
begin
  v_emp := public.my_timesheet_employee(_tenant);
  if _week_start is null or extract(isodow from _week_start) <> 1 then
    raise exception 'BAD_WEEK: a timesheet week starts on a Monday' using errcode = 'P0001';
  end if;
  insert into public.timesheets (tenant_id, employee_id, week_start)
  values (_tenant, v_emp, _week_start)
  on conflict (tenant_id, employee_id, week_start) do nothing
  returning id into v_new;
  if v_new is not null then
    perform public.log_timesheet_event(_tenant, v_new, 'created', '{}'::jsonb);
  end if;
  select * into v_sheet from public.timesheets
  where tenant_id = _tenant and employee_id = v_emp and week_start = _week_start for update;
  if coalesce(_generate, false) and v_sheet.generated_at is null then
    if v_sheet.status not in ('draft', 'returned') then
      raise exception 'TIMESHEET_LOCKED: this timesheet has been submitted or approved' using errcode = 'P0001';
    end if;
    if coalesce(public.module_enabled(_tenant, 'resource_planning'), false) then
      select count(*) into v_skipped from public.allocations a
      where a.tenant_id = _tenant and a.employee_id = v_emp and a.allocation_date between _week_start and _week_start + 6
        and (public.calendar_closure_name(_tenant, a.allocation_date) is not null
             or exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = v_emp
                        and r.status = 'approved' and r.starts_on <= a.allocation_date and r.ends_on >= a.allocation_date));
      insert into public.timesheet_lines (tenant_id, timesheet_id, work_date, kind, project_id, planned_hours, actual_hours, source_allocation_id)
      select a.tenant_id, v_sheet.id, a.allocation_date, 'project_chargeable', a.project_id, a.hours, a.hours, a.id
      from public.allocations a
      where a.tenant_id = _tenant and a.employee_id = v_emp
        and a.allocation_date between _week_start and _week_start + 6
        and public.calendar_closure_name(_tenant, a.allocation_date) is null
        and not exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = v_emp
                        and r.status = 'approved' and r.starts_on <= a.allocation_date and r.ends_on >= a.allocation_date)
      order by a.allocation_date, a.created_at, a.id
      on conflict (timesheet_id, source_allocation_id) do nothing;
      get diagnostics v_n = row_count;
    end if;
    update public.timesheets set generated_at = now() where id = v_sheet.id;
    perform public.log_timesheet_event(_tenant, v_sheet.id, 'generated', jsonb_build_object('planned_lines', v_n, 'skipped_unavailable', v_skipped));
  end if;
  return v_sheet.id;
end $$;
