-- PROPOSED, NOT APPLIED. Leave policy (business default and per-person allowance) and AM/PM half days.
-- Kept outside drizzle/migrations/ on purpose: preview and the published app share one database, so this runs only
-- after Dan approves it. Run it as ONE transaction (the migration tool does). Read docs/leave/half-days-migration.md first.
--
-- Additive: no existing row is rewritten. Every leave request already stored stays a full-day request
-- (first_part = last_part = 'full' by column default); no period, entitlement or balance is touched.

-- 0. Prerequisites: the seven functions replaced below must still be exactly the ones this file was written against.
do $$
declare r record;
begin
  for r in select * from (values
    ('public.open_timesheet(uuid,date,boolean)', '66b704432d72787b63fa775957d7d686'),
    ('public.request_leave(uuid,date,date,text)',          '884759e92521594232a7819db39b8240'),
    ('public.availability_blocks(uuid,date,date)',         '865ff5102a25f4ec75dc67f848d96b36'),
    ('public.employee_absent(uuid,uuid,date)',             '6ec35a5282d04043821cae86e8d909bd'),
    ('public.absence_calendar(uuid,date,date)',            '553a43bee74d9a699d229f4f6e9b5e71'),
    ('public.guard_allocation()',                          '7b9766b486dfa188f03dfa1eb5a8a008'),
    ('public.guard_internal_allocation()',                 '84527bb13919c8920ac858e70387214e'),
    ('public.finance_day_capacity(uuid,date,date)',        'eb8f59834cecd499d847c1eecf36836a')) v(sig, fingerprint)
  loop
    if to_regprocedure(r.sig) is null or md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.fingerprint then
      raise exception 'PREREQUISITE_CHANGED: % is not the definition this change was written against; rebase before applying', r.sig;
    end if;
  end loop;
end $$;

-- 1. Which part of the first and last day a request takes.
alter table public.leave_requests
  add column first_part text not null default 'full' constraint leave_requests_first_part_check check (first_part in ('full', 'am', 'pm')),
  add column last_part  text not null default 'full' constraint leave_requests_last_part_check  check (last_part  in ('full', 'am', 'pm'));
alter table public.leave_requests add constraint leave_requests_parts_check check (
  (starts_on = ends_on and first_part = last_part) or (starts_on < ends_on and first_part in ('full', 'pm') and last_part in ('full', 'am')));

create function public.leave_part_on(_starts date, _ends date, _first text, _last text, _day date) returns text
language sql immutable set search_path = public as $$
  select case when _day < _starts or _day > _ends then null
              when _day = _starts and _first <> 'full' then _first
              when _day = _ends and _last <> 'full' then _last
              else 'full' end
$$;
revoke execute on function public.leave_part_on(date, date, text, text, date) from public, anon, authenticated;

-- 2. The business's leave policy. No row means the standard policy: 25 days, leave year from 1 January, half days allowed.
-- It is only ever used to suggest a NEW leave period; bank holidays stay separate closure days in the working calendar.
create table public.tenant_leave_policies (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  full_time_days numeric(4,1) not null default 25 constraint tenant_leave_policies_days_check check (full_time_days >= 0 and full_time_days <= 60 and full_time_days * 2 = trunc(full_time_days * 2)),
  year_start_month smallint not null default 1 constraint tenant_leave_policies_month_check check (year_start_month between 1 and 12),
  half_days boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1
);
revoke all on public.tenant_leave_policies from public, anon, authenticated;
grant select on public.tenant_leave_policies to authenticated;
grant all on public.tenant_leave_policies to service_role;
alter table public.tenant_leave_policies enable row level security;
create policy "Members read the leave policy" on public.tenant_leave_policies for select to authenticated
  using ((select public.is_active_member(tenant_id)));
create trigger tenant_leave_policies_stamp_insert before insert on public.tenant_leave_policies for each row execute function public.stamp_insert();
create trigger tenant_leave_policies_stamp_update before update on public.tenant_leave_policies for each row execute function public.stamp_update();

