-- P1.04B: employee > allocation > timesheet > commission > profitability. Additive only: one small settings table and three
-- functions. No existing table, function, policy or grant is changed. Everything is refused unless finance_admin() passes
-- (active Owner/Admin with Commercial on), the same gate as employee_rates and project_financials(). No pay figure is
-- returned per person: money is only ever a total per project or per period, and it is null (withheld) where an hour has no rate.

create table public.finance_warning_settings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  watch_percent numeric(5,2) not null default 70,
  warn_percent numeric(5,2) not null default 85,
  limit_percent numeric(5,2) not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint finance_warning_settings_order check (watch_percent > 0 and watch_percent < warn_percent and warn_percent < limit_percent and limit_percent <= 200)
);
grant select on public.finance_warning_settings to authenticated;
grant select on public.finance_warning_settings to service_role;
alter table public.finance_warning_settings enable row level security;
create policy "Finance admins read budget warning levels" on public.finance_warning_settings for select to authenticated
  using ((select public.finance_admin(tenant_id)));
comment on table public.finance_warning_settings is 'Budget warning levels (percent of revised hours used). Written only by set_finance_warning_levels(). No row means the defaults 70/85/100.';

create function public.set_finance_warning_levels(_tenant uuid, _watch numeric, _warn numeric, _limit numeric, _expected_version integer)
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare v_version integer;
begin
  if not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: budget warning levels need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _watch is null or _warn is null or _limit is null or _watch <= 0 or _watch >= _warn or _warn >= _limit or _limit > 200
     or _watch <> round(_watch, 2) or _warn <> round(_warn, 2) or _limit <> round(_limit, 2) then
    raise exception 'WARNING_LEVELS_INVALID: the three levels must rise, be above 0 and be no more than 200' using errcode = 'P0001';
  end if;
  select s.version into v_version from public.finance_warning_settings s where s.tenant_id = _tenant for update;
  if not found then
    if coalesce(_expected_version, 0) <> 0 then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    begin
      insert into public.finance_warning_settings (tenant_id, watch_percent, warn_percent, limit_percent, updated_by) values (_tenant, _watch, _warn, _limit, auth.uid());
    exception when unique_violation then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end;
    return 1;
  end if;
  if _expected_version is null or _expected_version <> v_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  update public.finance_warning_settings s set watch_percent = _watch, warn_percent = _warn, limit_percent = _limit, updated_at = now(), updated_by = auth.uid(), version = s.version + 1 where s.tenant_id = _tenant;
  return v_version + 1;
end $function$;

