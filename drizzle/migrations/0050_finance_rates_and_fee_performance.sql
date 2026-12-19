-- Phase 2 Finance, first slice: effective-dated employee cost and charge-out rates, and project fee performance.
-- Additive only. Payroll figures are never written to audit_log (commercial audit rows are readable by
-- Resource Managers with the commercial grant); history is kept in employee_rate_changes instead.

-- Finance gate: active Owner/Admin of an active business with Commercial (and its dependency) switched on.
-- Narrower than has_commercial_access(): a Resource Manager with the commercial grant is NOT included.
create or replace function public.finance_admin(_tenant uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    auth.uid() is not null
    and public.is_tenant_admin(_tenant)
    and public.module_enabled(_tenant, 'commercial')
    and public.module_enabled(_tenant, 'clients_projects'), false)
$$;
revoke execute on function public.finance_admin(uuid) from public, anon;
grant execute on function public.finance_admin(uuid) to authenticated, service_role;

create table public.employee_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  effective_from date not null,
  annual_salary numeric(12,2) not null check (annual_salary >= 0),
  employer_ni numeric(12,2) not null default 0 check (employer_ni >= 0),
  employer_pension numeric(12,2) not null default 0 check (employer_pension >= 0),
  other_costs numeric(12,2) not null default 0 check (other_costs >= 0),
  annual_productive_hours numeric(8,2) not null check (annual_productive_hours > 0),
  charge_out_rate numeric(10,2) not null check (charge_out_rate >= 0),
  annual_cost numeric(14,2) generated always as (annual_salary + employer_ni + employer_pension + other_costs) stored,
  loaded_hourly_rate numeric(14,4) generated always as (round((annual_salary + employer_ni + employer_pension + other_costs) / annual_productive_hours, 4)) stored,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  constraint employee_rates_tenant_id_id_key unique (tenant_id, id),
  constraint employee_rates_one_per_date unique (tenant_id, employee_id, effective_from),
  constraint employee_rates_employee_fk foreign key (tenant_id, employee_id) references public.employees (tenant_id, id)
);
grant select on public.employee_rates to authenticated;
grant all on public.employee_rates to service_role;
alter table public.employee_rates enable row level security;
create policy "Owner/Admins with Commercial on read employee rates" on public.employee_rates
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create table public.employee_rate_changes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  rate_id uuid not null,
  employee_id uuid not null,
  action text not null check (action in ('added', 'corrected', 'removed')),
  old_values jsonb,
  new_values jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index employee_rate_changes_employee_idx on public.employee_rate_changes (tenant_id, employee_id, changed_at desc);
grant select on public.employee_rate_changes to authenticated;
grant all on public.employee_rate_changes to service_role;
alter table public.employee_rate_changes enable row level security;
create policy "Owner/Admins with Commercial on read rate history" on public.employee_rate_changes
  for select to authenticated using ((select public.finance_admin(tenant_id)));

create or replace function public.guard_employee_rate_change()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'RATE_HISTORY_LOCKED: rate history cannot be changed or removed' using errcode = 'P0001';
end $$;
create trigger employee_rate_changes_locked before update or delete on public.employee_rate_changes
  for each row execute function public.guard_employee_rate_change();

create or replace function public.record_employee_rate_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  keys text[] := array['effective_from','annual_salary','employer_ni','employer_pension','other_costs','annual_productive_hours','charge_out_rate','annual_cost','loaded_hourly_rate','note','version'];
  v_old jsonb; v_new jsonb;
begin
  if tg_op <> 'INSERT' then select jsonb_object_agg(k, to_jsonb(old) -> k) into v_old from unnest(keys) k; end if;
  if tg_op <> 'DELETE' then select jsonb_object_agg(k, to_jsonb(new) -> k) into v_new from unnest(keys) k; end if;
  insert into public.employee_rate_changes (tenant_id, rate_id, employee_id, action, old_values, new_values, changed_by)
  values (coalesce(new.tenant_id, old.tenant_id), coalesce(new.id, old.id), coalesce(new.employee_id, old.employee_id),
          case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'corrected' else 'removed' end, v_old, v_new, auth.uid());
  return null;