-- 3. An explicit allowance for one person, in days for a full leave year. Personal HR data: the person and Owner/Admins only, never logged.
create table public.employee_leave_allowances (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  annual_days numeric(4,1) not null constraint employee_leave_allowances_days_check check (annual_days >= 0 and annual_days <= 60 and annual_days * 2 = trunc(annual_days * 2)),
  note text not null constraint employee_leave_allowances_note_check check (length(btrim(note)) between 1 and 1000),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete restrict
);
revoke all on public.employee_leave_allowances from public, anon, authenticated;
grant select on public.employee_leave_allowances to authenticated;
grant all on public.employee_leave_allowances to service_role;
alter table public.employee_leave_allowances enable row level security;
create policy "Person and Owner/Admin read the leave allowance" on public.employee_leave_allowances for select to authenticated
  using ((select public.hr_can_view(tenant_id, employee_id)));
create trigger employee_leave_allowances_stamp_insert before insert on public.employee_leave_allowances for each row execute function public.stamp_insert();
create trigger employee_leave_allowances_stamp_update before update on public.employee_leave_allowances for each row execute function public.stamp_update();

-- The policy as the app reads it. Also how the app learns that half days and the policy exist in this database.
create function public.leave_policy(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.tenant_leave_policies;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  select * into p from public.tenant_leave_policies where tenant_id = _tenant;
  return jsonb_build_object('full_time_days', coalesce(p.full_time_days, 25), 'year_start_month', coalesce(p.year_start_month, 1),
    'half_days', coalesce(p.half_days, true), 'version', coalesce(p.version, 0), 'saved', p.tenant_id is not null);
end $$;

create function public.set_leave_policy(_tenant uuid, _days numeric, _year_start_month integer, _half_days boolean, _version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare p public.tenant_leave_policies; v_new public.tenant_leave_policies; v_email text;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the leave policy' using errcode = 'P0001';
  end if;
  if _days is null or _days < 0 or _days > 60 or _days * 2 <> trunc(_days * 2) or _year_start_month is null or _year_start_month not between 1 and 12 or _half_days is null then
    raise exception 'LEAVE_POLICY_INVALID: choose 0 to 60 days in whole or half days, and a month the leave year starts' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave-policy:' || _tenant::text, 0));
  select * into p from public.tenant_leave_policies where tenant_id = _tenant for update;
  if coalesce(p.version, 0) <> coalesce(_version, 0) then
    raise exception 'STALE_RECORD: the leave policy has changed' using errcode = 'P0001';
  end if;
  if p.tenant_id is null then
    insert into public.tenant_leave_policies (tenant_id, full_time_days, year_start_month, half_days) values (_tenant, _days, _year_start_month, _half_days) returning * into v_new;
  else
    update public.tenant_leave_policies set full_time_days = _days, year_start_month = _year_start_month, half_days = _half_days where tenant_id = _tenant returning * into v_new;
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
  values (_tenant, 'tenant', case when p.tenant_id is null then 'insert' else 'update' end, 'tenant_leave_policies', _tenant::text, auth.uid(), v_email,
    case when p.tenant_id is null then null else jsonb_build_object('full_time_days', p.full_time_days, 'year_start_month', p.year_start_month, 'half_days', p.half_days) end,
    jsonb_build_object('full_time_days', v_new.full_time_days, 'year_start_month', v_new.year_start_month, 'half_days', v_new.half_days));
  return v_new.version;
end $$;

-- _days null removes the explicit allowance. Never changes a leave period, entitlement or balance.
create function public.set_leave_allowance(_tenant uuid, _employee uuid, _days numeric, _note text, _version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare a public.employee_leave_allowances; v integer;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can set a leave allowance' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'HR_NOT_FOUND: that person is not in this business' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(_employee);
  select * into a from public.employee_leave_allowances where tenant_id = _tenant and employee_id = _employee for update;
  if coalesce(a.version, 0) <> coalesce(_version, 0) then
    raise exception 'STALE_RECORD: this allowance has changed' using errcode = 'P0001';
  end if;
  if _days is null then
    delete from public.employee_leave_allowances where tenant_id = _tenant and employee_id = _employee;
    return 0;
  end if;
  if _days < 0 or _days > 60 or _days * 2 <> trunc(_days * 2) or length(btrim(coalesce(_note, ''))) not between 1 and 1000 then
    raise exception 'LEAVE_ALLOWANCE_INVALID: give 0 to 60 days in whole or half days and say where the figure comes from' using errcode = 'P0001';
  end if;
  if a.tenant_id is null then
    insert into public.employee_leave_allowances (tenant_id, employee_id, annual_days, note) values (_tenant, _employee, _days, btrim(_note)) returning version into v;
  else
    update public.employee_leave_allowances set annual_days = _days, note = btrim(_note) where tenant_id = _tenant and employee_id = _employee returning version into v;
  end if;
  return v;
end $$;

revoke execute on function public.leave_policy(uuid), public.set_leave_policy(uuid, numeric, integer, boolean, integer),
  public.set_leave_allowance(uuid, uuid, numeric, text, integer) from public, anon;
grant execute on function public.leave_policy(uuid), public.set_leave_policy(uuid, numeric, integer, boolean, integer),
  public.set_leave_allowance(uuid, uuid, numeric, text, integer) to authenticated, service_role;

-- 4. Whole-day absence stays a yes/no. A day is wholly taken by sickness, a full day of booked leave, or a booked morning plus a booked afternoon.
create or replace function public.employee_absent(_tenant uuid, _employee uuid, _day date) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    exists (select 1 from public.sickness_absences s where s.tenant_id = _tenant and s.employee_id = _employee
            and s.status = 'recorded' and s.starts_on <= _day and s.ends_on >= _day)
    or exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = _employee
            and r.status = 'approved' and r.starts_on <= _day and r.ends_on >= _day
            and public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, _day) = 'full')
    or (select count(distinct public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, _day)) from public.leave_requests r
        where r.tenant_id = _tenant and r.employee_id = _employee and r.status = 'approved' and r.starts_on <= _day and r.ends_on >= _day) = 2, false)
