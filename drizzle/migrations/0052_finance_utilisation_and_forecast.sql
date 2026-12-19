-- Phase 2 Finance, second slice: utilisation and a six-month forecast. Additive only.
-- Everything is gated by finance_admin() (active Owner/Admin + Commercial). Nothing here writes to audit_log.

-- Internal: one row per person per day with the working pattern in force, closures and approved leave.
-- A closed or leave day has 0 available hours whichever applies, so nothing is deducted twice.
-- Not callable by app users; only the gated functions below use it.
create or replace function public.finance_day_capacity(_tenant uuid, _from date, _to date)
returns table (employee_id uuid, day date, pattern_hours numeric, closed boolean, on_leave boolean, available numeric)
language sql stable security definer set search_path = public as $$
  select e.id, d::date, w.h, c.closed, l.on_leave,
         case when w.h is null then null when c.closed or l.on_leave then 0 else w.h end
  from public.employees e
  cross join generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
  left join lateral (
    select (array[wp.mon_hours, wp.tue_hours, wp.wed_hours, wp.thu_hours, wp.fri_hours, wp.sat_hours, wp.sun_hours])[extract(isodow from d)::int] as h
    from public.working_patterns wp
    where wp.tenant_id = _tenant and wp.employee_id = e.id and wp.effective_from <= d::date
    order by wp.effective_from desc limit 1) w on true
  cross join lateral (select exists (select 1 from public.calendar_closures cc
    where cc.tenant_id = _tenant and cc.starts_on <= d::date and cc.ends_on >= d::date) as closed) c
  cross join lateral (select exists (select 1 from public.leave_requests lr
    where lr.tenant_id = _tenant and lr.employee_id = e.id and lr.status = 'approved'
      and lr.starts_on <= d::date and lr.ends_on >= d::date) as on_leave) l
  where e.tenant_id = _tenant
$$;
revoke execute on function public.finance_day_capacity(uuid, date, date) from public, anon, authenticated;
grant execute on function public.finance_day_capacity(uuid, date, date) to service_role;

-- Monthly business overheads and other expenses, typed by the Owner/Admin. Null means "not entered"; 0 is a real answer.
create table public.finance_month_costs (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  overheads numeric(12,2) check (overheads >= 0),
  other_expenses numeric(12,2) check (other_expenses >= 0),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, month)
);
revoke all on public.finance_month_costs from public, anon, authenticated;
grant select on public.finance_month_costs to authenticated;
grant all on public.finance_month_costs to service_role;
alter table public.finance_month_costs enable row level security;
create policy "Owner/Admins with Commercial on read monthly costs" on public.finance_month_costs
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.finance_month_cost_changes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  month date not null,
  action text not null check (action in ('added', 'changed')),
  old_values jsonb,
  new_values jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index finance_month_cost_changes_month_idx on public.finance_month_cost_changes (tenant_id, month, changed_at desc);
revoke all on public.finance_month_cost_changes from public, anon, authenticated;
grant select on public.finance_month_cost_changes to authenticated;
grant all on public.finance_month_cost_changes to service_role;
alter table public.finance_month_cost_changes enable row level security;
create policy "Owner/Admins with Commercial on read monthly cost history" on public.finance_month_cost_changes
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create or replace function public.guard_finance_month_cost_change()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'COST_HISTORY_LOCKED: monthly cost history cannot be changed or removed' using errcode = 'P0001';
end $$;
create trigger finance_month_cost_changes_locked before update or delete on public.finance_month_cost_changes
  for each row execute function public.guard_finance_month_cost_change();

create or replace function public.record_finance_month_cost_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.finance_month_cost_changes (tenant_id, month, action, old_values, new_values, changed_by)
  values (new.tenant_id, new.month, case tg_op when 'INSERT' then 'added' else 'changed' end,
    case when tg_op = 'UPDATE' then jsonb_build_object('overheads', old.overheads, 'other_expenses', old.other_expenses, 'note', old.note, 'version', old.version) end,
    jsonb_build_object('overheads', new.overheads, 'other_expenses', new.other_expenses, 'note', new.note, 'version', new.version), auth.uid());
  return null;
