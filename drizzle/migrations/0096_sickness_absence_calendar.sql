-- Phase 3: sickness reporting and the leave & absence calendar. Function-only storage; HR data is never audited.
create table public.sickness_absences (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  employee_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  status text not null default 'recorded' check (status in ('recorded', 'cancelled')),
  request_id uuid not null,
  recorded_by uuid,
  recorded_for_self boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  check (ends_on >= starts_on and ends_on - starts_on <= 365),
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create index sickness_absences_owner_idx on public.sickness_absences (tenant_id, employee_id, starts_on);
revoke all on public.sickness_absences from public, anon, authenticated;
grant all on public.sickness_absences to service_role;
alter table public.sickness_absences enable row level security;

create table public.sickness_absence_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  absence_id uuid not null,
  employee_id uuid not null,
  action text not null check (action in ('recorded', 'changed', 'cancelled')),
  starts_on date not null,
  ends_on date not null,
  previous_starts_on date,
  previous_ends_on date,
  actor_name text not null default '',
  by_self boolean not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, absence_id) references public.sickness_absences (tenant_id, id) on delete restrict,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create index sickness_absence_events_absence_idx on public.sickness_absence_events (tenant_id, absence_id, created_at);
create index sickness_absence_events_employee_idx on public.sickness_absence_events (tenant_id, employee_id);
revoke all on public.sickness_absence_events from public, anon, authenticated;
grant all on public.sickness_absence_events to service_role;
alter table public.sickness_absence_events enable row level security;

create or replace function public.guard_sickness_history() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'SICKNESS_HISTORY_FIXED: sickness history cannot be changed or removed' using errcode = 'P0001';
end $$;
create trigger sickness_absence_events_fixed before update or delete on public.sickness_absence_events
  for each row execute function public.guard_sickness_history();
create or replace function public.guard_sickness_row() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SICKNESS_HISTORY_FIXED: sickness records are cancelled, never removed' using errcode = 'P0001';
  end if;
  if new.tenant_id <> old.tenant_id or new.employee_id <> old.employee_id or new.request_id <> old.request_id then
    raise exception 'TENANT_IMMUTABLE: a sickness record cannot be moved to another person or business' using errcode = 'P0001';
  end if;
  if old.status = 'cancelled' then
    raise exception 'SICKNESS_CANCELLED: that sickness record has been cancelled' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger sickness_absences_guard before update or delete on public.sickness_absences
  for each row execute function public.guard_sickness_row();

-- One answer to "is this person off that day?": booked holiday or recorded sickness. Pending holiday never blocks.
create or replace function public.employee_absent(_tenant uuid, _employee uuid, _day date) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = _employee
            and r.status = 'approved' and r.starts_on <= _day and r.ends_on >= _day)
    or exists (select 1 from public.sickness_absences s where s.tenant_id = _tenant and s.employee_id = _employee
            and s.status = 'recorded' and s.starts_on <= _day and s.ends_on >= _day), false)
$$;
revoke execute on function public.employee_absent(uuid, uuid, date) from public, anon, authenticated;

create or replace function public.sickness_actor_name(_tenant uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select e.full_name from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() limit 1),
    (select m.email from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = auth.uid() limit 1),
    'Someone')
$$;
revoke execute on function public.sickness_actor_name(uuid) from public, anon, authenticated;