$$;

-- Hours taken by a booked half day on a day that is not wholly taken; 0 otherwise.
create function public.employee_part_absent_hours(_tenant uuid, _employee uuid, _day date) returns numeric
language sql stable security definer set search_path = public as $$
  select case when public.employee_absent(_tenant, _employee, _day) then 0 else coalesce((
    select sum((x->>'hours')::numeric) from public.leave_requests r cross join lateral jsonb_array_elements(r.day_hours) x
    where r.tenant_id = _tenant and r.employee_id = _employee and r.status = 'approved' and r.starts_on <= _day and r.ends_on >= _day
      and (x->>'date')::date = _day and public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, _day) in ('am', 'pm')), 0) end
$$;
revoke execute on function public.employee_part_absent_hours(uuid, uuid, date) from public, anon, authenticated;

-- 5. Requesting leave. The old four-argument call keeps working: the two parts default to full days.
drop function public.request_leave(uuid, date, date, text);
create function public.request_leave(_tenant uuid, _from date, _to date, _note text default '', _first_part text default 'full', _last_part text default 'full') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid; v_period public.leave_periods; v_hours numeric; v_missing integer; v_days jsonb; v_used numeric; v_id uuid;
  v_first text := coalesce(_first_part, 'full'); v_last text := coalesce(_last_part, 'full'); v_bad integer;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  select e.id into v_emp from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  if v_emp is null then
    raise exception 'HR_NOT_LINKED: your login is not linked to an active person record' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 365 then
    raise exception 'LEAVE_BAD_DATES: choose a first and last day, with the last day on or after the first' using errcode = 'P0001';
  end if;
  if v_first not in ('full', 'am', 'pm') or v_last not in ('full', 'am', 'pm')
     or (_from = _to and v_first <> v_last) or (_from < _to and (v_first = 'am' or v_last = 'pm')) then
    raise exception 'LEAVE_BAD_PART: one day can be a full day, a morning or an afternoon; several days can start with an afternoon and end with a morning' using errcode = 'P0001';
  end if;
  if (v_first <> 'full' or v_last <> 'full') and not coalesce((select p.half_days from public.tenant_leave_policies p where p.tenant_id = _tenant), true) then
    raise exception 'LEAVE_HALF_DAYS_OFF: half days are switched off in this business''s leave policy' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into v_period from public.leave_periods p
  where p.tenant_id = _tenant and p.employee_id = v_emp and p.starts_on <= _from and p.ends_on >= _to;
  if not found then
    raise exception 'LEAVE_OUTSIDE_PERIOD: those dates are not inside one of your leave periods' using errcode = 'P0001';
  end if;
  -- New requests require dated England/Wales coverage. No repeated-year assumptions or unknown bank holiday deductions.
  if not exists(select 1 from public.tenant_calendar_settings c where c.tenant_id=_tenant and c.holiday_region='england-and-wales'
    and c.holidays_from is not null and c.holidays_to is not null
    and _from >= make_date(extract(year from c.holidays_from)::int,1,1)
    and _to <= make_date(extract(year from c.holidays_to)::int,12,31)) then
    raise exception 'LEAVE_HOLIDAY_COVERAGE: import the official England and Wales bank holidays covering these dates before requesting leave';
  end if;
  select coalesce(sum(y.hours), 0), count(*) filter (where not y.has_pattern), count(*) filter (where y.part <> 'full' and y.day_hours <= 0),
         coalesce(jsonb_agg(jsonb_build_object('date', y.day, 'hours', y.hours, 'part', y.part) order by y.day) filter (where y.hours > 0), '[]'::jsonb)
    into v_hours, v_missing, v_bad, v_days
  from (select x.day, x.has_pattern, x.hours as day_hours, public.leave_part_on(_from, _to, v_first, v_last, x.day) as part,
               case when public.leave_part_on(_from, _to, v_first, v_last, x.day) = 'full' then x.hours else round(x.hours / 2, 2) end as hours
        from public.leave_day_hours(_tenant, v_emp, _from, _to) x) y;
  if v_missing > 0 then
    raise exception 'LEAVE_NO_PATTERN: working hours are not set for some of those dates' using errcode = 'P0001';
  end if;
  if v_bad > 0 then
    raise exception 'LEAVE_PART_NOT_WORKING: a half day has to fall on a working day that is not a closure day' using errcode = 'P0001';
  end if;
  if v_hours <= 0 then
    raise exception 'LEAVE_NO_WORKING_HOURS: you have no working hours on those dates' using errcode = 'P0001';
  end if;
  -- Two requests may share a date only as that morning against that afternoon.
  if exists (
    select 1 from public.leave_requests r
    cross join lateral generate_series(greatest(r.starts_on, _from)::timestamp, least(r.ends_on, _to)::timestamp, interval '1 day') d
    where r.tenant_id = _tenant and r.employee_id = v_emp and r.status in ('pending', 'approved') and r.starts_on <= _to and r.ends_on >= _from
      and (public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) = 'full'
           or public.leave_part_on(_from, _to, v_first, v_last, d::date) = 'full'
           or public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) = public.leave_part_on(_from, _to, v_first, v_last, d::date))) then
    raise exception 'LEAVE_OVERLAP: you already have leave requested or booked on some of those dates' using errcode = 'P0001';
  end if;
  select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = v_period.id and r.status in ('pending', 'approved');
  if v_used + v_hours > v_period.entitlement_hours then
    raise exception 'LEAVE_OVERBOOKED: that needs % hours but only % remain', v_hours, v_period.entitlement_hours - v_used using errcode = 'P0001';
  end if;
  insert into public.leave_requests (tenant_id, employee_id, period_id, starts_on, ends_on, hours, day_hours, note, requested_by, first_part, last_part)
  values (_tenant, v_emp, v_period.id, _from, _to, v_hours, v_days, left(coalesce(_note, ''), 1000), auth.uid(), v_first, v_last)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.request_leave(uuid, date, date, text, text, text) from public, anon;
