create or replace function public.workload_forecast(_tenant uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_today date; v_end date; v_plan boolean; v_time boolean; v_months jsonb; v_secured jsonb; v_people integer;
begin
  perform public.bd_guard(_tenant);
  select (now() at time zone coalesce(nullif(t.timezone, ''), 'Europe/London'))::date into v_today from public.tenants t where t.id = _tenant;
  -- From today to the end of the fifth month after this one: six month periods, the first usually part of a month.
  v_end := (date_trunc('month', v_today) + interval '6 months' - interval '1 day')::date;
  v_plan := coalesce(public.module_enabled(_tenant, 'resource_planning'), false);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  select count(*) into v_people from public.employees e where e.tenant_id = _tenant and e.active;

  with months as (
    select to_char(m, 'YYYY-MM') as key, greatest(m::date, v_today) as starts, least((m + interval '1 month' - interval '1 day')::date, v_end) as ends
    from generate_series(date_trunc('month', v_today), date_trunc('month', v_end), interval '1 month') m),
  cap as materialized (
    select c.* from public.finance_day_capacity(_tenant, v_today, v_end) c
    join public.employees e on e.id = c.employee_id and e.tenant_id = _tenant and e.active
    where v_plan),
  cap_m as (
    select to_char(c.day, 'YYYY-MM') as key,
      coalesce(sum(c.pattern_hours), 0) as pattern_hours,
      coalesce(sum(c.pattern_hours) filter (where c.closed), 0) as closure_hours,
      coalesce(sum(c.pattern_hours) filter (where c.on_leave and not c.closed), 0) as leave_hours,
      coalesce(sum(c.available), 0) as capacity_hours,
      count(distinct c.employee_id) filter (where c.pattern_hours is null) as people_without_pattern
    from cap c group by 1),
  book_m as (
    select to_char(a.allocation_date, 'YYYY-MM') as key,
      coalesce(sum(a.hours) filter (where c.employee_id is not null and not coalesce(c.closed or c.on_leave, false)), 0) as booked_hours,
      coalesce(sum(a.hours) filter (where c.employee_id is not null and coalesce(c.closed or c.on_leave, false)), 0) as clash_hours,
      coalesce(sum(a.hours) filter (where c.employee_id is null), 0) as inactive_hours
    from public.allocations a
    left join cap c on c.employee_id = a.employee_id and c.day = a.allocation_date
    where v_plan and a.tenant_id = _tenant and a.allocation_date between v_today and v_end
    group by 1)
  select jsonb_agg(jsonb_build_object('month', m.key, 'from', m.starts, 'to', m.ends,
      'pattern_hours', case when v_plan then coalesce(c.pattern_hours, 0) end,
      'closure_hours', case when v_plan then coalesce(c.closure_hours, 0) end,
      'leave_hours', case when v_plan then coalesce(c.leave_hours, 0) end,
      'capacity_hours', case when v_plan then coalesce(c.capacity_hours, 0) end,
      'people_without_pattern', case when v_plan then coalesce(c.people_without_pattern, 0) end,
      'booked_hours', case when v_plan then coalesce(b.booked_hours, 0) end,
      'clash_hours', case when v_plan then coalesce(b.clash_hours, 0) end,
      'inactive_hours', case when v_plan then coalesce(b.inactive_hours, 0) end) order by m.key)
  into v_months
  from months m left join cap_m c on c.key = m.key left join book_m b on b.key = m.key;

  -- Secured work: live projects with budget hours, less approved hours worked and hours booked from today. It has no dates of its own.
  with live as (
    select p.id, p.reference, p.name, p.status::text as status, pc.budget_hours
    from public.projects p
    left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id
    where p.tenant_id = _tenant and p.status in ('draft', 'active', 'on_hold')),
  worked as (
    select l.project_id as pid, sum(l.actual_hours) as hours
    from public.timesheet_lines l join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    where v_time and l.tenant_id = _tenant and t.status = 'approved' and l.kind in ('project_chargeable', 'project_non_chargeable') and l.project_id is not null
    group by 1),
  booked as (
    select a.project_id as pid, sum(a.hours) as hours from public.allocations a
    where v_plan and a.tenant_id = _tenant and a.allocation_date >= v_today group by 1),
  rows as (
    select l.*, case when v_time then coalesce(w.hours, 0) end as worked_hours, case when v_plan then coalesce(b.hours, 0) end as booked_hours,
      case when l.budget_hours is null then null else greatest(l.budget_hours - coalesce(w.hours, 0) - coalesce(b.hours, 0), 0) end as unallocated_hours
    from live l left join worked w on w.pid = l.id left join booked b on b.pid = l.id)
  select jsonb_build_object(
    'projects', count(*), 'without_budget', count(*) filter (where budget_hours is null),
    'unallocated_hours', coalesce(sum(unallocated_hours), 0),
    'list', coalesce(jsonb_agg(jsonb_build_object('id', id, 'reference', reference, 'name', name, 'status', status, 'budget_hours', budget_hours, 'worked_hours', worked_hours,
      'booked_hours', booked_hours, 'unallocated_hours', unallocated_hours) order by unallocated_hours desc nulls last, reference)
      filter (where budget_hours is null or unallocated_hours > 0), '[]'::jsonb))
  into v_secured from rows;

  return jsonb_build_object('today', v_today, 'to', v_end, 'planning_on', v_plan, 'timesheets_on', v_time, 'people', v_people, 'months', v_months, 'secured', v_secured);
end $function$;

revoke execute on function public.workload_forecast(uuid) from public, anon;
grant execute on function public.workload_forecast(uuid) to authenticated, service_role;