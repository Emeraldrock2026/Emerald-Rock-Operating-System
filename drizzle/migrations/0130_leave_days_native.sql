-- Leave in days (28/12/2026). Additive: no existing row is rewritten, no entitlement, request, balance or sickness record is changed.
-- Leave is requested, charged, approved and shown in whole and half days. The hours columns stay as the internal adapter the
-- planner, timesheets and finance capacity already read, so nothing else changes. Sickness is recorded only by a line manager or an
-- Owner/Admin. Run as ONE transaction (the migration tool does).

-- Refuse drift: these are the installed definitions privately replayed and compared with the live schema before this change.
do $$
declare r record;
begin
  for r in select * from (values
    ('decide_leave', '96c1bd0fbff086e11b4945650ab764d7'), ('cancel_leave', 'ca282f99298ce044962052fb979d9818'),
    ('record_sickness', '0fabe6892a0484d7286a1be57043a8c1'), ('change_sickness', 'ef76ff6b603f4c4c5c92a62804808964'),
    ('cancel_sickness', 'e1bf7b2a2a586dcd453a90a2f67de2db'), ('guard_leave_period', 'c07d53d1229a89bc9b620978e1b223dc'),
    ('request_leave', 'c9be782bd24fd955d8bf56687e84a8b0'), ('leave_policy', '54eaa44966a92ceeb09e52b85de24ae9'),
    ('approval_inbox', '235e6a81481e6bec5209def391dcb101'), ('set_leave_policy', 'ed32c0fff952be3a3fbea73b6ef82d8d')) v(name, hash)
  loop
    if not exists(select 1 from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=r.name and md5(pg_get_functiondef(p.oid))=r.hash) then
      raise exception 'PREREQUISITE_CHANGED: % has changed; rebase before applying', r.name;
    end if;
  end loop;
end $$;

-- ============ 1. Enforced settings ============
alter table public.tenant_leave_policies
  add column service_step_years smallint not null default 0 constraint tenant_leave_policies_step_check check (service_step_years between 0 and 50),
  add column service_extra_days numeric(3,1) not null default 0 constraint tenant_leave_policies_extra_check check (service_extra_days >= 0 and service_extra_days <= 5 and service_extra_days * 2 = trunc(service_extra_days * 2)),
  add column service_max_days numeric(4,1) not null default 0 constraint tenant_leave_policies_max_check check (service_max_days >= 0 and service_max_days <= 60 and service_max_days * 2 = trunc(service_max_days * 2)),
  add column birthday_leave boolean not null default false;
-- Emerald Rock Consultancy's authorised rules (Dan, 28/12/2026). Every other business keeps these switched off until its own Owner/Admin sets them.
update public.tenant_leave_policies set service_step_years = 5, service_extra_days = 1, service_max_days = 30, birthday_leave = true
where tenant_id = '5ee27623-d3c2-4297-9129-01f24455bd09';

-- ============ 2. Leave year records and requests in days ============
alter table public.leave_periods
  add column entitlement_days numeric(4,1) constraint leave_periods_days_check check (entitlement_days is null or (entitlement_days >= 0 and entitlement_days <= 60 and entitlement_days * 2 = trunc(entitlement_days * 2))),
  add column days_source text constraint leave_periods_days_source_check check (days_source is null or days_source in ('policy', 'allowance', 'hr', 'unset'));
comment on column public.leave_periods.entitlement_hours is 'Legacy figure for records made before leave was counted in days; kept unchanged. For newer records it is only the planning adapter.';
alter table public.leave_requests
  add column leave_type text not null default 'annual' constraint leave_requests_type_check check (leave_type in ('annual', 'birthday', 'parental', 'bereavement', 'emergency', 'carers', 'civil_public_duties', 'enhanced', 'sabbatical')),
  add column days numeric(5,1) constraint leave_requests_days_check check (days is null or (days > 0 and days * 2 = trunc(days * 2))),
  add column on_behalf boolean not null default false,
  add column birthday_on date,
  add column client_request_id uuid;
create unique index leave_requests_client_request_idx on public.leave_requests (tenant_id, client_request_id) where client_request_id is not null;
create index leave_requests_birthday_idx on public.leave_requests (tenant_id, employee_id, birthday_on) where birthday_on is not null;

-- Date of birth and service start: used only inside the database to work out birthday leave and long-service days. No direct access for anyone.
create table public.employee_leave_facts (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  date_of_birth date,
  service_start date,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete restrict
);
revoke all on public.employee_leave_facts from public, anon, authenticated;
grant all on public.employee_leave_facts to service_role;
alter table public.employee_leave_facts enable row level security;
create trigger employee_leave_facts_stamp_insert before insert on public.employee_leave_facts for each row execute function public.stamp_insert();
create trigger employee_leave_facts_stamp_update before update on public.employee_leave_facts for each row execute function public.stamp_update();

-- A private going-on-leave checklist: only the person themselves, not their manager and not Owner/Admins.
create table public.leave_checklists (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  request_id uuid not null references public.leave_requests(id) on delete restrict,
  employee_id uuid not null,
  items jsonb not null default '{}'::jsonb,
  handover_to text not null default '' constraint leave_checklists_handover_check check (length(handover_to) <= 120),
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, request_id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete restrict
);
create index leave_checklists_employee_idx on public.leave_checklists (tenant_id, employee_id);
create index leave_checklists_request_idx on public.leave_checklists (request_id);
revoke all on public.leave_checklists from public, anon, authenticated;
grant select on public.leave_checklists to authenticated;
grant all on public.leave_checklists to service_role;
alter table public.leave_checklists enable row level security;
create policy "People read their own leave checklist" on public.leave_checklists for select to authenticated
  using ((select public.hr_self(tenant_id, employee_id)));
create trigger leave_checklists_stamp_insert before insert on public.leave_checklists for each row execute function public.stamp_insert();
create trigger leave_checklists_stamp_update before update on public.leave_checklists for each row execute function public.stamp_update();

-- The written leave policy: one draft at a time for Owner/Admins, one released version for staff, earlier versions kept.
create table public.leave_policy_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  version_no integer not null constraint leave_policy_documents_no_check check (version_no > 0),
  status text not null default 'draft' constraint leave_policy_documents_status_check check (status in ('draft', 'released', 'superseded')),
  title text not null constraint leave_policy_documents_title_check check (length(btrim(title)) between 1 and 200),
  body text not null default '' constraint leave_policy_documents_body_check check (length(body) <= 60000),
  pdf_path text, pdf_name text, pdf_size bigint,
  released_at timestamptz, released_by uuid, released_by_name text not null default '',
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, version_no),
  constraint leave_policy_documents_pdf_check check ((pdf_path is null and pdf_name is null and pdf_size is null) or (pdf_path is not null and length(pdf_name) between 1 and 200 and pdf_size between 1 and 10485760))
);
create unique index leave_policy_documents_draft_idx on public.leave_policy_documents (tenant_id) where status = 'draft';
create unique index leave_policy_documents_released_idx on public.leave_policy_documents (tenant_id) where status = 'released';
create index leave_policy_documents_pdf_idx on public.leave_policy_documents (pdf_path) where pdf_path is not null;
revoke all on public.leave_policy_documents from public, anon, authenticated;
grant select on public.leave_policy_documents to authenticated;
grant all on public.leave_policy_documents to service_role;
alter table public.leave_policy_documents enable row level security;
create policy "Owner/Admins read every version; staff read the released policy" on public.leave_policy_documents for select to authenticated
  using ((select public.hr_admin(tenant_id)) or (status = 'released' and (select public.is_active_member(tenant_id))));
create trigger leave_policy_documents_stamp_insert before insert on public.leave_policy_documents for each row execute function public.stamp_insert();
create trigger leave_policy_documents_stamp_update before update on public.leave_policy_documents for each row execute function public.stamp_update();

-- ============ 3. Internal helpers (never callable by signed-in people) ============
create function public.leave_year_bounds(_tenant uuid, _day date, out ys date, out ye date)
language sql stable security definer set search_path = public as $$
  select s.ys, (s.ys + interval '1 year' - interval '1 day')::date
  from (select coalesce((select p.year_start_month from public.tenant_leave_policies p where p.tenant_id = _tenant), 1)::int as m) m
  cross join lateral (select make_date(extract(year from _day)::int - case when extract(month from _day)::int < m.m then 1 else 0 end, m.m, 1) as ys) s
$$;