grant execute on function public.request_leave(uuid, date, date, text, text, text) to authenticated;

-- 6. Availability. One row per person and day: part is 'full', 'am' or 'pm'; hours is what a half day takes (null for a whole day).
-- An app that reads only (employee_id, day) treats a half day as a whole blocked day, which is the cautious reading.
drop function public.availability_blocks(uuid, date, date);
create function public.availability_blocks(_tenant uuid, _from date, _to date) returns table(employee_id uuid, day date, part text, hours numeric)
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
    with spans as (
      select r.employee_id as emp, d::date as dy, public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) as pt,
             (select sum((x->>'hours')::numeric) from jsonb_array_elements(r.day_hours) x where (x->>'date')::date = d::date) as hrs
      from public.leave_requests r
      cross join lateral generate_series(greatest(r.starts_on, _from)::timestamp, least(r.ends_on, _to)::timestamp, interval '1 day') d
      where r.tenant_id = _tenant and r.status = 'approved' and r.starts_on <= _to and r.ends_on >= _from
      union all
      select s.employee_id, d::date, 'full', null::numeric
      from public.sickness_absences s
      cross join lateral generate_series(greatest(s.starts_on, _from)::timestamp, least(s.ends_on, _to)::timestamp, interval '1 day') d
      where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
    ), merged as (
      select sp.emp, sp.dy, (bool_or(sp.pt = 'full') or (bool_or(sp.pt = 'am') and bool_or(sp.pt = 'pm'))) as whole, min(sp.pt) as pt, sum(sp.hrs) as hrs
      from spans sp where v_all or sp.emp = v_me group by sp.emp, sp.dy
    )
    select m.emp, m.dy, case when m.whole then 'full' else m.pt end, case when m.whole then null else m.hrs end
    from merged m where m.whole or coalesce(m.hrs, 0) > 0;