end $$;
revoke execute on function public.record_finance_month_cost_change() from public, anon, authenticated;
create trigger finance_month_costs_history after insert or update on public.finance_month_costs
  for each row execute function public.record_finance_month_cost_change();

-- Record or change one month's costs. _expected_version is null for a month with nothing recorded yet.
create or replace function public.set_finance_month_costs(
  _tenant uuid, _month date, _overheads numeric, _other_expenses numeric, _note text default '', _expected_version integer default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_month date; v_version integer;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: monthly costs can only be set by an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  if _month is null or _month < date '2000-01-01' or _month > date '2100-12-31' then
    raise exception 'BAD_MONTH: choose a month' using errcode = 'P0001';
  end if;
  if _overheads < 0 or _other_expenses < 0 then
    raise exception 'COST_NEGATIVE: amounts cannot be negative' using errcode = 'P0001';
  end if;
  if _overheads >= 1000000000 or _other_expenses >= 1000000000 then
    raise exception 'COST_TOO_LARGE: that amount is too large' using errcode = 'P0001';
  end if;
  if char_length(coalesce(_note, '')) > 500 then
    raise exception 'COST_NOTE: keep the note to 500 characters' using errcode = 'P0001';
  end if;
  v_month := date_trunc('month', _month)::date;
  select c.version into v_version from public.finance_month_costs c where c.tenant_id = _tenant and c.month = v_month for update;
  if not found then
    if _expected_version is not null then
      raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
    end if;
    begin
      insert into public.finance_month_costs (tenant_id, month, overheads, other_expenses, note, created_by, updated_by)
      values (_tenant, v_month, round(_overheads, 2), round(_other_expenses, 2), coalesce(_note, ''), auth.uid(), auth.uid());
    exception when unique_violation then
      raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
    end;
    return 1;
  end if;
  if _expected_version is null or v_version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  update public.finance_month_costs c set overheads = round(_overheads, 2), other_expenses = round(_other_expenses, 2),
    note = coalesce(_note, ''), updated_at = now(), updated_by = auth.uid(), version = c.version + 1
  where c.tenant_id = _tenant and c.month = v_month;
  return v_version + 1;
end $$;
revoke execute on function public.set_finance_month_costs(uuid, date, numeric, numeric, text, integer) from public, anon;
grant execute on function public.set_finance_month_costs(uuid, date, numeric, numeric, text, integer) to authenticated, service_role;

-- Utilisation for one month, per person. Hours only: no pay or rate figure is returned.
create or replace function public.finance_utilisation(_tenant uuid, _month date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_from date; v_to date; v_today date; v_elapsed date; v_time boolean; v_plan boolean; v_people jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: utilisation needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  if _month is null or _month < date '2000-01-01' or _month > date '2100-12-31' then
    raise exception 'BAD_MONTH: choose a month' using errcode = 'P0001';
  end if;
  v_from := date_trunc('month', _month)::date;
  v_to := (v_from + interval '1 month - 1 day')::date;
  select (now() at time zone coalesce(nullif(t.timezone, ''), 'Europe/London'))::date into v_today from public.tenants t where t.id = _tenant;
  v_elapsed := least(v_to, v_today - 1);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  v_plan := coalesce(public.module_enabled(_tenant, 'resource_planning'), false);

  with cap as materialized (select * from public.finance_day_capacity(_tenant, v_from, v_to)),
  alloc as (
    select a.employee_id, a.allocation_date as day, sum(a.hours) as h
    from public.allocations a
    where v_plan and a.tenant_id = _tenant and a.allocation_date between v_from and v_to
    group by 1, 2),
  days as (
    select c.employee_id,
      count(*) filter (where c.pattern_hours is null) as unknown_days,
      coalesce(sum(c.pattern_hours), 0) as pattern_hours,
      coalesce(sum(c.pattern_hours) filter (where c.closed), 0) as closure_hours,
      coalesce(sum(c.pattern_hours) filter (where c.on_leave and not c.closed), 0) as leave_hours,
      coalesce(sum(c.available), 0) as available,
      coalesce(sum(c.available) filter (where c.day <= v_elapsed), 0) as available_elapsed,
      coalesce(sum(a.h), 0) as planned,
      coalesce(sum(a.h) filter (where c.closed or c.on_leave), 0) as planned_blocked,
      coalesce(sum(greatest(a.h - c.available, 0)) filter (where c.available is not null and not (c.closed or c.on_leave)), 0) as overload,
      coalesce(sum(greatest(c.available - coalesce(a.h, 0), 0)), 0) as free
    from cap c left join alloc a on a.employee_id = c.employee_id and a.day = c.day
    group by 1),
  act as (
    select t.employee_id,
      coalesce(sum(l.actual_hours) filter (where t.status = 'approved' and l.kind = 'project_chargeable'), 0) as chargeable,
      coalesce(sum(l.actual_hours) filter (where t.status = 'approved' and l.kind = 'project_non_chargeable'), 0) as non_chargeable,
      coalesce(sum(l.actual_hours) filter (where t.status = 'approved' and l.kind = 'internal'), 0) as internal,
      coalesce(sum(l.actual_hours) filter (where t.status = 'submitted'), 0) as submitted,
      coalesce(sum(l.actual_hours) filter (where t.status in ('draft', 'returned')), 0) as unsubmitted
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    where v_time and l.tenant_id = _tenant and l.work_date between v_from and v_elapsed
    group by 1),
  wk as (
    select c.employee_id, date_trunc('week', c.day)::date as week_start
    from cap c where c.day <= v_elapsed and c.available > 0 group by 1, 2),
  wks as (
    select w.employee_id, count(*) as weeks_due,
      count(*) filter (where t.status = 'approved') as weeks_approved,
      count(*) filter (where t.status = 'submitted') as weeks_submitted,
      count(*) filter (where t.id is null or t.status in ('draft', 'returned')) as weeks_missing
    from wk w
    left join public.timesheets t on t.tenant_id = _tenant and t.employee_id = w.employee_id and t.week_start = w.week_start
    group by 1)
  select coalesce(jsonb_agg(jsonb_build_object(
      'employee_id', e.id, 'full_name', e.full_name, 'job_title', e.job_title, 'active', e.active,
      'unknown_days', d.unknown_days, 'pattern_hours', d.pattern_hours, 'closure_hours', d.closure_hours, 'leave_hours', d.leave_hours,
      'available', d.available, 'available_elapsed', d.available_elapsed,
      'planned', case when v_plan then d.planned end,
      'planned_blocked', case when v_plan then d.planned_blocked end,
      'overload', case when v_plan then d.overload end,
      'free', case when v_plan then d.free end,
      'chargeable', case when v_time then coalesce(a.chargeable, 0) end,
      'non_chargeable', case when v_time then coalesce(a.non_chargeable, 0) end,
      'internal', case when v_time then coalesce(a.internal, 0) end,
      'submitted', case when v_time then coalesce(a.submitted, 0) end,
      'unsubmitted', case when v_time then coalesce(a.unsubmitted, 0) end,
      'weeks_due', case when v_time then coalesce(w.weeks_due, 0) end,
      'weeks_approved', case when v_time then coalesce(w.weeks_approved, 0) end,
      'weeks_submitted', case when v_time then coalesce(w.weeks_submitted, 0) end,
      'weeks_missing', case when v_time then coalesce(w.weeks_missing, 0) end
    ) order by e.full_name, e.id), '[]'::jsonb) into v_people
  from public.employees e
  join days d on d.employee_id = e.id
  left join act a on a.employee_id = e.id
  left join wks w on w.employee_id = e.id
  where e.tenant_id = _tenant
    and (e.active or d.planned > 0 or coalesce(a.chargeable, 0) + coalesce(a.non_chargeable, 0) + coalesce(a.internal, 0) + coalesce(a.submitted, 0) + coalesce(a.unsubmitted, 0) > 0);

  return jsonb_build_object('month_start', v_from, 'month_end', v_to, 'today', v_today,
    'elapsed_to', case when v_elapsed >= v_from then v_elapsed end,
    'time_enabled', v_time, 'planner_enabled', v_plan, 'people', v_people);
end $$;
revoke execute on function public.finance_utilisation(uuid, date) from public, anon;
grant execute on function public.finance_utilisation(uuid, date) to authenticated, service_role;

-- Forecast by month. Approved chargeable time up to yesterday and planned work from today onwards never overlap.
-- Each hour is valued at the rate in force on its day. Staff cost is each active person's annual cost accrued by calendar day.
create or replace function public.finance_forecast(_tenant uuid, _from date default null, _months integer default 6)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date; v_start date; v_end date; v_time boolean; v_plan boolean; v_months jsonb; v_work jsonb; v_projects jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: the forecast needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  if _months is null or _months < 1 or _months > 12 then
    raise exception 'BAD_RANGE: choose between 1 and 12 months' using errcode = 'P0001';
  end if;
  if _from is not null and (_from < date '2000-01-01' or _from > date '2100-12-31') then
    raise exception 'BAD_MONTH: choose a month' using errcode = 'P0001';
  end if;
  select (now() at time zone coalesce(nullif(t.timezone, ''), 'Europe/London'))::date into v_today from public.tenants t where t.id = _tenant;
  v_start := date_trunc('month', coalesce(_from, v_today))::date;
  v_end := (v_start + make_interval(months => _months) - interval '1 day')::date;
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  v_plan := coalesce(public.module_enabled(_tenant, 'resource_planning'), false);

  with cap as materialized (select * from public.finance_day_capacity(_tenant, v_start, v_end)),
  plan as (
    select date_trunc('month', a.allocation_date)::date as m, a.project_id as pid,
      coalesce(sum(a.hours) filter (where not coalesce(c.closed or c.on_leave, false)), 0) as planned_hours,
      coalesce(sum(a.hours) filter (where coalesce(c.closed or c.on_leave, false)), 0) as conflict_hours,
      coalesce(round(sum(a.hours * r.charge_out_rate) filter (where not coalesce(c.closed or c.on_leave, false)), 2), 0) as planned_value,
      coalesce(sum(a.hours) filter (where not coalesce(c.closed or c.on_leave, false) and r.id is null), 0) as planned_unrated
    from public.allocations a
    left join cap c on c.employee_id = a.employee_id and c.day = a.allocation_date
    left join lateral (
      select er.id, er.charge_out_rate from public.employee_rates er
      where er.tenant_id = a.tenant_id and er.employee_id = a.employee_id and er.effective_from <= a.allocation_date
      order by er.effective_from desc limit 1) r on true
    where v_plan and a.tenant_id = _tenant and a.allocation_date between greatest(v_start, v_today) and v_end
    group by 1, 2),
  act as (
    select date_trunc('month', l.work_date)::date as m, l.project_id as pid,
      coalesce(sum(l.actual_hours) filter (where l.kind = 'project_chargeable'), 0) as ch,
      coalesce(sum(l.actual_hours) filter (where l.kind = 'project_non_chargeable'), 0) as nch,
      coalesce(round(sum(l.actual_hours * r.charge_out_rate) filter (where l.kind = 'project_chargeable'), 2), 0) as val,
      coalesce(sum(l.actual_hours) filter (where l.kind = 'project_chargeable' and r.id is null), 0) as unrated
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    left join lateral (
      select er.id, er.charge_out_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date
      order by er.effective_from desc limit 1) r on true
    where v_time and l.tenant_id = _tenant and t.status = 'approved'
      and l.kind in ('project_chargeable', 'project_non_chargeable')
      and l.work_date between v_start and least(v_end, v_today - 1)
    group by 1, 2)
  select coalesce(jsonb_agg(jsonb_build_object(
      'month', coalesce(p.m, a.m), 'project_id', coalesce(p.pid, a.pid),
      'approved_chargeable_hours', coalesce(a.ch, 0), 'approved_non_chargeable_hours', coalesce(a.nch, 0),
      'approved_value', coalesce(a.val, 0), 'approved_unrated_hours', coalesce(a.unrated, 0),
      'planned_hours', coalesce(p.planned_hours, 0), 'planned_value', coalesce(p.planned_value, 0),
      'planned_unrated_hours', coalesce(p.planned_unrated, 0), 'conflict_hours', coalesce(p.conflict_hours, 0)
    ) order by coalesce(p.m, a.m), coalesce(p.pid, a.pid)), '[]'::jsonb) into v_work
  from plan p full join act a on a.m = p.m and a.pid = p.pid;

  select coalesce(jsonb_agg(jsonb_build_object(
      'project_id', p.id, 'reference', p.reference, 'name', p.name, 'status', p.status::text, 'agreed_fee', pc.agreed_fee,
      'lifetime_value', case when v_time then coalesce(lt.val, 0) end,
      'lifetime_unrated_hours', case when v_time then coalesce(lt.unrated, 0) end
    ) order by p.reference, p.id), '[]'::jsonb) into v_projects
  from public.projects p
  left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id
  left join lateral (
    select round(sum(l.actual_hours * r.charge_out_rate), 2) as val, sum(l.actual_hours) filter (where r.id is null) as unrated
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    left join lateral (
      select er.id, er.charge_out_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date
      order by er.effective_from desc limit 1) r on true
    where v_time and l.tenant_id = _tenant and l.project_id = p.id and t.status = 'approved'
      and l.kind = 'project_chargeable' and l.work_date < v_today) lt on true
  where p.tenant_id = _tenant
    and p.id in (select (x ->> 'project_id')::uuid from jsonb_array_elements(v_work) x);

  select coalesce(jsonb_agg(jsonb_build_object(
      'month', m.m, 'active_people', coalesce(s.people, 0), 'uncosted_people', coalesce(s.uncosted, 0),
      'part_costed_people', coalesce(s.part, 0), 'staff_cost', coalesce(s.staff_cost, 0),
      'overheads', o.overheads, 'other_expenses', o.other_expenses, 'costs_note', coalesce(o.note, ''), 'costs_version', o.version,
      'submitted_hours', case when v_time then coalesce(q.submitted, 0) end,
      'unsubmitted_hours', case when v_time then coalesce(q.unsubmitted, 0) end,
      'unconfirmed_planned_hours', case when v_time and v_plan then coalesce(u.hours, 0) end
    ) order by m.m), '[]'::jsonb) into v_months
  from (select gs::date as m from generate_series(v_start::timestamp, v_end::timestamp, interval '1 month') gs) m
  left join lateral (
    select round(sum(x.cost), 2) as staff_cost, count(*) as people,
           count(*) filter (where x.rated = 0) as uncosted,
           count(*) filter (where x.rated > 0 and x.rated < x.days) as part
    from (
      select e.id, count(*) as days, count(r.id) as rated,
             sum(r.annual_cost / (make_date(extract(year from d)::int + 1, 1, 1) - make_date(extract(year from d)::int, 1, 1))) as cost
      from public.employees e
      cross join generate_series(m.m::timestamp, (m.m + interval '1 month - 1 day')::timestamp, interval '1 day') d
      left join lateral (
        select er.id, er.annual_cost from public.employee_rates er
        where er.tenant_id = _tenant and er.employee_id = e.id and er.effective_from <= d::date
        order by er.effective_from desc limit 1) r on true
      where e.tenant_id = _tenant and e.active
      group by e.id) x) s on true
  left join public.finance_month_costs o on o.tenant_id = _tenant and o.month = m.m
  left join lateral (
    select sum(l.actual_hours) filter (where t.status = 'submitted') as submitted,
           sum(l.actual_hours) filter (where t.status in ('draft', 'returned')) as unsubmitted
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    where v_time and l.tenant_id = _tenant and l.kind in ('project_chargeable', 'project_non_chargeable')
      and l.work_date >= m.m and l.work_date < (m.m + interval '1 month')::date and l.work_date < v_today) q on true
  left join lateral (
    select sum(a.hours) as hours from public.allocations a
    where v_time and v_plan and a.tenant_id = _tenant
      and a.allocation_date >= m.m and a.allocation_date < (m.m + interval '1 month')::date and a.allocation_date < v_today
      and not exists (select 1 from public.timesheets t where t.tenant_id = _tenant and t.employee_id = a.employee_id
        and t.week_start = date_trunc('week', a.allocation_date)::date and t.status = 'approved')) u on true;

  return jsonb_build_object('today', v_today, 'from', v_start, 'to', v_end, 'time_enabled', v_time, 'planner_enabled', v_plan,
    'months', v_months, 'work', v_work, 'projects', v_projects);
end $$;
revoke execute on function public.finance_forecast(uuid, date, integer) from public, anon;
grant execute on function public.finance_forecast(uuid, date, integer) to authenticated, service_role;