create function public.leave_week(_tenant uuid, _employee uuid, _on date) returns numeric[]
language sql stable security definer set search_path = public as $$
  select array[wp.mon_hours, wp.tue_hours, wp.wed_hours, wp.thu_hours, wp.fri_hours, wp.sat_hours, wp.sun_hours]
  from public.working_patterns wp
  where wp.tenant_id = _tenant and wp.employee_id = _employee and wp.effective_from <= _on
  order by wp.effective_from desc limit 1
$$;

-- The contractual figure for a leave year before long service: the person's own allowance, else the policy, pro rata for fewer than five working days.
create function public.leave_base(_tenant uuid, _employee uuid, _ys date, _ye date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.tenant_leave_policies; a numeric; w numeric[]; n integer; flags text[] := '{}'; v_days numeric; v_src text := 'policy';
begin
  select annual_days into a from public.employee_leave_allowances where tenant_id = _tenant and employee_id = _employee;
  select * into p from public.tenant_leave_policies where tenant_id = _tenant;
  w := public.leave_week(_tenant, _employee, _ys);
  if w is null then
    w := public.leave_week(_tenant, _employee, _ye);
    if w is not null then flags := flags || 'pattern_starts_midyear'::text; end if;
  end if;
  if w is not null then select count(*) into n from unnest(w) h where h > 0; end if;
  if exists (select 1 from public.working_patterns wp where wp.tenant_id = _tenant and wp.employee_id = _employee and wp.effective_from > _ys and wp.effective_from <= _ye) then
    flags := flags || 'pattern_changes'::text;
  end if;
  if w is not null and (select count(distinct h) from unnest(w) h where h > 0) > 1 then flags := flags || 'uneven_days'::text; end if;
  if a is not null then v_days := a; v_src := 'allowance';
  elsif p.tenant_id is null then v_src := 'unset'; flags := flags || 'no_policy'::text;
  elsif n is null then v_src := 'unset'; flags := flags || 'no_pattern'::text;
  elsif n = 0 then v_src := 'unset'; flags := flags || 'no_working_days'::text;
  elsif n >= 5 then v_days := p.full_time_days;
  else v_days := ceil(p.full_time_days * n / 5 * 2) / 2; flags := flags || 'part_time'::text;
  end if;
  return jsonb_build_object('days', v_days, 'source', v_src, 'flags', to_jsonb(flags));
end $$;

-- Extra days for completed service on a date: one step per completed block of years, capped, pro rata for fewer than five working days.
create function public.leave_service(_tenant uuid, _employee uuid, _as_of date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare p public.tenant_leave_policies; s date; w numeric[]; n integer; b numeric;
begin
  select * into p from public.tenant_leave_policies where tenant_id = _tenant;
  if p.tenant_id is null or p.service_step_years <= 0 or p.service_extra_days <= 0 then return 0; end if;
  select service_start into s from public.employee_leave_facts where tenant_id = _tenant and employee_id = _employee;
  if s is null or s > _as_of then return 0; end if;
  b := least(floor(extract(year from age(_as_of, s))::int / p.service_step_years) * p.service_extra_days, greatest(p.service_max_days - p.full_time_days, 0));
  w := public.leave_week(_tenant, _employee, _as_of);
  if w is not null then
    select count(*) into n from unnest(w) h where h > 0;
    if n between 1 and 4 then b := ceil(b * n / 5 * 2) / 2; end if;
  end if;
  return b;
end $$;

-- A request's charge in days. Records made before days existed are read from their saved days: a half day is 0.5, any other day 1.
create function public.leave_request_days(_days numeric, _day_hours jsonb) returns numeric
language sql immutable set search_path = public as $$
  select coalesce(_days, (select coalesce(sum(case when x->>'part' in ('am', 'pm') then 0.5 else 1 end), 0) from jsonb_array_elements(coalesce(_day_hours, '[]'::jsonb)) x))
$$;

-- The entitlement for the leave year covering a date. A saved year record wins and is never recalculated; without one the figure is worked out from the policy.
create function public.leave_entitlement(_tenant uuid, _employee uuid, _day date, _as_of date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare per public.leave_periods; b jsonb; v_ys date; v_ye date; v_base numeric; v_src text; v_flags jsonb := '[]'::jsonb; dh numeric; w numeric[];
  v_svc numeric := 0; v_end numeric := 0; v_before numeric := 0; v_from date; s date; p public.tenant_leave_policies; q numeric;
begin
  select * into per from public.leave_periods x where x.tenant_id = _tenant and x.employee_id = _employee and x.starts_on <= _day and x.ends_on >= _day order by x.starts_on limit 1;
  if found then
    v_ys := per.starts_on; v_ye := per.ends_on;
    if per.entitlement_days is not null or per.days_source = 'unset' then
      v_base := per.entitlement_days; v_src := coalesce(per.days_source, 'hr');
      if v_src = 'unset' then v_flags := '["needs_hr"]'::jsonb;
      elsif v_src in ('policy', 'allowance') then
        select coalesce(jsonb_agg(f), '[]'::jsonb) into v_flags from jsonb_array_elements_text(public.leave_base(_tenant, _employee, v_ys, v_ye)->'flags') f where f in ('pattern_changes', 'uneven_days', 'part_time');
      end if;
    else
      v_src := 'legacy';
      w := coalesce(public.leave_week(_tenant, _employee, v_ys), public.leave_week(_tenant, _employee, _day));
      select max(h) into dh from unnest(w) h;
      if dh is null or dh <= 0 then v_flags := '["legacy_no_pattern"]'::jsonb;
      else
        q := per.entitlement_hours / dh * 2;
        v_base := least(ceil(q) / 2, 999);
        if q <> trunc(q) then v_flags := '["legacy_rounded"]'::jsonb; end if;
      end if;
    end if;
  else
    select y.ys, y.ye into v_ys, v_ye from public.leave_year_bounds(_tenant, _day) y;
    b := public.leave_base(_tenant, _employee, v_ys, v_ye);
    v_base := (b->>'days')::numeric; v_src := b->>'source'; v_flags := b->'flags';
  end if;
  if v_src = 'policy' then
    select * into p from public.tenant_leave_policies where tenant_id = _tenant;
    select service_start into s from public.employee_leave_facts where tenant_id = _tenant and employee_id = _employee;
    if p.service_step_years > 0 and p.service_extra_days > 0 then
      if s is null then v_flags := v_flags || '["no_service_date"]'::jsonb;
      else
        v_end := public.leave_service(_tenant, _employee, v_ye);
        v_svc := public.leave_service(_tenant, _employee, least(greatest(coalesce(_as_of, v_ye), v_ys), v_ye));
        v_before := v_end;
        if s <= v_ye then
          v_from := (s + make_interval(years => (floor(extract(year from age(v_ye, s))::int / p.service_step_years) * p.service_step_years)::int))::date;
          if v_from > v_ys and v_from <= v_ye and public.leave_service(_tenant, _employee, v_from - 1) < v_end then
            v_before := public.leave_service(_tenant, _employee, v_from - 1);
          else v_from := null;
          end if;
        end if;
      end if;
    end if;
  end if;
  return jsonb_build_object('period_id', per.id, 'period_version', per.version, 'starts_on', v_ys, 'ends_on', v_ye, 'base', v_base, 'source', v_src,
    'service', v_svc, 'service_year_end', v_end, 'service_before', v_before, 'service_from', v_from,
    'days', v_base + v_svc, 'days_year_end', v_base + v_end, 'flags', v_flags);
end $$;

-- Annual leave may never go over the entitlement, counting pending and booked days. A long-service day cannot be used before its anniversary.
create function public.leave_annual_guard(_tenant uuid, _employee uuid, _from date, _to date, _days numeric, _except uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare ent jsonb; v_ys date; v_ye date; v_total numeric; v_used numeric; v_from date;
begin
  ent := public.leave_entitlement(_tenant, _employee, _from, null);
  v_ys := (ent->>'starts_on')::date; v_ye := (ent->>'ends_on')::date; v_total := (ent->>'days_year_end')::numeric;
  if _to > v_ye then
    raise exception 'LEAVE_SPANS_YEARS: those dates run past the end of the leave year on %; make one request for each leave year', to_char(v_ye, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if v_total is null then
    raise exception 'LEAVE_NEEDS_HR: the annual leave entitlement for this leave year has not been confirmed; an Owner/Admin needs to set it' using errcode = 'P0001';
  end if;
  select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) into v_used from public.leave_requests r
  where r.tenant_id = _tenant and r.employee_id = _employee and r.leave_type = 'annual' and r.status in ('pending', 'approved')
    and r.starts_on between v_ys and v_ye and r.id is distinct from _except;
  if v_used + _days > v_total then
    raise exception 'LEAVE_OVERBOOKED: that needs % days but only % remain in this leave year', _days, greatest(v_total - v_used, 0) using errcode = 'P0001';
  end if;
  v_from := (ent->>'service_from')::date;
  if v_from is not null then
    select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) into v_used from public.leave_requests r
    where r.tenant_id = _tenant and r.employee_id = _employee and r.leave_type = 'annual' and r.status in ('pending', 'approved')
      and r.starts_on >= v_ys and r.starts_on < v_from and r.id is distinct from _except;
    if v_used + (case when _from < v_from then _days else 0 end) > (ent->>'base')::numeric + (ent->>'service_before')::numeric then
      raise exception 'LEAVE_OVERBOOKED: the long-service day can be used only from %', to_char(v_from, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;
end $$;

-- The leave year record a request belongs to, made from the policy the first time it is needed. Existing records are never altered here.
create function public.leave_period_for(_tenant uuid, _employee uuid, _from date, _to date, _strict boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare per public.leave_periods; v_ys date; v_ye date; b jsonb; d numeric; w numeric[]; dh numeric; v_id uuid;
begin
  select * into per from public.leave_periods x where x.tenant_id = _tenant and x.employee_id = _employee and x.starts_on <= _from and x.ends_on >= _from order by x.starts_on limit 1;
  if found then
    if _strict and per.ends_on < _to then
      raise exception 'LEAVE_SPANS_YEARS: those dates run past the end of the leave year on %; make one request for each leave year', to_char(per.ends_on, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
    return per.id;
  end if;
  select y.ys, y.ye into v_ys, v_ye from public.leave_year_bounds(_tenant, _from) y;
  if _strict and _to > v_ye then
    raise exception 'LEAVE_SPANS_YEARS: those dates run past the end of the leave year on %; make one request for each leave year', to_char(v_ye, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if exists (select 1 from public.leave_periods x where x.tenant_id = _tenant and x.employee_id = _employee and x.starts_on <= v_ye and x.ends_on >= v_ys) then
    raise exception 'LEAVE_OUTSIDE_PERIOD: those dates fall outside the leave periods already set for this person; an Owner/Admin needs to check them' using errcode = 'P0001';
  end if;
  b := public.leave_base(_tenant, _employee, v_ys, v_ye);
  d := (b->>'days')::numeric;
  w := coalesce(public.leave_week(_tenant, _employee, v_ys), public.leave_week(_tenant, _employee, v_ye));
  select max(h) into dh from unnest(w) h;
  insert into public.leave_periods (tenant_id, employee_id, starts_on, ends_on, entitlement_hours, entitlement_days, days_source, note)
  values (_tenant, _employee, v_ys, v_ye, least(round(coalesce(d, 0) * coalesce(dh, 0), 2), 5000), d, b->>'source', 'Leave year record created from the leave policy')
  returning id into v_id;
  return v_id;
end $$;

-- Every rule for a new or moved request, in one place. Raises on the first problem; otherwise returns what to save.
create function public.leave_check(_tenant uuid, _employee uuid, _type text, _from date, _to date, _first text, _last text, _except uuid, _hr boolean,
  out o_hours numeric, out o_days numeric, out o_day_hours jsonb, out o_period uuid, out o_birthday date)
language plpgsql security definer set search_path = public as $$
declare
  v_first text := coalesce(_first, 'full'); v_last text := coalesce(_last, 'full'); v_missing integer; v_bad integer; v_ends integer;
  pol public.tenant_leave_policies; v_holiday boolean := _type in ('annual', 'birthday'); v_dob date; bd date; lo date; hi date; y integer; v_taken numeric;
begin
  if _from is null or _to is null or _to < _from or _to - _from > 366 or (v_holiday and _to - _from > 92) then
    raise exception 'LEAVE_BAD_DATES: choose a first and last day, with the last day on or after the first' using errcode = 'P0001';
  end if;
  if v_first not in ('full', 'am', 'pm') or v_last not in ('full', 'am', 'pm')
     or (_from = _to and v_first <> v_last) or (_from < _to and (v_first = 'am' or v_last = 'pm')) then
    raise exception 'LEAVE_BAD_PART: one day can be a full day, a morning or an afternoon; several days can start with an afternoon and end with a morning' using errcode = 'P0001';
  end if;
  select * into pol from public.tenant_leave_policies where tenant_id = _tenant;
  if (v_first <> 'full' or v_last <> 'full') and not coalesce(pol.half_days, true) then
    raise exception 'LEAVE_HALF_DAYS_OFF: half days are switched off in this business''s leave policy' using errcode = 'P0001';
  end if;
  if v_holiday and not exists (select 1 from public.tenant_calendar_settings c where c.tenant_id = _tenant and c.holiday_region = 'england-and-wales'
    and c.holidays_from is not null and c.holidays_to is not null
    and _from >= make_date(extract(year from c.holidays_from)::int, 1, 1) and _to <= make_date(extract(year from c.holidays_to)::int, 12, 31)) then
    raise exception 'LEAVE_HOLIDAY_COVERAGE: import the official England and Wales bank holidays covering these dates before requesting leave' using errcode = 'P0001';
  end if;
  select coalesce(sum(z.hours), 0), coalesce(sum(z.d) filter (where z.hours > 0), 0), count(*) filter (where not z.has_pattern),
         count(*) filter (where z.part <> 'full' and z.day_hours <= 0), count(*) filter (where z.day in (_from, _to) and z.day_hours <= 0),
         coalesce(jsonb_agg(jsonb_build_object('date', z.day, 'hours', z.hours, 'part', z.part) order by z.day) filter (where z.hours > 0), '[]'::jsonb)
    into o_hours, o_days, v_missing, v_bad, v_ends, o_day_hours
  from (select x.day, x.has_pattern, x.hours as day_hours, pt.part,
               case when pt.part = 'full' then x.hours else round(x.hours / 2, 2) end as hours, case when pt.part = 'full' then 1 else 0.5 end as d
        from public.leave_day_hours(_tenant, _employee, _from, _to) x
        cross join lateral (select public.leave_part_on(_from, _to, v_first, v_last, x.day) as part) pt) z;
  if v_missing > 0 then
    raise exception 'LEAVE_NO_PATTERN: working hours are not set for some of those dates' using errcode = 'P0001';
  end if;
  if v_bad > 0 then
    raise exception 'LEAVE_PART_NOT_WORKING: a half day has to fall on a working day that is not a closure day' using errcode = 'P0001';
  end if;
  if o_hours <= 0 then
    raise exception 'LEAVE_NO_WORKING_HOURS: there are no working days on those dates' using errcode = 'P0001';
  end if;
  if v_holiday and v_ends > 0 then
    raise exception 'LEAVE_NOT_WORKING_DAY: the first and last day must be working days, not a weekend, bank holiday or closure day' using errcode = 'P0001';
  end if;
  -- Two records may share a date only as that morning against that afternoon.
  if exists (
    select 1 from public.leave_requests r
    cross join lateral generate_series(greatest(r.starts_on, _from)::timestamp, least(r.ends_on, _to)::timestamp, interval '1 day') d
    where r.tenant_id = _tenant and r.employee_id = _employee and r.status in ('pending', 'approved') and r.starts_on <= _to and r.ends_on >= _from
      and r.id is distinct from _except
      and (public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) = 'full'
           or public.leave_part_on(_from, _to, v_first, v_last, d::date) = 'full'
           or public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) = public.leave_part_on(_from, _to, v_first, v_last, d::date))) then
    raise exception 'LEAVE_OVERLAP: leave is already requested or booked on some of those dates' using errcode = 'P0001';
  end if;
  o_period := public.leave_period_for(_tenant, _employee, _from, _to, _type = 'annual');
  if _type = 'annual' then
    perform public.leave_annual_guard(_tenant, _employee, _from, _to, o_days, _except);
  elsif _type = 'birthday' then
    if not coalesce(pol.birthday_leave, false) then
      raise exception 'LEAVE_BIRTHDAY_OFF: birthday leave is not part of this business''s leave policy' using errcode = 'P0001';
    end if;
    select date_of_birth into v_dob from public.employee_leave_facts where tenant_id = _tenant and employee_id = _employee;
    if v_dob is null then
      raise exception 'LEAVE_BIRTHDAY_UNKNOWN: birthday leave cannot be checked because this person''s record is incomplete; an Owner/Admin needs to complete it' using errcode = 'P0001';
    end if;
    if o_days > 1 then
      raise exception 'LEAVE_BIRTHDAY_ONE_DAY: birthday leave is one day at most' using errcode = 'P0001';
    end if;
    if extract(isodow from _from) > 5 or extract(isodow from _to) > 5 then
      raise exception 'LEAVE_BIRTHDAY_WINDOW: birthday leave is taken on a Monday to Friday' using errcode = 'P0001';
    end if;
    for y in extract(year from _from)::int - 1 .. extract(year from _from)::int + 1 loop
      -- 29 February has no date in other years: that is a case for an Owner/Admin, never a guess.
      continue when extract(month from v_dob) = 2 and extract(day from v_dob) = 29 and not (y % 4 = 0 and (y % 100 <> 0 or y % 400 = 0));
      bd := make_date(y, extract(month from v_dob)::int, extract(day from v_dob)::int);
      if extract(isodow from bd) <= 5 then
        lo := bd; hi := bd;
        if _hr then lo := date_trunc('week', bd)::date - 7; hi := date_trunc('week', bd)::date + 11; end if;
      else
        lo := date_trunc('week', bd)::date; hi := lo + 11;
      end if;
      if _from >= lo and _to <= hi then o_birthday := bd; exit; end if;
    end loop;
    if o_birthday is null then
      raise exception 'LEAVE_BIRTHDAY_WINDOW: birthday leave is for the birthday itself or, when it falls at a weekend, a Monday to Friday in the week before or after' using errcode = 'P0001';
    end if;
    select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) into v_taken from public.leave_requests r
    where r.tenant_id = _tenant and r.employee_id = _employee and r.leave_type = 'birthday' and r.birthday_on = o_birthday
      and r.status in ('pending', 'approved') and r.id is distinct from _except;
    if v_taken + o_days > 1 then
      raise exception 'LEAVE_BIRTHDAY_TAKEN: birthday leave for that birthday has already been requested or taken' using errcode = 'P0001';
    end if;
  end if;
end $$;

revoke execute on function public.leave_year_bounds(uuid, date), public.leave_week(uuid, uuid, date), public.leave_base(uuid, uuid, date, date),
  public.leave_service(uuid, uuid, date), public.leave_request_days(numeric, jsonb), public.leave_entitlement(uuid, uuid, date, date),
  public.leave_annual_guard(uuid, uuid, date, date, numeric, uuid), public.leave_period_for(uuid, uuid, date, date, boolean),
  public.leave_check(uuid, uuid, text, date, date, text, text, uuid, boolean) from public, anon, authenticated;

-- ============ 4. Sickness: recorded by a line manager or an Owner/Admin, never by the person ============
create or replace function public.record_sickness(_tenant uuid, _employee uuid, _from date, _to date, _request uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_active boolean; v_id uuid; v_emp uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: sickness recording is not available to you in this business' using errcode = 'P0001';
  end if;
  if coalesce(public.hr_self(_tenant, _employee), false) then
    raise exception 'SICKNESS_MANAGER_ONLY: tell your line manager you are unwell; they record sickness for you' using errcode = 'P0001';
  end if;
  if not (coalesce(public.hr_admin(_tenant), false) or coalesce(public.line_manager_of(_tenant, _employee, 'leave'), false)) then
    raise exception 'NOT_AUTHORISED: sickness can be recorded only by the person''s line manager or an Owner/Admin' using errcode = 'P0001';
  end if;
  select e.active into v_active from public.employees e where e.tenant_id = _tenant and e.id = _employee;
  if not found then
    raise exception 'NOT_AUTHORISED: that person does not belong to this business' using errcode = 'P0001';
  end if;
  if not coalesce(v_active, false) then
    raise exception 'SICKNESS_INACTIVE: sickness cannot be recorded for an inactive person' using errcode = 'P0001';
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
  values (_tenant, _employee, _from, _to, _request, auth.uid(), false) returning id into v_id;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, actor_name, by_self)
  values (_tenant, v_id, _employee, 'recorded', _from, _to, public.sickness_actor_name(_tenant), false);
  return v_id;
end $$;

-- An Owner/Admin, or the current line manager for a record they made themselves.
create function public.sickness_can_manage(_tenant uuid, _absence uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and exists (
    select 1 from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant
      and not public.hr_self(_tenant, a.employee_id)
      and (public.hr_admin(_tenant) or (a.recorded_by = auth.uid() and public.line_manager_of(_tenant, a.employee_id, 'leave')))), false)
$$;
revoke execute on function public.sickness_can_manage(uuid, uuid) from public, anon, authenticated;

create or replace function public.change_sickness(_tenant uuid, _absence uuid, _from date, _to date, _version integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; s public.sickness_absences;
begin
  select a.employee_id into v_emp from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant;
  if v_emp is not null and coalesce(public.hr_self(_tenant, v_emp), false) then
    raise exception 'SICKNESS_MANAGER_ONLY: ask your line manager to correct your sickness record' using errcode = 'P0001';
  end if;
  if not public.sickness_can_manage(_tenant, _absence) then
    raise exception 'NOT_AUTHORISED: sickness can be changed only by an Owner/Admin or the line manager who recorded it' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into s from public.sickness_absences where id = _absence for update;
  if s.status = 'cancelled' then raise exception 'SICKNESS_CANCELLED: that sickness record has been cancelled' using errcode = 'P0001'; end if;
  if s.starts_on = _from and s.ends_on = _to then return; end if;
  if s.version <> _version then raise exception 'STALE_RECORD: this sickness record has changed' using errcode = 'P0001'; end if;
  perform public.sickness_check(_tenant, v_emp, _from, _to, _absence);
  update public.sickness_absences set starts_on = _from, ends_on = _to, version = version + 1, updated_at = now() where id = _absence;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, previous_starts_on, previous_ends_on, actor_name, by_self)
  values (_tenant, _absence, v_emp, 'changed', _from, _to, s.starts_on, s.ends_on, public.sickness_actor_name(_tenant), false);
end $$;

create or replace function public.cancel_sickness(_tenant uuid, _absence uuid, _version integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; s public.sickness_absences;
begin
  select a.employee_id into v_emp from public.sickness_absences a where a.id = _absence and a.tenant_id = _tenant;
  if v_emp is not null and coalesce(public.hr_self(_tenant, v_emp), false) then
    raise exception 'SICKNESS_MANAGER_ONLY: ask your line manager to correct your sickness record' using errcode = 'P0001';
  end if;
  if not public.sickness_can_manage(_tenant, _absence) then
    raise exception 'NOT_AUTHORISED: sickness can be cancelled only by an Owner/Admin or the line manager who recorded it' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into s from public.sickness_absences where id = _absence for update;
  if s.status = 'cancelled' then return; end if;
  if s.version <> _version then raise exception 'STALE_RECORD: this sickness record has changed' using errcode = 'P0001'; end if;
  update public.sickness_absences set status = 'cancelled', version = version + 1, updated_at = now() where id = _absence;
  insert into public.sickness_absence_events (tenant_id, absence_id, employee_id, action, starts_on, ends_on, actor_name, by_self)
  values (_tenant, _absence, v_emp, 'cancelled', s.starts_on, s.ends_on, public.sickness_actor_name(_tenant), false);
end $$;

-- ============ 5. Requesting, recording on someone's behalf, moving and deciding ============
create function public.leave_book(_tenant uuid, _employee uuid, _type text, _from date, _to date, _first text, _last text, _note text, _request uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid; v_self boolean; v_admin boolean; c record; v_id uuid; v_emp uuid; v_status text;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  v_me := public.flag_me(_tenant);
  v_self := v_me is not null and _employee is not distinct from v_me;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  if _employee is null or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee and e.active) then
    raise exception 'HR_NOT_LINKED: that is not an active person record in this business' using errcode = 'P0001';
  end if;
  if v_self then
    if _type = 'sick' then
      raise exception 'SICKNESS_MANAGER_ONLY: tell your line manager you are unwell; they record sickness for you' using errcode = 'P0001';
    end if;
    if _type is null or _type not in ('annual', 'birthday') then
      raise exception 'LEAVE_TYPE_MANAGER_ONLY: you can request annual leave or birthday leave; speak to your line manager about any other leave' using errcode = 'P0001';
    end if;
  elsif not (v_admin or coalesce(public.line_manager_of(_tenant, _employee, 'leave'), false)) then
    raise exception 'NOT_AUTHORISED: you can record leave only for people you line manage' using errcode = 'P0001';
  elsif _type is null or _type not in ('annual', 'sick', 'parental', 'bereavement', 'emergency', 'carers', 'civil_public_duties', 'birthday', 'enhanced', 'sabbatical') then
    raise exception 'LEAVE_BAD_TYPE: choose a type of leave' using errcode = 'P0001';
  end if;
  if _request is null then
    raise exception 'LEAVE_BAD_REQUEST: the request could not be identified; try again' using errcode = 'P0001';
  end if;
  if _type = 'sick' then
    if coalesce(_first, 'full') <> 'full' or coalesce(_last, 'full') <> 'full' then
      raise exception 'LEAVE_BAD_PART: sickness is recorded in full days' using errcode = 'P0001';
    end if;
    return jsonb_build_object('id', public.record_sickness(_tenant, _employee, _from, _to, _request), 'kind', 'sickness', 'status', 'recorded');
  end if;
  perform public.hr_leave_lock(_employee);
  select r.id, r.employee_id, r.status into v_id, v_emp, v_status from public.leave_requests r where r.tenant_id = _tenant and r.client_request_id = _request;
  if found then
    if v_emp = _employee then return jsonb_build_object('id', v_id, 'kind', 'leave', 'status', v_status); end if;
    raise exception 'LEAVE_BAD_REQUEST: that request was already used for someone else' using errcode = 'P0001';
  end if;
  select * into c from public.leave_check(_tenant, _employee, _type, _from, _to, _first, _last, null, not v_self and v_admin);
  insert into public.leave_requests (tenant_id, employee_id, period_id, starts_on, ends_on, hours, day_hours, note, requested_by, first_part, last_part,
    leave_type, days, on_behalf, birthday_on, client_request_id, status, decided_by, decided_at)
  values (_tenant, _employee, c.o_period, _from, _to, c.o_hours, c.o_day_hours,
    case when v_self then left(btrim(coalesce(_note, '')), 1000) else '' end, auth.uid(), coalesce(_first, 'full'), coalesce(_last, 'full'),
    _type, c.o_days, not v_self, c.o_birthday, _request, case when v_self then 'pending' else 'approved' end,
    case when v_self then null else auth.uid() end, case when v_self then null else now() end)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'kind', 'leave', 'status', case when v_self then 'pending' else 'approved' end, 'days', c.o_days);
end $$;

-- The earlier request call keeps working for an app that has not been updated: it is an annual leave request under the same rules.
create or replace function public.request_leave(_tenant uuid, _from date, _to date, _note text default '', _first_part text default 'full', _last_part text default 'full') returns uuid
language plpgsql security definer set search_path = public as $$
begin
  return (public.leave_book(_tenant, public.flag_me(_tenant), 'annual', _from, _to, _first_part, _last_part, _note, gen_random_uuid())->>'id')::uuid;
end $$;

-- Moving your own future annual or birthday leave. Booked leave goes back for a new decision: nothing approved changes silently.
create function public.leave_move(_tenant uuid, _request uuid, _from date, _to date, _first text, _last text, _version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; r public.leave_requests; c record; v_today date := public.starter_today(_tenant);
begin
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if v_emp is null or not coalesce(public.hr_self(_tenant, v_emp), false) then
    raise exception 'NOT_AUTHORISED: only the person the leave belongs to can move it' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status not in ('pending', 'approved') or r.leave_type not in ('annual', 'birthday') or r.on_behalf or r.starts_on <= v_today or _from is null or _from <= v_today then
    raise exception 'LEAVE_NOT_MOVABLE: only your own future annual or birthday leave that is pending or booked can be moved, and only to future dates' using errcode = 'P0001';
  end if;
  if r.starts_on = _from and r.ends_on = _to and r.first_part = coalesce(_first, 'full') and r.last_part = coalesce(_last, 'full') then
    return jsonb_build_object('id', r.id, 'status', r.status, 'days', public.leave_request_days(r.days, r.day_hours));
  end if;
  select * into c from public.leave_check(_tenant, v_emp, r.leave_type, _from, _to, _first, _last, r.id, false);
  update public.leave_requests set starts_on = _from, ends_on = _to, first_part = coalesce(_first, 'full'), last_part = coalesce(_last, 'full'),
    hours = c.o_hours, days = c.o_days, day_hours = c.o_day_hours, period_id = c.o_period, birthday_on = c.o_birthday,
    status = 'pending', decided_by = null, decided_at = null, requested_at = now(),
    decision_note = case when r.status = 'approved' then left('Moved by the person from ' || to_char(r.starts_on, 'DD/MM/YYYY') || case when r.ends_on <> r.starts_on then ' to ' || to_char(r.ends_on, 'DD/MM/YYYY') else '' end || '; it needs a new decision.', 1000) else '' end
  where id = _request;
  return jsonb_build_object('id', r.id, 'status', 'pending', 'days', c.o_days, 'was', r.status);
end $$;

create or replace function public.decide_leave(_tenant uuid, _request uuid, _approve boolean, _note text, _version integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_admin boolean; r public.leave_requests; v_taken numeric;
begin
  v_admin := public.hr_admin(_tenant);
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if not v_admin and (v_emp is null or not public.line_manager_of(_tenant, v_emp, 'leave')) then
    raise exception 'NOT_AUTHORISED: you cannot decide this leave' using errcode = 'P0001';
  end if;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  if exists (select 1 from public.employees e where e.id = v_emp and e.user_id = auth.uid()) then
    raise exception 'LEAVE_SELF_DECISION: you cannot decide your own leave; your line manager or another Owner/Admin must' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'LEAVE_NOT_PENDING: this request has already been dealt with' using errcode = 'P0001'; end if;
  if _approve is null then raise exception 'LEAVE_BAD_DATES: choose approve or decline' using errcode = 'P0001'; end if;
  if not _approve and length(btrim(coalesce(_note, ''))) = 0 then
    raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001';
  end if;
  if _approve and r.leave_type = 'annual' then
    -- The request is already counted as pending, so nothing more is added here.
    perform public.leave_annual_guard(_tenant, v_emp, r.starts_on, r.ends_on, 0, null);
  elsif _approve and r.leave_type = 'birthday' then
    select coalesce(sum(public.leave_request_days(x.days, x.day_hours)), 0) into v_taken from public.leave_requests x
    where x.tenant_id = _tenant and x.employee_id = v_emp and x.leave_type = 'birthday' and x.birthday_on is not distinct from r.birthday_on and x.status in ('pending', 'approved');
    if v_taken > 1 then
      raise exception 'LEAVE_BIRTHDAY_TAKEN: birthday leave for that birthday has already been requested or taken' using errcode = 'P0001';
    end if;
  end if;
  update public.leave_requests set status = case when _approve then 'approved' else 'declined' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(coalesce(_note, '')), 1000) where id = _request;
end $$;

-- Booked leave is cancelled by an Owner/Admin, or by the current line manager for leave they recorded themselves.
create or replace function public.cancel_leave(_tenant uuid, _request uuid, _note text, _version integer) returns void
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; r public.leave_requests;
begin
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if not public.hr_admin(_tenant) and not coalesce((select x.on_behalf and x.decided_by = auth.uid() and public.line_manager_of(_tenant, x.employee_id, 'leave')
      and not public.hr_self(_tenant, x.employee_id) from public.leave_requests x where x.id = _request and x.tenant_id = _tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin, or the line manager who recorded it, can cancel booked leave' using errcode = 'P0001';
  end if;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'approved' then raise exception 'LEAVE_NOT_APPROVED: only booked leave can be cancelled' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(_note, ''))) = 0 then raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001'; end if;
  update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(_note), 1000) where id = _request;
end $$;

-- A leave year record in hours keeps its hours rule; one in days is checked in days by the functions above.
create or replace function public.guard_leave_period() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_used numeric;
begin
  perform public.hr_leave_lock(new.employee_id);
  if exists (select 1 from public.leave_periods p where p.tenant_id = new.tenant_id and p.employee_id = new.employee_id
             and p.id <> new.id and p.starts_on <= new.ends_on and p.ends_on >= new.starts_on) then
    raise exception 'LEAVE_PERIOD_OVERLAP: this person already has a leave period covering some of those dates' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    if exists (select 1 from public.leave_requests r where r.period_id = new.id and r.status in ('pending', 'approved') and r.leave_type = 'annual'
               and (r.starts_on < new.starts_on or r.ends_on > new.ends_on)) then
      raise exception 'LEAVE_PERIOD_IN_USE: leave already requested or booked falls outside those dates' using errcode = 'P0001';
    end if;
    if new.entitlement_days is null and new.days_source is null then
      select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = new.id and r.status in ('pending', 'approved') and r.leave_type = 'annual';
      if v_used > new.entitlement_hours then
        raise exception 'LEAVE_PERIOD_IN_USE: % hours are already booked or pending in this period', v_used using errcode = 'P0001';
      end if;
    else
      select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) into v_used from public.leave_requests r
      where r.tenant_id = new.tenant_id and r.employee_id = new.employee_id and r.status in ('pending', 'approved') and r.leave_type = 'annual' and r.starts_on between new.starts_on and new.ends_on;
      if new.entitlement_days is not null and v_used > new.entitlement_days + public.leave_service(new.tenant_id, new.employee_id, new.ends_on) then
        raise exception 'LEAVE_PERIOD_IN_USE: % days are already booked or pending in this leave year', v_used using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end $$;

-- ============ 6. What each person may read ============
-- One person's leave year: for the person themselves and Owner/Admins only. Never returns a date of birth.
create function public.leave_overview(_tenant uuid, _employee uuid, _on date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_today date := public.starter_today(_tenant); v_on date; ent jsonb; v_ys date; v_ye date; pol public.tenant_leave_policies;
  v_dob date; v_wins jsonb := '[]'::jsonb; bd date; lo date; hi date; y integer; v_mgr jsonb; v_user uuid; v_admins integer;
begin
  if auth.uid() is null or not coalesce(public.hr_can_view(_tenant, _employee), false) then
    raise exception 'NOT_AUTHORISED: leave is private to the person and Owner/Admins' using errcode = 'P0001';
  end if;
  v_on := coalesce(_on, v_today);
  ent := public.leave_entitlement(_tenant, _employee, v_on, v_today);
  v_ys := (ent->>'starts_on')::date; v_ye := (ent->>'ends_on')::date;
  select * into pol from public.tenant_leave_policies where tenant_id = _tenant;
  select f.date_of_birth into v_dob from public.employee_leave_facts f where f.tenant_id = _tenant and f.employee_id = _employee;
  if coalesce(pol.birthday_leave, false) and v_dob is not null then
    for y in extract(year from v_ys)::int - 1 .. extract(year from v_ye)::int + 1 loop
      continue when extract(month from v_dob) = 2 and extract(day from v_dob) = 29 and not (y % 4 = 0 and (y % 100 <> 0 or y % 400 = 0));
      bd := make_date(y, extract(month from v_dob)::int, extract(day from v_dob)::int);
      if extract(isodow from bd) <= 5 then lo := bd; hi := bd; else lo := date_trunc('week', bd)::date; hi := lo + 11; end if;
      if hi >= v_ys - 14 and lo <= v_ye + 14 then
        v_wins := v_wins || jsonb_build_object('from', lo, 'to', hi, 'taken', (select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) from public.leave_requests r
          where r.tenant_id = _tenant and r.employee_id = _employee and r.leave_type = 'birthday' and r.birthday_on = bd and r.status in ('pending', 'approved')));
      end if;
    end loop;
  end if;
  select e.user_id into v_user from public.employees e where e.tenant_id = _tenant and e.id = _employee;
  select jsonb_build_object('name', m.full_name, 'can_decide', lm.approve_leave and m.active and m.user_id is not null) into v_mgr
  from public.line_managers lm join public.employees m on m.tenant_id = lm.tenant_id and m.id = lm.manager_employee_id
  where lm.tenant_id = _tenant and lm.employee_id = _employee and lm.manager_employee_id <> lm.employee_id;
  select count(*) into v_admins from public.tenant_memberships tm where tm.tenant_id = _tenant and tm.role = 'owner_admin' and tm.status = 'active' and tm.user_id is distinct from v_user;
  return jsonb_build_object('today', v_today, 'entitlement', ent,
    'approved', (select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = _employee
       and r.leave_type = 'annual' and r.status = 'approved' and r.starts_on between v_ys and v_ye),
    'pending', (select coalesce(sum(public.leave_request_days(r.days, r.day_hours)), 0) from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = _employee
       and r.leave_type = 'annual' and r.status = 'pending' and r.starts_on between v_ys and v_ye),
    'legacy_requests', (select count(*) from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = _employee and r.days is null),
    'birthday', jsonb_build_object('enabled', coalesce(pol.birthday_leave, false), 'recorded', v_dob is not null, 'windows', v_wins),
    'manager', v_mgr, 'other_admins', v_admins, 'policy_saved', pol.tenant_id is not null, 'half_days', coalesce(pol.half_days, true));
end $$;

-- The people a line manager or Owner/Admin may record leave for, and what they have recorded recently. Nothing about anyone else.
create function public.leave_reports(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_me uuid; v_admin boolean; v_today date := public.starter_today(_tenant);
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  v_me := public.flag_me(_tenant); v_admin := coalesce(public.hr_admin(_tenant), false);
  return jsonb_build_object('admin', v_admin,
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name) order by lower(e.full_name), e.id)
      from public.employees e where e.tenant_id = _tenant and e.active and e.id is distinct from v_me
        and (v_admin or public.line_manager_of(_tenant, e.id, 'leave'))), '[]'::jsonb),
    'records', coalesce((select jsonb_agg(x.item order by x.starts_on desc, x.id) from (
      select r.id, r.starts_on, jsonb_build_object('id', r.id, 'kind', 'leave', 'employee_id', r.employee_id, 'type', r.leave_type, 'starts_on', r.starts_on, 'ends_on', r.ends_on,
        'first_part', r.first_part, 'last_part', r.last_part, 'days', public.leave_request_days(r.days, r.day_hours), 'status', r.status, 'version', r.version) as item
      from public.leave_requests r join public.employees e on e.tenant_id = r.tenant_id and e.id = r.employee_id
      where r.tenant_id = _tenant and r.on_behalf and r.ends_on >= v_today - 90 and e.active and r.employee_id is distinct from v_me
        and (v_admin or (r.decided_by = auth.uid() and public.line_manager_of(_tenant, r.employee_id, 'leave')))
      union all
      select s.id, s.starts_on, jsonb_build_object('id', s.id, 'kind', 'sickness', 'employee_id', s.employee_id, 'type', 'sick', 'starts_on', s.starts_on, 'ends_on', s.ends_on,
        'first_part', 'full', 'last_part', 'full', 'days', null, 'status', s.status, 'version', s.version)
      from public.sickness_absences s join public.employees e on e.tenant_id = s.tenant_id and e.id = s.employee_id
      where s.tenant_id = _tenant and s.ends_on >= v_today - 90 and e.active and s.employee_id is distinct from v_me
        and (v_admin or (s.recorded_by = auth.uid() and public.line_manager_of(_tenant, s.employee_id, 'leave')))) x), '[]'::jsonb));