end $$;
revoke execute on function public.availability_blocks(uuid, date, date) from public, anon;
grant execute on function public.availability_blocks(uuid, date, date) to authenticated, service_role;

-- 7. Leave & absence calendar: each day also says which part is taken.
create or replace function public.absence_calendar(_tenant uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid; v_admin boolean; v_people jsonb; v_days jsonb; v_reports integer;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: the leave and absence calendar is not available to you in this business' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 62 then
    raise exception 'BAD_RANGE: choose up to nine weeks' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  v_me := public.flag_me(_tenant);
  with scope as (
    select e.id, e.full_name, (v_admin or e.id = v_me) as private
    from public.employees e
    where e.tenant_id = _tenant and e.active
      and (v_admin or e.id = v_me or (v_me is not null and exists (
        select 1 from public.line_managers lm where lm.tenant_id = _tenant and lm.employee_id = e.id and lm.manager_employee_id = v_me)))
  ), spans as (
    select r.employee_id, r.starts_on, r.ends_on, case r.status when 'approved' then 'leave' else 'pending' end as kind, r.first_part, r.last_part
    from public.leave_requests r where r.tenant_id = _tenant and r.status in ('approved', 'pending') and r.starts_on <= _to and r.ends_on >= _from
    union all
    select s.employee_id, s.starts_on, s.ends_on, 'sickness', 'full', 'full'
    from public.sickness_absences s where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
  ), days as (
    select distinct sc.id as employee_id, d::date as day, case when sc.private then sp.kind else 'unavailable' end as kind,
           public.leave_part_on(sp.starts_on, sp.ends_on, sp.first_part, sp.last_part, d::date) as part
    from scope sc join spans sp on sp.employee_id = sc.id
    cross join lateral generate_series(greatest(sp.starts_on, _from)::timestamp, least(sp.ends_on, _to)::timestamp, interval '1 day') d
    cross join lateral (select x.hours, x.has_pattern from public.leave_day_hours(_tenant, sc.id, d::date, d::date) x) h
    where (sc.private or sp.kind <> 'pending') and (not h.has_pattern or h.hours > 0)
  )
  select coalesce((select jsonb_agg(jsonb_build_object('id', sc.id, 'full_name', sc.full_name) order by lower(sc.full_name), sc.id) from scope sc), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('employee_id', dd.employee_id, 'day', dd.day, 'kind', dd.kind, 'part', dd.part) order by dd.employee_id, dd.day, dd.kind, dd.part) from days dd), '[]'::jsonb),
         (select count(*) from scope sc where sc.id is distinct from v_me)
  into v_people, v_days, v_reports;
  return jsonb_build_object('scope', case when v_admin then 'all' when v_reports > 0 then 'reports' when v_me is not null then 'own' else 'none' end,
    'me', v_me, 'people', v_people, 'days', v_days);