create or replace function public.sickness_check(_tenant uuid, _employee uuid, _from date, _to date, _except uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_today date := public.starter_today(_tenant); v_a date; v_b date;
begin
  if _from is null or _to is null or _to < _from or _to - _from > 365 then
    raise exception 'SICKNESS_BAD_DATES: give the first and last day off sick, with the last day on or after the first' using errcode = 'P0001';
  end if;
  if _from > v_today + 1 then
    raise exception 'SICKNESS_FUTURE: sickness can start tomorrow at the latest' using errcode = 'P0001';
  end if;
  if _to > v_today + 31 then
    raise exception 'SICKNESS_TOO_FAR: the last day can be up to 31 days ahead; extend the record later if needed' using errcode = 'P0001';
  end if;
  if _from < v_today - 366 then
    raise exception 'SICKNESS_TOO_OLD: sickness more than a year ago cannot be recorded here' using errcode = 'P0001';
  end if;
  select s.starts_on, s.ends_on into v_a, v_b from public.sickness_absences s
  where s.tenant_id = _tenant and s.employee_id = _employee and s.status = 'recorded'
    and s.starts_on <= _to and s.ends_on >= _from and (_except is null or s.id <> _except) order by s.starts_on limit 1;
  if found then
    raise exception 'SICKNESS_OVERLAP: sickness is already recorded from % to %; change that record instead',
      to_char(v_a, 'DD/MM/YYYY'), to_char(v_b, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  select r.starts_on, r.ends_on into v_a, v_b from public.leave_requests r
  where r.tenant_id = _tenant and r.employee_id = _employee and r.status = 'approved' and r.starts_on <= _to and r.ends_on >= _from order by r.starts_on limit 1;
  if found then
    raise exception 'SICKNESS_LEAVE_BOOKED: holiday is booked from % to %; an Owner/Admin must cancel it before sickness is recorded on those days',
      to_char(v_a, 'DD/MM/YYYY'), to_char(v_b, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  select r.starts_on, r.ends_on into v_a, v_b from public.leave_requests r
  where r.tenant_id = _tenant and r.employee_id = _employee and r.status = 'pending' and r.starts_on <= _to and r.ends_on >= _from order by r.starts_on limit 1;
  if found then
    raise exception 'SICKNESS_LEAVE_PENDING: a holiday request from % to % is waiting for a decision; withdraw or decline it before sickness is recorded on those days',
      to_char(v_a, 'DD/MM/YYYY'), to_char(v_b, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.sickness_check(uuid, uuid, date, date, uuid) from public, anon, authenticated;

create or replace function public.record_sickness(_tenant uuid, _employee uuid, _from date, _to date, _request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_self boolean; v_active boolean; v_id uuid; v_emp uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: sickness reporting is not available to you in this business' using errcode = 'P0001';
  end if;
  v_self := coalesce(public.hr_self(_tenant, _employee), false);
  if not v_self then
    if not coalesce(public.hr_admin(_tenant), false) then
      raise exception 'NOT_AUTHORISED: sickness can be recorded only by the person themselves or an Owner/Admin' using errcode = 'P0001';
    end if;
    select e.active into v_active from public.employees e where e.tenant_id = _tenant and e.id = _employee;
    if not found then
      raise exception 'NOT_AUTHORISED: that person does not belong to this business' using errcode = 'P0001';
    end if;
    if not coalesce(v_active, false) then
      raise exception 'SICKNESS_INACTIVE: sickness cannot be recorded for an inactive person' using errcode = 'P0001';
    end if;
  end if;
  if _request is null then
    raise exception 'SICKNESS_BAD_REQUEST: the request could not be identified; try again' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(_employee);
  select s.id, s.employee_id into v_id, v_emp from public.sickness_absences s where s.tenant_id = _tenant and s.request_id = _request;
  if found then
    if v_emp = _employee then return v_id; end if;
    raise exception 'SICKNESS_BAD_REQUEST: that request was already used for someone else' using errcode = 'P0001';
  end if;
  perform public.sickness_check(_tenant, _employee, _from, _to, null);
  insert into public.sickness_absences (tenant_id, employee_id, starts_on, ends_on, request_id, recorded_by, recorded_for_self)
  values (_tenant, _employee, _from, _to, _request, auth.uid(), v_self) returning id into v_id;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, actor_name, by_self)
  values (_tenant, v_id, _employee, 'recorded', _from, _to, public.sickness_actor_name(_tenant), v_self);
  return v_id;
end $$;

create or replace function public.change_sickness(_tenant uuid, _absence uuid, _from date, _to date, _version integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_self boolean; s public.sickness_absences;
begin
  select a.employee_id into v_emp from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant;
  v_self := v_emp is not null and coalesce(public.hr_self(_tenant, v_emp), false);
  if auth.uid() is null or v_emp is null or not (v_self or coalesce(public.hr_admin(_tenant), false)) then
    raise exception 'NOT_AUTHORISED: sickness can be changed only by the person themselves or an Owner/Admin' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into s from public.sickness_absences where id = _absence for update;
  if s.status = 'cancelled' then raise exception 'SICKNESS_CANCELLED: that sickness record has been cancelled' using errcode = 'P0001'; end if;
  if s.starts_on = _from and s.ends_on = _to then return; end if;
  if s.version <> _version then raise exception 'STALE_RECORD: this sickness record has changed' using errcode = 'P0001'; end if;
  perform public.sickness_check(_tenant, v_emp, _from, _to, _absence);
  update public.sickness_absences set starts_on = _from, ends_on = _to, version = version + 1, updated_at = now() where id = _absence;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, previous_starts_on, previous_ends_on, actor_name, by_self)
  values (_tenant, _absence, v_emp, 'changed', _from, _to, s.starts_on, s.ends_on, public.sickness_actor_name(_tenant), v_self);
end $$;

create or replace function public.cancel_sickness(_tenant uuid, _absence uuid, _version integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_self boolean; s public.sickness_absences;
begin
  select a.employee_id into v_emp from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant;
  v_self := v_emp is not null and coalesce(public.hr_self(_tenant, v_emp), false);
  if auth.uid() is null or v_emp is null or not (v_self or coalesce(public.hr_admin(_tenant), false)) then
    raise exception 'NOT_AUTHORISED: sickness can be cancelled only by the person themselves or an Owner/Admin' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into s from public.sickness_absences where id = _absence for update;
  if s.status = 'cancelled' then return; end if;
  if s.version <> _version then raise exception 'STALE_RECORD: this sickness record has changed' using errcode = 'P0001'; end if;
  update public.sickness_absences set status = 'cancelled', version = version + 1, updated_at = now() where id = _absence;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, actor_name, by_self)
  values (_tenant, _absence, v_emp, 'cancelled', s.starts_on, s.ends_on, public.sickness_actor_name(_tenant), v_self);
end $$;

-- The only read of sickness: the person themselves or an Owner/Admin.
create or replace function public.sickness_records(_tenant uuid, _employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.hr_can_view(_tenant, _employee), false) then
    raise exception 'NOT_AUTHORISED: sickness records are private to the person and Owner/Admins' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'records', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'starts_on', s.starts_on, 'ends_on', s.ends_on, 'status', s.status,
        'version', s.version, 'recorded_for_self', s.recorded_for_self, 'created_at', s.created_at) order by s.starts_on desc, s.id)
      from public.sickness_absences s where s.tenant_id = _tenant and s.employee_id = _employee), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'absence_id', v.absence_id, 'action', v.action, 'starts_on', v.starts_on, 'ends_on', v.ends_on,
        'previous_starts_on', v.previous_starts_on, 'previous_ends_on', v.previous_ends_on, 'actor_name', v.actor_name, 'by_self', v.by_self, 'created_at', v.created_at) order by v.created_at desc, v.id)
      from public.sickness_absence_events v where v.tenant_id = _tenant and v.employee_id = _employee), '[]'::jsonb));