-- Per project: the labour facts project_financials() does not carry. Approved burn stays in project_financials(); this adds time
-- that is submitted but not approved, hours entered but not submitted, approved non-chargeable project time, the charge value of
-- bookings from today under the agreed-rate rule, who has no rate, and the purchase order state. With a period it also returns
-- approved project time worked in those dates, costed at the rate in force on each day worked.
create function public.project_labour_signals(_tenant uuid, _from date default null, _to date default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_today date; v_time boolean; v_plan boolean; v_levels jsonb; v_projects jsonb; v_period jsonb; v_no_rate integer;
begin
  if not coalesce(public.finance_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: labour figures need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if (_from is null) <> (_to is null) or _from > _to or _to - _from > 366 then raise exception 'SIGNALS_INVALID: give both dates, in order, no more than a year apart' using errcode = 'P0001'; end if;
  v_today := public.cash_today(_tenant);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  v_plan := coalesce(public.module_enabled(_tenant, 'resource_planning'), false);
  select coalesce((select jsonb_build_object('watch', s.watch_percent, 'warn', s.warn_percent, 'limit', s.limit_percent, 'version', s.version) from public.finance_warning_settings s where s.tenant_id = _tenant),
    jsonb_build_object('watch', 70, 'warn', 85, 'limit', 100, 'version', 0)) into v_levels;
  select count(*) into v_no_rate from public.employees e where e.tenant_id = _tenant and e.active
    and not exists (select 1 from public.employee_rates r where r.tenant_id = e.tenant_id and r.employee_id = e.id and r.effective_from <= v_today);

  with tl as (
    select l.project_id as pid, t.status, l.kind, l.actual_hours as h, t.employee_id, r.id as rid, r.loaded_hourly_rate as lr
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    left join lateral (select er.id, er.loaded_hourly_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date order by er.effective_from desc limit 1) r on true
    where v_time and l.tenant_id = _tenant and l.project_id is not null and l.kind in ('project_chargeable', 'project_non_chargeable') and l.actual_hours > 0),
  tm as (
    select pid,
      coalesce(sum(h) filter (where status = 'submitted'), 0) as pend_h, round(sum(h * lr) filter (where status = 'submitted'), 2) as pend_cost,
      coalesce(sum(h) filter (where status = 'submitted' and rid is null), 0) as pend_unrated,
      coalesce(sum(h) filter (where status in ('draft', 'returned')), 0) as draft_h,
      coalesce(sum(h) filter (where status = 'approved' and kind = 'project_non_chargeable'), 0) as nc_h,
      round(sum(h * lr) filter (where status = 'approved' and kind = 'project_non_chargeable'), 2) as nc_cost,
      coalesce(sum(h) filter (where status = 'approved' and kind = 'project_non_chargeable' and rid is null), 0) as nc_unrated
    from tl group by pid),
  ab as (
    select a.project_id as pid, a.employee_id, a.hours, r.id as rid, r.charge_out_rate as cr, f.mode, f.unit_rate, f.hours_per_day,
      (exists (select 1 from public.calendar_closures cc where cc.tenant_id = a.tenant_id and cc.starts_on <= a.allocation_date and cc.ends_on >= a.allocation_date)
        or exists (select 1 from public.leave_requests lr where lr.tenant_id = a.tenant_id and lr.employee_id = a.employee_id and lr.status = 'approved' and lr.starts_on <= a.allocation_date and lr.ends_on >= a.allocation_date)) as blocked
    from public.allocations a
    join public.employees e on e.tenant_id = a.tenant_id and e.id = a.employee_id and e.active
    left join lateral (select er.id, er.charge_out_rate from public.employee_rates er
      where er.tenant_id = a.tenant_id and er.employee_id = a.employee_id and er.effective_from <= a.allocation_date order by er.effective_from desc limit 1) r on true
    left join lateral public.fee_time_rule(a.tenant_id, a.project_id) f on true
    where v_plan and a.tenant_id = _tenant and a.allocation_date >= v_today and a.hours > 0),
  al as (
    select pid, sum(hours) as hours, coalesce(sum(hours) filter (where blocked), 0) as blocked_h, coalesce(max(mode), 'employee') as mode,
      round(sum(case mode when 'agreed_hourly' then hours * unit_rate when 'agreed_day' then hours * unit_rate / hours_per_day when 'blocked' then null else hours * cr end) filter (where not blocked), 2) as val,
      coalesce(sum(hours) filter (where not blocked and coalesce(mode, 'employee') = 'employee' and rid is null), 0) as val_unrated
    from ab group by pid),
  ur as (
    select x.pid, jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name) order by e.full_name, e.id) as people
    from (select pid, employee_id from tl where rid is null and status in ('approved', 'submitted') union select pid, employee_id from ab where rid is null) x
    join public.employees e on e.tenant_id = _tenant and e.id = x.employee_id group by x.pid),
  po as (
    select distinct on (o.project_id) o.project_id as pid, s.po_state
    from public.opportunities o join public.proposal_signings s on s.tenant_id = o.tenant_id and s.opportunity_id = o.id
    where o.tenant_id = _tenant and o.project_id is not null and s.status not in ('declined', 'withdrawn', 'superseded')
    order by o.project_id, s.created_at desc, s.id desc)
  select coalesce(jsonb_agg(jsonb_build_object('project_id', p.id,
    'pending', jsonb_build_object('hours', coalesce(tm.pend_h, 0), 'cost', case when coalesce(tm.pend_unrated, 0) = 0 then coalesce(tm.pend_cost, 0) end, 'unrated_hours', coalesce(tm.pend_unrated, 0)),
    'draft_hours', coalesce(tm.draft_h, 0),
    'unrecovered', jsonb_build_object('hours', coalesce(tm.nc_h, 0), 'cost', case when coalesce(tm.nc_unrated, 0) = 0 then coalesce(tm.nc_cost, 0) end),
    'future', jsonb_build_object('hours', coalesce(al.hours, 0), 'blocked_hours', coalesce(al.blocked_h, 0), 'mode', coalesce(al.mode, 'employee'),
      'value', case when al.pid is null then 0 when al.mode = 'blocked' or al.val_unrated > 0 then null else coalesce(al.val, 0) end, 'value_unrated_hours', coalesce(al.val_unrated, 0)),
    'unrated_people', coalesce(ur.people, '[]'::jsonb), 'po_state', po.po_state) order by p.id), '[]'::jsonb) into v_projects
  from public.projects p
  left join tm on tm.pid = p.id left join al on al.pid = p.id left join ur on ur.pid = p.id left join po on po.pid = p.id
  where p.tenant_id = _tenant and (tm.pid is not null or al.pid is not null or ur.pid is not null or po.pid is not null);

  if _from is not null then
    with pl as (
      select l.project_id as pid, t.status, l.kind, l.actual_hours as h, r.id as rid, r.loaded_hourly_rate as lr
      from public.timesheet_lines l
      join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
      left join lateral (select er.id, er.loaded_hourly_rate from public.employee_rates er
        where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date order by er.effective_from desc limit 1) r on true
      where v_time and l.tenant_id = _tenant and l.project_id is not null and l.kind in ('project_chargeable', 'project_non_chargeable') and l.actual_hours > 0
        and l.work_date between _from and _to and t.status in ('approved', 'submitted')),
    pp as (
      select pid, sum(h) filter (where status = 'approved') as hours, coalesce(sum(h) filter (where status = 'approved' and kind = 'project_chargeable'), 0) as ch,
        round(sum(h * lr) filter (where status = 'approved'), 2) as cost, coalesce(sum(h) filter (where status = 'approved' and rid is null), 0) as unrated,
        coalesce(sum(h) filter (where status = 'submitted'), 0) as pend
      from pl group by pid)
    select jsonb_build_object('from', _from, 'to', _to,
      'approved_hours', coalesce(sum(pp.hours), 0), 'chargeable_hours', coalesce(sum(pp.ch), 0),
      'labour_cost', case when coalesce(sum(pp.unrated), 0) = 0 then coalesce(sum(pp.cost), 0) end, 'unrated_hours', coalesce(sum(pp.unrated), 0), 'pending_hours', coalesce(sum(pp.pend), 0),
      'projects', coalesce(jsonb_agg(jsonb_build_object('project_id', pp.pid, 'hours', coalesce(pp.hours, 0), 'chargeable_hours', pp.ch, 'cost', case when pp.unrated = 0 then coalesce(pp.cost, 0) end)
        order by pp.hours desc nulls last, pp.pid) filter (where coalesce(pp.hours, 0) > 0), '[]'::jsonb)) into v_period
    from pp;
  end if;

  return jsonb_build_object('today', v_today, 'time_enabled', v_time, 'planner_enabled', v_plan, 'levels', v_levels, 'people_without_rate', v_no_rate, 'projects', v_projects, 'period', v_period);
end $function$;

revoke execute on function public.set_finance_warning_levels(uuid, numeric, numeric, numeric, integer) from public, anon;
grant execute on function public.set_finance_warning_levels(uuid, numeric, numeric, numeric, integer) to authenticated, service_role;
revoke execute on function public.project_labour_signals(uuid, date, date) from public, anon;
grant execute on function public.project_labour_signals(uuid, date, date) to authenticated, service_role;