end $$;

-- The shared calendar. Every active member sees every active colleague, but only whether they are away: one answer for every kind of
-- absence, sickness included. No type, note, record id or pending request ever leaves the database through this function.
create function public.company_availability(_tenant uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: the availability calendar is not available to you in this business' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 62 then
    raise exception 'BAD_RANGE: choose up to nine weeks' using errcode = 'P0001';
  end if;
  with people as (
    select e.id, e.full_name from public.employees e where e.tenant_id = _tenant and e.active
  ), grid as (
    select p.id, h.day, h.hours from people p cross join lateral public.leave_day_hours(_tenant, p.id, _from, _to) h
  ), closed as (
    select d::date as day, min(c.name) as name, bool_or(c.kind = 'bank_holiday') as bank
    from public.calendar_closures c cross join lateral generate_series(greatest(c.starts_on, _from)::timestamp, least(c.ends_on, _to)::timestamp, interval '1 day') d
    where c.tenant_id = _tenant and c.starts_on <= _to and c.ends_on >= _from group by d::date
  ), spans as (
    select r.employee_id as emp, d::date as day, public.leave_part_on(r.starts_on, r.ends_on, r.first_part, r.last_part, d::date) as pt
    from public.leave_requests r cross join lateral generate_series(greatest(r.starts_on, _from)::timestamp, least(r.ends_on, _to)::timestamp, interval '1 day') d
    where r.tenant_id = _tenant and r.status = 'approved' and r.starts_on <= _to and r.ends_on >= _from
    union all
    select s.employee_id, d::date, 'full'
    from public.sickness_absences s cross join lateral generate_series(greatest(s.starts_on, _from)::timestamp, least(s.ends_on, _to)::timestamp, interval '1 day') d
    where s.tenant_id = _tenant and s.status = 'recorded' and s.starts_on <= _to and s.ends_on >= _from
  ), away as (
    select sp.emp, sp.day, case when bool_or(sp.pt = 'full') or (bool_or(sp.pt = 'am') and bool_or(sp.pt = 'pm')) then 'full' else min(sp.pt) end as pt
    from spans sp group by sp.emp, sp.day
  ), cells as (
    select g.id, g.day, case when g.hours <= 0 then 'off' else 'away' end as state, case when g.hours <= 0 then 'full' else a.pt end as pt
    from grid g left join away a on a.emp = g.id and a.day = g.day
    where not exists (select 1 from closed c where c.day = g.day) and (g.hours <= 0 or a.emp is not null)
  ), cover as (
    select g.day, count(*) filter (where g.hours > 0) as due,
           coalesce(sum(case when g.hours > 0 and a.pt = 'full' then 1 when g.hours > 0 and a.pt in ('am', 'pm') then 0.5 else 0 end), 0) as away
    from grid g left join away a on a.emp = g.id and a.day = g.day
    where not exists (select 1 from closed c where c.day = g.day) group by g.day
  )
  select jsonb_build_object(
    'me', public.flag_me(_tenant),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name) order by lower(p.full_name), p.id) from people p), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('employee_id', c.id, 'day', c.day, 'state', c.state, 'part', c.pt) order by c.id, c.day) from cells c), '[]'::jsonb),
    'closures', coalesce((select jsonb_agg(jsonb_build_object('day', c.day, 'name', c.name, 'bank', c.bank) order by c.day) from closed c), '[]'::jsonb),
    'cover', coalesce((select jsonb_agg(jsonb_build_object('day', c.day, 'due', c.due, 'away', c.away) order by c.day) from cover c), '[]'::jsonb)) into v;
  return v;