end $$;

-- Team calendar: scope decided here. Owner/Admins: every active person. Line managers: themselves and current active direct reports.
-- Everyone else: themselves. The kind of absence (and pending holiday) is returned only for the caller's own days or to Owner/Admins.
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
    select r.employee_id, r.starts_on, r.ends_on, case r.status when 'approved' then 'leave' else 'pending' end as kind
    from public.leave_requests r where r.tenant_id = _tenant and r.status in ('approved', 'pending') and r.starts_on <= _to and r.ends_on >= _from
    union all
    select s.employee_id, s.starts_on, s.ends_on, 'sickness'
    from public.sickness_absences s where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
  ), days as (
    select distinct sc.id as employee_id, d::date as day, case when sc.private then sp.kind else 'unavailable' end as kind
    from scope sc join spans sp on sp.employee_id = sc.id
    cross join lateral generate_series(greatest(sp.starts_on, _from)::timestamp, least(sp.ends_on, _to)::timestamp, interval '1 day') d
    cross join lateral (select x.hours, x.has_pattern from public.leave_day_hours(_tenant, sc.id, d::date, d::date) x) h
    where (sc.private or sp.kind <> 'pending') and (not h.has_pattern or h.hours > 0)
  )
  select coalesce((select jsonb_agg(jsonb_build_object('id', sc.id, 'full_name', sc.full_name) order by lower(sc.full_name), sc.id) from scope sc), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('employee_id', dd.employee_id, 'day', dd.day, 'kind', dd.kind) order by dd.employee_id, dd.day, dd.kind) from days dd), '[]'::jsonb),
         (select count(*) from scope sc where sc.id is distinct from v_me)
  into v_people, v_days, v_reports;
  return jsonb_build_object('scope', case when v_admin then 'all' when v_reports > 0 then 'reports' when v_me is not null then 'own' else 'none' end,
    'me', v_me, 'people', v_people, 'days', v_days);