end $$;

-- 8. Bookings on a half day: work already booked stays; new, moved or increased work is refused beyond the hours left.
create function public.guard_part_absence(_tenant uuid, _employee uuid, _day date, _row uuid, _hours numeric) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_part numeric; v_day numeric; v_booked numeric;
begin
  perform public.hr_leave_lock(_employee);
  v_part := public.employee_part_absent_hours(_tenant, _employee, _day);
  if v_part <= 0 then return; end if;
  select coalesce(sum(x.hours), 0) into v_day from public.leave_day_hours(_tenant, _employee, _day, _day) x;
  select coalesce((select sum(a.hours) from public.allocations a where a.tenant_id = _tenant and a.employee_id = _employee and a.allocation_date = _day and a.id <> _row), 0)
       + coalesce((select sum(i.hours) from public.internal_allocations i where i.tenant_id = _tenant and i.employee_id = _employee and i.allocation_date = _day and i.id <> _row), 0)
    into v_booked;
  if v_booked + _hours > v_day - v_part then
    raise exception 'PERSON_PART_UNAVAILABLE: that person is away for part of that date; % h can still be planned', greatest(v_day - v_part - v_booked, 0) using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.guard_part_absence(uuid, uuid, date, uuid, numeric) from public, anon, authenticated;

create or replace function public.guard_allocation() returns trigger
language plpgsql security definer set search_path = public as $$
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
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date
     or new.project_id <> old.project_id or new.hours > old.hours then
    perform public.hr_leave_lock(new.employee_id);
    v_closure := public.calendar_closure_name(new.tenant_id, new.allocation_date);
    if v_closure is not null then
      raise exception 'DATE_CLOSED: the business is closed on that date (%)', v_closure using errcode = 'P0001';
    end if;
    if public.employee_absent(new.tenant_id, new.employee_id, new.allocation_date) then
      raise exception 'PERSON_UNAVAILABLE: that person is not available on that date' using errcode = 'P0001';
    end if;
    perform public.guard_part_absence(new.tenant_id, new.employee_id, new.allocation_date, new.id, new.hours);
  end if;
  return new;
end $$;

create or replace function public.guard_internal_allocation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_active boolean;
  v_closure text;
begin
  select active into v_active from public.employees where tenant_id = new.tenant_id and id = new.employee_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: that person does not belong to this business' using errcode = '23503';
  end if;
  if (tg_op = 'INSERT' or new.employee_id <> old.employee_id) and not coalesce(v_active, false) then
    raise exception 'EMPLOYEE_INACTIVE: inactive people cannot receive new allocations' using errcode = 'P0001';
  end if;
  -- Time already planned stays; only new time, moved time and extra hours are checked.
  if tg_op = 'INSERT' or new.employee_id <> old.employee_id or new.allocation_date <> old.allocation_date or new.hours > old.hours then
    perform public.hr_leave_lock(new.employee_id);
    v_closure := public.calendar_closure_name(new.tenant_id, new.allocation_date);
    if v_closure is not null then
      raise exception 'DATE_CLOSED: the business is closed on that date (%)', v_closure using errcode = 'P0001';
    end if;
    if public.employee_absent(new.tenant_id, new.employee_id, new.allocation_date) then
      raise exception 'PERSON_UNAVAILABLE: that person is not available on that date' using errcode = 'P0001';
    end if;
    perform public.guard_part_absence(new.tenant_id, new.employee_id, new.allocation_date, new.id, new.hours);
  end if;
  return new;
end $$;