end $$;

-- ============ 7. Owner/Admin: private facts, a leave year's days, the enforced settings ============
create function public.leave_facts(_tenant uuid, _employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f public.employee_leave_facts;
begin
  if not public.hr_admin(_tenant) or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can see these details' using errcode = 'P0001';
  end if;
  select * into f from public.employee_leave_facts where tenant_id = _tenant and employee_id = _employee;
  return jsonb_build_object('date_of_birth', f.date_of_birth, 'service_start', f.service_start, 'version', coalesce(f.version, 0));
end $$;

create function public.set_leave_facts(_tenant uuid, _employee uuid, _date_of_birth date, _service_start date, _version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare f public.employee_leave_facts; v integer; v_today date := public.starter_today(_tenant);
begin
  if not public.hr_admin(_tenant) or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can set these details' using errcode = 'P0001';
  end if;
  if (_date_of_birth is not null and (_date_of_birth > v_today - interval '14 years' or _date_of_birth < v_today - interval '100 years'))
     or (_service_start is not null and (_service_start > v_today + 366 or _service_start < date '1950-01-01')) then
    raise exception 'LEAVE_FACTS_INVALID: check the date of birth and the service start date' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(_employee);
  select * into f from public.employee_leave_facts where tenant_id = _tenant and employee_id = _employee for update;
  if coalesce(f.version, 0) <> coalesce(_version, 0) then
    raise exception 'STALE_RECORD: these details have changed' using errcode = 'P0001';
  end if;
  if f.tenant_id is null then
    insert into public.employee_leave_facts (tenant_id, employee_id, date_of_birth, service_start) values (_tenant, _employee, _date_of_birth, _service_start) returning version into v;
  else
    update public.employee_leave_facts set date_of_birth = _date_of_birth, service_start = _service_start where tenant_id = _tenant and employee_id = _employee returning version into v;
  end if;
  return v;
end $$;

-- Confirms or corrects one leave year's entitlement in days. It never goes below what is already booked or pending.
create function public.set_leave_year(_tenant uuid, _employee uuid, _on date, _days numeric, _note text, _version integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare per public.leave_periods; v_id uuid; w numeric[]; dh numeric;
begin
  if not public.hr_admin(_tenant) or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can set a leave year''s entitlement' using errcode = 'P0001';
  end if;
  if _on is null or _days is null or _days < 0 or _days > 60 or _days * 2 <> trunc(_days * 2) or length(btrim(coalesce(_note, ''))) not between 1 and 1000 then
    raise exception 'LEAVE_ALLOWANCE_INVALID: give 0 to 60 days in whole or half days and say where the figure comes from' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(_employee);
  select * into per from public.leave_periods x where x.tenant_id = _tenant and x.employee_id = _employee and x.starts_on <= _on and x.ends_on >= _on order by x.starts_on limit 1 for update;
  if not found then
    if coalesce(_version, 0) <> 0 then raise exception 'STALE_RECORD: this leave year has changed' using errcode = 'P0001'; end if;
    v_id := public.leave_period_for(_tenant, _employee, _on, _on, false);
    select * into per from public.leave_periods where id = v_id for update;
  elsif per.version <> coalesce(_version, 0) then
    raise exception 'STALE_RECORD: this leave year has changed' using errcode = 'P0001';
  end if;
  w := coalesce(public.leave_week(_tenant, _employee, per.starts_on), public.leave_week(_tenant, _employee, per.ends_on));
  select max(h) into dh from unnest(w) h;
  update public.leave_periods set entitlement_days = _days, days_source = 'hr', note = left(btrim(_note), 1000),
    entitlement_hours = case when per.entitlement_days is null and per.days_source is null then per.entitlement_hours else least(round(_days * coalesce(dh, 0), 2), 5000) end
  where id = per.id;
  return per.id;
end $$;

create or replace function public.leave_policy(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.tenant_leave_policies;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: leave is not available to you in this business' using errcode = 'P0001';
  end if;
  select * into p from public.tenant_leave_policies where tenant_id = _tenant;
  return jsonb_build_object('full_time_days', coalesce(p.full_time_days, 25), 'year_start_month', coalesce(p.year_start_month, 1),
    'half_days', coalesce(p.half_days, true), 'version', coalesce(p.version, 0), 'saved', p.tenant_id is not null,
    'service_step_years', coalesce(p.service_step_years, 0), 'service_extra_days', coalesce(p.service_extra_days, 0),
    'service_max_days', coalesce(p.service_max_days, 0), 'birthday_leave', coalesce(p.birthday_leave, false));
end $$;

create function public.set_leave_rules(_tenant uuid, _days numeric, _year_start_month integer, _half_days boolean, _service_step_years integer,
  _service_extra_days numeric, _service_max_days numeric, _birthday_leave boolean, _version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the leave policy' using errcode = 'P0001';
  end if;
  if _service_step_years is null or _service_step_years not between 0 and 50 or _service_extra_days is null or _service_extra_days < 0 or _service_extra_days > 5
     or _service_extra_days * 2 <> trunc(_service_extra_days * 2) or _service_max_days is null or _service_max_days < 0 or _service_max_days > 60
     or _service_max_days * 2 <> trunc(_service_max_days * 2) or _birthday_leave is null
     or ((_service_step_years > 0) <> (_service_extra_days > 0)) or (_service_step_years > 0 and _service_max_days < _days) then
    raise exception 'LEAVE_POLICY_INVALID: check the long-service rule: years of service, extra days and a maximum no lower than the standard allowance' using errcode = 'P0001';
  end if;
  -- The existing function checks the role, the first three settings and the version, takes the lock and writes the audit entry.
  v := public.set_leave_policy(_tenant, _days, _year_start_month, _half_days, _version);
  update public.tenant_leave_policies set service_step_years = _service_step_years, service_extra_days = _service_extra_days,
    service_max_days = _service_max_days, birthday_leave = _birthday_leave where tenant_id = _tenant
    and (service_step_years, service_extra_days, service_max_days, birthday_leave) is distinct from (_service_step_years::smallint, _service_extra_days, _service_max_days, _birthday_leave)
  returning version into v;
  return coalesce(v, (select version from public.tenant_leave_policies where tenant_id = _tenant));
end $$;

-- ============ 8. The private going-on-leave checklist ============
create function public.save_leave_checklist(_tenant uuid, _request uuid, _items jsonb, _handover_to text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.leave_requests; v_items jsonb;
begin
  select * into r from public.leave_requests where id = _request and tenant_id = _tenant;
  if r.id is null or not coalesce(public.hr_self(_tenant, r.employee_id), false) then
    raise exception 'NOT_AUTHORISED: a leave checklist belongs to the person taking the leave' using errcode = 'P0001';
  end if;
  if r.leave_type not in ('annual', 'birthday') or r.status not in ('pending', 'approved') then
    raise exception 'LEAVE_CHECKLIST_NOT_AVAILABLE: the checklist is for planned annual or birthday leave that is pending or booked' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_object_agg(k, true), '{}'::jsonb) into v_items
  from unnest(array['client', 'out_of_office', 'handover', 'inbox', 'todo', 'passport', 'packing']) k
  where jsonb_typeof(_items) = 'object' and _items->k = 'true'::jsonb;
  insert into public.leave_checklists (tenant_id, request_id, employee_id, items, handover_to)
  values (_tenant, _request, r.employee_id, v_items, left(btrim(coalesce(_handover_to, '')), 120))
  on conflict (tenant_id, request_id) do update set items = excluded.items, handover_to = excluded.handover_to;
end $$;

-- ============ 9. The written policy ============
create function public.save_leave_policy_doc(_tenant uuid, _title text, _body text, _version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.leave_policy_documents; rel public.leave_policy_documents; v public.leave_policy_documents;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can edit the leave policy' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(_title, ''))) not between 1 and 200 or length(coalesce(_body, '')) > 60000 then
    raise exception 'LEAVE_POLICY_DOC_INVALID: give the policy a title, and keep the wording under 60,000 characters' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave-policy-doc:' || _tenant::text, 0));
  select * into d from public.leave_policy_documents where tenant_id = _tenant and status = 'draft' for update;
  if coalesce(d.version, 0) <> coalesce(_version, 0) then
    raise exception 'STALE_RECORD: the draft has changed' using errcode = 'P0001';
  end if;
  if d.id is null then
    select * into rel from public.leave_policy_documents where tenant_id = _tenant and status = 'released';
    insert into public.leave_policy_documents (tenant_id, version_no, title, body, pdf_path, pdf_name, pdf_size)
    values (_tenant, coalesce((select max(version_no) from public.leave_policy_documents where tenant_id = _tenant), 0) + 1, btrim(_title), coalesce(_body, ''), rel.pdf_path, rel.pdf_name, rel.pdf_size)
    returning * into v;
  else
    update public.leave_policy_documents set title = btrim(_title), body = coalesce(_body, '') where id = d.id returning * into v;
  end if;
  return jsonb_build_object('id', v.id, 'version', v.version, 'version_no', v.version_no);
end $$;

-- Which stored file a person may reach. The path is <business>/<file id>.pdf; staff reach only the released policy's file.
create function public.leave_policy_object_ok(_name text, _write boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_tenant uuid;
begin
  if auth.uid() is null or _name is null or _name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' then return false; end if;
  v_tenant := split_part(_name, '/', 1)::uuid;
  if coalesce(public.hr_admin(v_tenant), false) then return true; end if;
  if _write then return false; end if;
  return coalesce(public.is_active_member(v_tenant), false)
    and exists (select 1 from public.leave_policy_documents d where d.tenant_id = v_tenant and d.status = 'released' and d.pdf_path = _name);
end $$;

-- Attaches, replaces (_path) or removes (null) the draft's PDF. The file must already be in the private store under this business.
create function public.set_leave_policy_pdf(_tenant uuid, _path text, _name text, _size bigint, _version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.leave_policy_documents; v public.leave_policy_documents;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the leave policy file' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave-policy-doc:' || _tenant::text, 0));
  select * into d from public.leave_policy_documents where tenant_id = _tenant and status = 'draft' for update;
  if d.id is null then
    raise exception 'LEAVE_POLICY_NO_DRAFT: save a draft of the policy before adding a file' using errcode = 'P0001';
  end if;
  if d.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the draft has changed' using errcode = 'P0001'; end if;
  if _path is null then
    update public.leave_policy_documents set pdf_path = null, pdf_name = null, pdf_size = null where id = d.id returning * into v;
  else
    if split_part(_path, '/', 1) <> _tenant::text or not public.leave_policy_object_ok(_path, true) or _size is null or _size not between 1 and 10485760
       or length(btrim(coalesce(_name, ''))) not between 1 and 200 or lower(_name) !~ '\.pdf$'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'leave-policies' and o.name = _path) then
      raise exception 'LEAVE_POLICY_FILE_INVALID: upload a PDF of up to 10 MB first' using errcode = 'P0001';
    end if;
    update public.leave_policy_documents set pdf_path = _path, pdf_name = btrim(_name), pdf_size = _size where id = d.id returning * into v;
  end if;
  return jsonb_build_object('id', v.id, 'version', v.version);
end $$;

-- Releasing is the only way staff ever see wording: the draft becomes the current policy and the previous one is kept as superseded.
create function public.release_leave_policy_doc(_tenant uuid, _version integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.leave_policy_documents; v_email text; v_name text;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can release the leave policy' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave-policy-doc:' || _tenant::text, 0));
  select * into d from public.leave_policy_documents where tenant_id = _tenant and status = 'draft' for update;
  if d.id is null then raise exception 'LEAVE_POLICY_NO_DRAFT: there is no draft to release' using errcode = 'P0001'; end if;
  if d.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the draft has changed' using errcode = 'P0001'; end if;
  if length(btrim(d.body)) = 0 and d.pdf_path is null then
    raise exception 'LEAVE_POLICY_DOC_INVALID: a policy needs wording or a PDF before it is released' using errcode = 'P0001';
  end if;
  select email into v_email from auth.users where id = auth.uid();
  select e.full_name into v_name from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() limit 1;
  update public.leave_policy_documents set status = 'superseded' where tenant_id = _tenant and status = 'released';
  update public.leave_policy_documents set status = 'released', released_at = now(), released_by = auth.uid(), released_by_name = coalesce(v_name, v_email, '') where id = d.id;
  insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
  values (_tenant, 'tenant', 'update', 'leave_policy_documents', d.id::text, auth.uid(), v_email, null, jsonb_build_object('event', 'leave_policy_released', 'version_no', d.version_no, 'title', d.title));
  return jsonb_build_object('id', d.id, 'version_no', d.version_no);
end $$;

create policy "Leave policy files: authorised people read" on storage.objects for select to authenticated
  using (bucket_id = 'leave-policies' and public.leave_policy_object_ok(name, false));
create policy "Leave policy files: Owner/Admins upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'leave-policies' and public.leave_policy_object_ok(name, true));
create policy "Leave policy files: Owner/Admins remove unused files" on storage.objects for delete to authenticated
  using (bucket_id = 'leave-policies' and public.leave_policy_object_ok(name, true)
    and not exists (select 1 from public.leave_policy_documents d where d.pdf_path = objects.name));

-- ============ 10. Approvals inbox: the charge in days and the type, for the people already allowed to decide ============
do $$
declare v_def text; v_new text; v_old text := $a$'note', r.note, 'requested_at', r.requested_at) as item$a$;
begin
  v_def := pg_get_functiondef('public.approval_inbox(uuid)'::regprocedure);
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'PREREQUISITE_CHANGED: approval_inbox is not the definition this change was written against';
  end if;
  v_new := replace(v_def, v_old, $b$'note', r.note, 'requested_at', r.requested_at, 'days', public.leave_request_days(r.days, r.day_hours), 'leave_type', r.leave_type,
      'first_part', r.first_part, 'last_part', r.last_part, 'moved', r.decision_note <> '') as item$b$);
  execute v_new;
end $$;

-- ============ 11. Who may call what ============
revoke execute on function public.leave_book(uuid, uuid, text, date, date, text, text, text, uuid), public.leave_move(uuid, uuid, date, date, text, text, integer),
  public.leave_overview(uuid, uuid, date), public.leave_reports(uuid), public.company_availability(uuid, date, date), public.leave_facts(uuid, uuid),
  public.set_leave_facts(uuid, uuid, date, date, integer), public.set_leave_year(uuid, uuid, date, numeric, text, integer),
  public.set_leave_rules(uuid, numeric, integer, boolean, integer, numeric, numeric, boolean, integer), public.save_leave_checklist(uuid, uuid, jsonb, text),
  public.save_leave_policy_doc(uuid, text, text, integer), public.set_leave_policy_pdf(uuid, text, text, bigint, integer),
  public.release_leave_policy_doc(uuid, integer), public.leave_policy_object_ok(text, boolean) from public, anon;
grant execute on function public.leave_book(uuid, uuid, text, date, date, text, text, text, uuid), public.leave_move(uuid, uuid, date, date, text, text, integer),
  public.leave_overview(uuid, uuid, date), public.leave_reports(uuid), public.company_availability(uuid, date, date), public.leave_facts(uuid, uuid),
  public.set_leave_facts(uuid, uuid, date, date, integer), public.set_leave_year(uuid, uuid, date, numeric, text, integer),
  public.set_leave_rules(uuid, numeric, integer, boolean, integer, numeric, numeric, boolean, integer), public.save_leave_checklist(uuid, uuid, jsonb, text),
  public.save_leave_policy_doc(uuid, text, text, integer), public.set_leave_policy_pdf(uuid, text, text, bigint, integer),
  public.release_leave_policy_doc(uuid, integer), public.leave_policy_object_ok(text, boolean) to authenticated, service_role;