end $$;

revoke execute on function public.record_sickness(uuid, uuid, date, date, uuid), public.change_sickness(uuid, uuid, date, date, integer),
  public.cancel_sickness(uuid, uuid, integer), public.sickness_records(uuid, uuid), public.absence_calendar(uuid, date, date) from public, anon;
grant execute on function public.record_sickness(uuid, uuid, date, date, uuid), public.change_sickness(uuid, uuid, date, date, integer),
  public.cancel_sickness(uuid, uuid, integer), public.sickness_records(uuid, uuid), public.absence_calendar(uuid, date, date) to authenticated;

-- Holiday can't be asked for, or brought back, over recorded sickness.
create or replace function public.guard_leave_sickness() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_a date; v_b date;
begin
  if new.status in ('pending', 'approved') and (tg_op = 'INSERT' or old.status not in ('pending', 'approved')
       or new.starts_on <> old.starts_on or new.ends_on <> old.ends_on) then
    select s.starts_on, s.ends_on into v_a, v_b from public.sickness_absences s
    where s.tenant_id = new.tenant_id and s.employee_id = new.employee_id and s.status = 'recorded'
      and s.starts_on <= new.ends_on and s.ends_on >= new.starts_on order by s.starts_on limit 1;
    if found then
      raise exception 'LEAVE_SICKNESS_CONFLICT: sickness is recorded from % to %; change or cancel that record before requesting holiday on those days',
        to_char(v_a, 'DD/MM/YYYY'), to_char(v_b, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger leave_requests_sickness before insert or update on public.leave_requests
  for each row execute function public.guard_leave_sickness();

-- Availability: booked holiday or recorded sickness, as (person, day) only. Scope unchanged.
create or replace function public.availability_blocks(_tenant uuid, _from date, _to date)
returns table(employee_id uuid, day date)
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
    select distinct x.employee_id, d::date
    from (
      select r.employee_id, r.starts_on, r.ends_on from public.leave_requests r
      where r.tenant_id = _tenant and r.status = 'approved' and r.starts_on <= _to and r.ends_on >= _from
      union all
      select s.employee_id, s.starts_on, s.ends_on from public.sickness_absences s
      where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
    ) x
    cross join lateral generate_series(greatest(x.starts_on, _from)::timestamp, least(x.ends_on, _to)::timestamp, interval '1 day') d
    where v_all or x.employee_id = v_me;
end $$;

-- Every other rule that treated booked holiday as "off that day" now asks employee_absent(), so sickness counts the same way.
-- Patched from the installed definitions so later changes to these functions are kept.
do $$
declare f record; v_def text; v_new text; v_total integer := 0;
begin
  for f in select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('guard_allocation', 'guard_internal_allocation', 'open_timesheet', 'finance_day_capacity', 'project_financials') loop
    v_def := pg_get_functiondef(f.oid);
    v_new := regexp_replace(v_def,
      'exists \(select 1 from public\.leave_requests (\w+)\s+where \1\.tenant_id = ([\w.]+) and \1\.employee_id = ([\w.]+)\s+and \1\.status = ''approved''\s+and \1\.starts_on <= ([\w.:]+) and \1\.ends_on >= ([\w.:]+)\)',
      'public.employee_absent(\2, \3, \4)', 'g');
    if v_new = v_def or v_new ~ 'leave_requests' then
      raise exception 'PATCH_FAILED: % did not match the expected booked-holiday check', f.proname;
    end if;
    execute v_new;
    v_total := v_total + 1;
  end loop;
  if v_total <> 5 then raise exception 'PATCH_FAILED: expected five functions, found %', v_total; end if;
end $$;