end $$;
revoke execute on function public.record_employee_rate_change() from public, anon, authenticated;
create trigger employee_rates_history after insert or update or delete on public.employee_rates
  for each row execute function public.record_employee_rate_change();

-- Add a dated rate (_rate null) or correct an existing one (_rate + _expected_version).
create or replace function public.set_employee_rate(
  _tenant uuid, _employee uuid, _effective_from date, _annual_salary numeric, _employer_ni numeric,
  _employer_pension numeric, _other_costs numeric, _annual_productive_hours numeric, _charge_out_rate numeric,
  _note text default '', _rate uuid default null, _expected_version integer default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_version integer;
begin
  if not public.finance_admin(_tenant)
     or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'NOT_AUTHORISED: rates can only be set by an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  if _effective_from is null or _annual_salary is null or _employer_ni is null or _employer_pension is null
     or _other_costs is null or _annual_productive_hours is null or _charge_out_rate is null then
    raise exception 'RATE_INCOMPLETE: every amount, the productive hours and the start date are needed' using errcode = 'P0001';
  end if;
  if _annual_salary < 0 or _employer_ni < 0 or _employer_pension < 0 or _other_costs < 0 or _charge_out_rate < 0 then
    raise exception 'RATE_NEGATIVE: amounts cannot be negative' using errcode = 'P0001';
  end if;
  if _annual_productive_hours <= 0 then
    raise exception 'RATE_HOURS: annual productive hours must be more than 0' using errcode = 'P0001';
  end if;
  if char_length(coalesce(_note, '')) > 500 then
    raise exception 'RATE_NOTE: keep the note to 500 characters' using errcode = 'P0001';
  end if;
  begin
    if _rate is null then
      insert into public.employee_rates (tenant_id, employee_id, effective_from, annual_salary, employer_ni, employer_pension,
        other_costs, annual_productive_hours, charge_out_rate, note, created_by, updated_by)
      values (_tenant, _employee, _effective_from, _annual_salary, _employer_ni, _employer_pension, _other_costs,
        _annual_productive_hours, _charge_out_rate, coalesce(_note, ''), auth.uid(), auth.uid())
      returning id into v_id;
    else
      select r.version into v_version from public.employee_rates r
        where r.tenant_id = _tenant and r.id = _rate and r.employee_id = _employee for update;
      if not found then
        raise exception 'RATE_NOT_FOUND: that rate no longer exists' using errcode = 'P0001';
      end if;
      if _expected_version is null or v_version <> _expected_version then
        raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
      end if;
      update public.employee_rates r set effective_from = _effective_from, annual_salary = _annual_salary, employer_ni = _employer_ni,
        employer_pension = _employer_pension, other_costs = _other_costs, annual_productive_hours = _annual_productive_hours,
        charge_out_rate = _charge_out_rate, note = coalesce(_note, ''), updated_at = now(), updated_by = auth.uid(), version = r.version + 1
      where r.tenant_id = _tenant and r.id = _rate;
      v_id := _rate;
    end if;
  exception when unique_violation then
    raise exception 'RATE_DUPLICATE: this person already has a rate starting on that date' using errcode = 'P0001';
  end;
  return v_id;
end $$;
revoke execute on function public.set_employee_rate(uuid, uuid, date, numeric, numeric, numeric, numeric, numeric, numeric, text, uuid, integer) from public, anon;
grant execute on function public.set_employee_rate(uuid, uuid, date, numeric, numeric, numeric, numeric, numeric, numeric, text, uuid, integer) to authenticated, service_role;

create or replace function public.remove_employee_rate(_tenant uuid, _rate uuid, _expected_version integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_version integer;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: rates can only be removed by an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  select r.version into v_version from public.employee_rates r where r.tenant_id = _tenant and r.id = _rate for update;
  if not found then
    raise exception 'RATE_NOT_FOUND: that rate no longer exists' using errcode = 'P0001';
  end if;
  if _expected_version is null or v_version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  delete from public.employee_rates r where r.tenant_id = _tenant and r.id = _rate;
end $$;
revoke execute on function public.remove_employee_rate(uuid, uuid, integer) from public, anon;
grant execute on function public.remove_employee_rate(uuid, uuid, integer) to authenticated, service_role;

-- Project fee performance: approved time only, each hour valued at the rate in force on the day worked.
-- Money totals are null (withheld) while any of the hours behind them has no rate. With Time off, budgets
-- are still returned and every hours and money figure is null.
create or replace function public.project_fee_performance(_tenant uuid, _project uuid default null)
returns table (
  project_id uuid, project_reference text, project_name text, project_status text,
  agreed_fee numeric, budget_hours numeric, time_enabled boolean,
  approved_chargeable numeric, approved_non_chargeable numeric, approved_hours numeric, remaining_hours numeric,
  chargeable_value numeric, labour_cost numeric, contribution numeric,
  unrated_chargeable_hours numeric, unrated_hours numeric, unrated_people integer,
  first_approved_date date, last_approved_date date
) language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_time boolean;
begin
  if not public.finance_admin(_tenant)
     or (_project is not null and not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project)) then
    raise exception 'NOT_AUTHORISED: project fee performance needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  return query
  select p.id, p.reference, p.name, p.status::text, pc.agreed_fee, pc.budget_hours, v_time,
         case when v_time then coalesce(h.ac, 0) end,
         case when v_time then coalesce(h.anc, 0) end,
         case when v_time then coalesce(h.tot, 0) end,
         case when v_time and pc.budget_hours is not null then pc.budget_hours - coalesce(h.tot, 0) end,
         case when v_time and coalesce(h.unrated_c, 0) = 0 then coalesce(h.val, 0) end,
         case when v_time and coalesce(h.unrated, 0) = 0 then coalesce(h.cost, 0) end,
         case when v_time and coalesce(h.unrated, 0) = 0 then coalesce(h.val, 0) - coalesce(h.cost, 0) end,
         case when v_time then coalesce(h.unrated_c, 0) end,
         case when v_time then coalesce(h.unrated, 0) end,
         case when v_time then coalesce(h.unrated_people, 0)::integer end,
         h.first_d, h.last_d
  from public.projects p
  left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id
  left join (
    select l.project_id as pid,
           sum(l.actual_hours) filter (where l.kind = 'project_chargeable') as ac,
           sum(l.actual_hours) filter (where l.kind = 'project_non_chargeable') as anc,
           sum(l.actual_hours) as tot,
           round(sum(l.actual_hours * r.charge_out_rate) filter (where l.kind = 'project_chargeable'), 2) as val,
           round(sum(l.actual_hours * r.loaded_hourly_rate), 2) as cost,
           sum(l.actual_hours) filter (where r.id is null and l.kind = 'project_chargeable') as unrated_c,
           sum(l.actual_hours) filter (where r.id is null) as unrated,
           count(distinct t.employee_id) filter (where r.id is null and l.actual_hours > 0) as unrated_people,
           min(l.work_date) filter (where l.actual_hours > 0) as first_d,
           max(l.work_date) filter (where l.actual_hours > 0) as last_d
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    left join lateral (
      select er.id, er.charge_out_rate, er.loaded_hourly_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date
      order by er.effective_from desc limit 1
    ) r on true
    where v_time and l.tenant_id = _tenant and t.status = 'approved'
      and l.kind in ('project_chargeable', 'project_non_chargeable')
    group by l.project_id
  ) h on h.pid = p.id
  where p.tenant_id = _tenant
    and (_project is null or p.id = _project)
    and (_project is not null or pc.agreed_fee is not null or pc.budget_hours is not null or h.pid is not null)
  order by p.reference, p.id;
end $$;
revoke execute on function public.project_fee_performance(uuid, uuid) from public, anon;
grant execute on function public.project_fee_performance(uuid, uuid) to authenticated, service_role;