-- 9. Finance capacity: a booked half day leaves the other half available.
create or replace function public.finance_day_capacity(_tenant uuid, _from date, _to date)
returns table(employee_id uuid, day date, pattern_hours numeric, closed boolean, on_leave boolean, available numeric)
language sql stable security definer set search_path = public as $$
  select e.id, d::date, w.h, c.closed, l.on_leave,
         case when w.h is null then null when c.closed or l.on_leave then 0
              else greatest(w.h - public.employee_part_absent_hours(_tenant, e.id, d::date), 0) end
  from public.employees e
  cross join generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
  left join lateral (
    select (array[wp.mon_hours, wp.tue_hours, wp.wed_hours, wp.thu_hours, wp.fri_hours, wp.sat_hours, wp.sun_hours])[extract(isodow from d)::int] as h
    from public.working_patterns wp
    where wp.tenant_id = _tenant and wp.employee_id = e.id and wp.effective_from <= d::date
    order by wp.effective_from desc limit 1) w on true
  cross join lateral (select exists (select 1 from public.calendar_closures cc
    where cc.tenant_id = _tenant and cc.starts_on <= d::date and cc.ends_on >= d::date) as closed) c
  cross join lateral (select public.employee_absent(_tenant, e.id, d::date) as on_leave) l
  where e.tenant_id = _tenant
$$;

-- Unchanged on purpose: decide_leave, withdraw_leave, cancel_leave (they act on a whole request, whatever its parts),
-- leave_calendar_conflicts and reconcile_leave_closures (they read day_hours, which now also carries each day's part),
-- guard_leave_sickness (sickness is whole days, so a half day on a sick day is still refused), approval_inbox (it already returns day_hours).

-- 10. Draft timesheets keep every existing line and never silently shrink a booking. If a day's bookings exceed the free
-- half, none of that day's bookings are copied as worked time; the generated event reports skipped_unavailable instead.
create function public.employee_partial_booking_clash(_tenant uuid, _employee uuid, _day date) returns boolean
language sql stable security definer set search_path=public as $$
 select public.employee_part_absent_hours(_tenant,_employee,_day)>0 and
   coalesce((select sum(a.hours) from public.allocations a where a.tenant_id=_tenant and a.employee_id=_employee and a.allocation_date=_day),0)
 + coalesce((select sum(i.hours) from public.internal_allocations i where i.tenant_id=_tenant and i.employee_id=_employee and i.allocation_date=_day),0)
 > greatest(coalesce((select sum(x.hours) from public.leave_day_hours(_tenant,_employee,_day,_day) x),0)-public.employee_part_absent_hours(_tenant,_employee,_day),0)
$$;
revoke execute on function public.employee_partial_booking_clash(uuid,uuid,date) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.open_timesheet(_tenant uuid, _week_start date, _generate boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
             or public.employee_absent(_tenant, v_emp, a.allocation_date) or public.employee_partial_booking_clash(_tenant,v_emp,a.allocation_date));
      insert into public.timesheet_lines (tenant_id, timesheet_id, work_date, kind, project_id, planned_hours, actual_hours, source_allocation_id)
      select a.tenant_id, v_sheet.id, a.allocation_date, 'project_chargeable', a.project_id, a.hours, a.hours, a.id
      from public.allocations a
      where a.tenant_id = _tenant and a.employee_id = v_emp and public.can_view_project(_tenant, a.project_id)
        and a.allocation_date between _week_start and _week_start + 6
        and public.calendar_closure_name(_tenant, a.allocation_date) is null
        and not public.employee_absent(_tenant, v_emp, a.allocation_date)
        and not public.employee_partial_booking_clash(_tenant,v_emp,a.allocation_date)
      order by a.allocation_date, a.created_at, a.id
      on conflict (timesheet_id, source_allocation_id) do nothing;
      get diagnostics v_n = row_count;
    end if;
    update public.timesheets set generated_at = now() where id = v_sheet.id;
    perform public.log_timesheet_event(_tenant, v_sheet.id, 'generated', jsonb_build_object('planned_lines', v_n, 'skipped_unavailable', v_skipped));
  end if;
  return v_sheet.id;
end $function$;
