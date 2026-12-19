-- My space: private diary, check-ins, quarterly reviews, training, annual leave, personal profile,
-- payslips and employment contracts. Additive only. Access is the linked, active person themselves
-- or the business's Owner/Admin; Resource Managers have no access. Diary entries are author-only.
-- HR content is deliberately NOT written to audit_log, so it never appears in a shared log.

-- ============ Who may see what ============
create or replace function public.hr_self(_tenant uuid, _employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.is_active_member(_tenant) and exists (
    select 1 from public.employees e
    where e.id = _employee and e.tenant_id = _tenant and e.user_id = auth.uid() and e.active), false)
$$;
create or replace function public.hr_admin(_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.is_tenant_admin(_tenant), false)
$$;
create or replace function public.hr_can_view(_tenant uuid, _employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.hr_self(_tenant, _employee) or (public.hr_admin(_tenant) and exists (
    select 1 from public.employees e where e.id = _employee and e.tenant_id = _tenant)), false)
$$;
revoke execute on function public.hr_self(uuid, uuid), public.hr_admin(uuid), public.hr_can_view(uuid, uuid) from public, anon;
grant execute on function public.hr_self(uuid, uuid), public.hr_admin(uuid), public.hr_can_view(uuid, uuid) to authenticated, service_role;

create or replace function public.hr_guard_owner() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.employee_id is distinct from old.employee_id or new.tenant_id is distinct from old.tenant_id then
    raise exception 'HR_IMMUTABLE: a record cannot be moved to another person' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ============ 1. My diary (author only) ============
create table public.diary_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  author_id uuid not null default auth.uid(),
  entry_date date not null,
  title text not null default '' check (length(title) <= 200),
  body text not null check (length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create index diary_entries_owner_idx on public.diary_entries (tenant_id, employee_id, entry_date);
create index diary_entries_author_idx on public.diary_entries (author_id);
grant select, insert, update, delete on public.diary_entries to authenticated;
grant all on public.diary_entries to service_role;
alter table public.diary_entries enable row level security;
create policy "Authors read their own diary" on public.diary_entries for select to authenticated
  using (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create policy "Authors add to their own diary" on public.diary_entries for insert to authenticated
  with check (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create policy "Authors edit their own diary" on public.diary_entries for update to authenticated
  using (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id))
  with check (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create policy "Authors remove their own diary entries" on public.diary_entries for delete to authenticated
  using (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create trigger diary_entries_stamp_insert before insert on public.diary_entries for each row execute function public.stamp_insert();
create trigger diary_entries_stamp_update before update on public.diary_entries for each row execute function public.stamp_update();
create trigger diary_entries_owner before update on public.diary_entries for each row execute function public.hr_guard_owner();

-- ============ 2. Check-ins (shared: the person and Owner/Admin) ============
create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  scheduled_for date not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled')),
  held_on date,
  notes text not null default '' check (length(notes) <= 10000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check (status <> 'held' or held_on is not null)
);
create index check_ins_owner_idx on public.check_ins (tenant_id, employee_id, scheduled_for);
grant select, insert, update on public.check_ins to authenticated;
grant all on public.check_ins to service_role;
alter table public.check_ins enable row level security;
create policy "Person and Owner/Admin read check-ins" on public.check_ins for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin add check-ins" on public.check_ins for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin update check-ins" on public.check_ins for update to authenticated
  using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create trigger check_ins_stamp_insert before insert on public.check_ins for each row execute function public.stamp_insert();
create trigger check_ins_stamp_update before update on public.check_ins for each row execute function public.stamp_update();
create trigger check_ins_owner before update on public.check_ins for each row execute function public.hr_guard_owner();

create table public.check_in_actions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  check_in_id uuid not null,
  description text not null check (length(btrim(description)) between 1 and 1000),
  owner text not null default 'employee' check (owner in ('employee', 'manager')),
  due_on date,
  done boolean not null default false,
  done_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  foreign key (tenant_id, check_in_id) references public.check_ins (tenant_id, id) on delete restrict
);
create index check_in_actions_owner_idx on public.check_in_actions (tenant_id, employee_id);
create index check_in_actions_check_in_idx on public.check_in_actions (tenant_id, check_in_id);
grant select, insert, update on public.check_in_actions to authenticated;
grant all on public.check_in_actions to service_role;
alter table public.check_in_actions enable row level security;
create policy "Person and Owner/Admin read check-in actions" on public.check_in_actions for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin add check-in actions" on public.check_in_actions for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin update check-in actions" on public.check_in_actions for update to authenticated
  using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create or replace function public.guard_check_in_action() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.check_in_id is distinct from old.check_in_id then
    raise exception 'HR_IMMUTABLE: an action cannot be moved to another check-in' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.check_ins c where c.id = new.check_in_id and c.tenant_id = new.tenant_id and c.employee_id = new.employee_id) then
    raise exception 'HR_MISMATCH: that check-in belongs to someone else' using errcode = 'P0001';
  end if;
  if new.done and new.done_on is null then new.done_on := public.tenant_today(new.tenant_id); end if;
  if not new.done then new.done_on := null; end if;
  return new;
end $$;
create trigger check_in_actions_guard before insert or update on public.check_in_actions for each row execute function public.guard_check_in_action();
create trigger check_in_actions_stamp_insert before insert on public.check_in_actions for each row execute function public.stamp_insert();
create trigger check_in_actions_stamp_update before update on public.check_in_actions for each row execute function public.stamp_update();
create trigger check_in_actions_owner before update on public.check_in_actions for each row execute function public.hr_guard_owner();

-- ============ 3. Quarterly performance reviews (each part has its own author) ============
create table public.performance_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  review_year integer not null check (review_year between 2000 and 2100),
  review_quarter integer not null check (review_quarter between 1 and 4),
  status text not null default 'open' check (status in ('open', 'completed')),
  employee_reflection text not null default '' check (length(employee_reflection) <= 10000),
  reflection_by uuid,
  reflection_at timestamptz,
  manager_feedback text not null default '' check (length(manager_feedback) <= 10000),
  agreed_goals text not null default '' check (length(agreed_goals) <= 10000),
  feedback_by uuid,
  feedback_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, employee_id, review_year, review_quarter),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
grant select, insert, update on public.performance_reviews to authenticated;
grant all on public.performance_reviews to service_role;
alter table public.performance_reviews enable row level security;
create policy "Person and Owner/Admin read reviews" on public.performance_reviews for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin start reviews" on public.performance_reviews for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin update reviews" on public.performance_reviews for update to authenticated
  using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create or replace function public.guard_performance_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_self boolean := public.hr_self(new.tenant_id, new.employee_id);
  v_admin boolean := public.hr_admin(new.tenant_id);
  v_reflection boolean;
  v_feedback boolean;
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    v_reflection := new.employee_reflection <> '';
    v_feedback := new.manager_feedback <> '' or new.agreed_goals <> '' or new.status <> 'open';
    new.reflection_by := null; new.reflection_at := null; new.feedback_by := null; new.feedback_at := null; new.completed_at := null;
  else
    if new.review_year <> old.review_year or new.review_quarter <> old.review_quarter then
      raise exception 'HR_IMMUTABLE: a review keeps its year and quarter' using errcode = 'P0001';
    end if;
    v_reflection := new.employee_reflection is distinct from old.employee_reflection;
    v_feedback := new.manager_feedback is distinct from old.manager_feedback or new.agreed_goals is distinct from old.agreed_goals or new.status is distinct from old.status;
    new.reflection_by := old.reflection_by; new.reflection_at := old.reflection_at;
    new.feedback_by := old.feedback_by; new.feedback_at := old.feedback_at; new.completed_at := old.completed_at;
    if v_reflection and old.status = 'completed' then
      raise exception 'REVIEW_COMPLETED: this review is completed; ask an Owner/Admin to reopen it' using errcode = 'P0001';
    end if;
  end if;
  if v_reflection then
    if not v_self then
      raise exception 'REVIEW_AUTHOR: only the person themselves can write their reflection' using errcode = 'P0001';
    end if;
    new.reflection_by := auth.uid(); new.reflection_at := now();
  end if;
  if v_feedback then
    if not v_admin or v_self then
      raise exception 'REVIEW_AUTHOR: feedback, agreed goals and completion are recorded by another Owner/Admin' using errcode = 'P0001';
    end if;
    new.feedback_by := auth.uid(); new.feedback_at := now();
    new.completed_at := case when new.status = 'completed' then now() else null end;
  end if;
  return new;
end $$;
create trigger performance_reviews_guard before insert or update on public.performance_reviews for each row execute function public.guard_performance_review();
create trigger performance_reviews_stamp_insert before insert on public.performance_reviews for each row execute function public.stamp_insert();
create trigger performance_reviews_stamp_update before update on public.performance_reviews for each row execute function public.stamp_update();
create trigger performance_reviews_owner before update on public.performance_reviews for each row execute function public.hr_guard_owner();

-- ============ 4. Training and development ============
create table public.training_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  kind text not null default 'course' check (kind in ('goal', 'course', 'certification')),
  title text not null check (length(btrim(title)) between 1 and 200),
  provider text not null default '' check (length(provider) <= 200),
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  target_on date,
  completed_on date,
  expires_on date,
  notes text not null default '' check (length(notes) <= 5000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check ((status = 'completed') = (completed_on is not null)),
  check (expires_on is null or completed_on is null or expires_on >= completed_on)
);
create index training_records_owner_idx on public.training_records (tenant_id, employee_id);
grant select, insert, update on public.training_records to authenticated;
grant all on public.training_records to service_role;
alter table public.training_records enable row level security;
create policy "Person and Owner/Admin read training" on public.training_records for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin add training" on public.training_records for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy "Person and Owner/Admin update training" on public.training_records for update to authenticated
  using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create trigger training_records_stamp_insert before insert on public.training_records for each row execute function public.stamp_insert();
create trigger training_records_stamp_update before update on public.training_records for each row execute function public.stamp_update();
create trigger training_records_owner before update on public.training_records for each row execute function public.hr_guard_owner();

-- ============ 6. Personal profile (private contact details, separate from the directory) ============
create table public.employee_private_profiles (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  personal_email text not null default '' check (length(personal_email) <= 320),
  personal_phone text not null default '' check (length(personal_phone) <= 50),
  home_address text not null default '' check (length(home_address) <= 1000),
  emergency_name text not null default '' check (length(emergency_name) <= 200),
  emergency_relationship text not null default '' check (length(emergency_relationship) <= 100),
  emergency_phone text not null default '' check (length(emergency_phone) <= 50),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
grant select, insert, update on public.employee_private_profiles to authenticated;
grant all on public.employee_private_profiles to service_role;
alter table public.employee_private_profiles enable row level security;
create policy "Person and Owner/Admin read private contact details" on public.employee_private_profiles for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy "People add their own private contact details" on public.employee_private_profiles for insert to authenticated with check (public.hr_self(tenant_id, employee_id));
create policy "People edit their own private contact details" on public.employee_private_profiles for update to authenticated
  using (public.hr_self(tenant_id, employee_id)) with check (public.hr_self(tenant_id, employee_id));
create trigger employee_private_profiles_stamp_insert before insert on public.employee_private_profiles for each row execute function public.stamp_insert();
create trigger employee_private_profiles_stamp_update before update on public.employee_private_profiles for each row execute function public.stamp_update();
create trigger employee_private_profiles_owner before update on public.employee_private_profiles for each row execute function public.hr_guard_owner();

-- ============ 5. Annual leave (hours; nothing assumed) ============
create table public.leave_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  entitlement_hours numeric(7,2) not null check (entitlement_hours >= 0 and entitlement_hours <= 5000),
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check (ends_on >= starts_on and ends_on - starts_on <= 731)
);
create index leave_periods_owner_idx on public.leave_periods (tenant_id, employee_id, starts_on);
grant select, insert, update on public.leave_periods to authenticated;
grant all on public.leave_periods to service_role;
alter table public.leave_periods enable row level security;
create policy "Person and Owner/Admin read leave periods" on public.leave_periods for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy "Owner/Admins set leave periods" on public.leave_periods for insert to authenticated with check (public.hr_admin(tenant_id));
create policy "Owner/Admins change leave periods" on public.leave_periods for update to authenticated
  using (public.hr_admin(tenant_id)) with check (public.hr_admin(tenant_id));

create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  period_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  hours numeric(7,2) not null check (hours > 0),
  day_hours jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn', 'cancelled')),
  note text not null default '' check (length(note) <= 1000),
  requested_by uuid,
  requested_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text not null default '' check (length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  foreign key (tenant_id, period_id) references public.leave_periods (tenant_id, id) on delete restrict,
  check (ends_on >= starts_on)
);
create index leave_requests_owner_idx on public.leave_requests (tenant_id, employee_id, starts_on);
create index leave_requests_period_idx on public.leave_requests (tenant_id, period_id, status);
grant select on public.leave_requests to authenticated;
grant all on public.leave_requests to service_role;
alter table public.leave_requests enable row level security;
create policy "Person and Owner/Admin read leave requests" on public.leave_requests for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create trigger leave_requests_stamp_insert before insert on public.leave_requests for each row execute function public.stamp_insert();
create trigger leave_requests_stamp_update before update on public.leave_requests for each row execute function public.stamp_update();
create trigger leave_requests_owner before update on public.leave_requests for each row execute function public.hr_guard_owner();

create or replace function public.hr_leave_lock(_employee uuid) returns void
language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('leave:' || _employee::text, 0))
$$;
revoke execute on function public.hr_leave_lock(uuid) from public, anon, authenticated;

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
    if exists (select 1 from public.leave_requests r where r.period_id = new.id and r.status in ('pending', 'approved')
               and (r.starts_on < new.starts_on or r.ends_on > new.ends_on)) then
      raise exception 'LEAVE_PERIOD_IN_USE: leave already requested or booked falls outside those dates' using errcode = 'P0001';
    end if;
    select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = new.id and r.status in ('pending', 'approved');
    if v_used > new.entitlement_hours then
      raise exception 'LEAVE_PERIOD_IN_USE: % hours are already booked or pending in this period', v_used using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger leave_periods_guard before insert or update on public.leave_periods for each row execute function public.guard_leave_period();
create trigger leave_periods_stamp_insert before insert on public.leave_periods for each row execute function public.stamp_insert();
create trigger leave_periods_stamp_update before update on public.leave_periods for each row execute function public.stamp_update();
create trigger leave_periods_owner before update on public.leave_periods for each row execute function public.hr_guard_owner();

-- Hours for each date from the working pattern in force on that date. No pattern = unknown, never assumed.
create or replace function public.leave_day_hours(_tenant uuid, _employee uuid, _from date, _to date)
returns table (day date, hours numeric, has_pattern boolean)
language sql stable security definer set search_path = public as $$
  select d::date, coalesce(w.h, 0), w.h is not null
  from generate_series(_from::timestamp, _to::timestamp, interval '1 day') d
  left join lateral (
    select (array[wp.mon_hours, wp.tue_hours, wp.wed_hours, wp.thu_hours, wp.fri_hours, wp.sat_hours, wp.sun_hours])[extract(isodow from d)::int] as h
    from public.working_patterns wp
    where wp.tenant_id = _tenant and wp.employee_id = _employee and wp.effective_from <= d::date
    order by wp.effective_from desc limit 1) w on true
$$;
revoke execute on function public.leave_day_hours(uuid, uuid, date, date) from public, anon, authenticated;

create or replace function public.request_leave(_tenant uuid, _from date, _to date, _note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid; v_period public.leave_periods; v_hours numeric; v_missing integer; v_days jsonb; v_used numeric; v_id uuid;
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
  perform public.hr_leave_lock(v_emp);
  select * into v_period from public.leave_periods p
  where p.tenant_id = _tenant and p.employee_id = v_emp and p.starts_on <= _from and p.ends_on >= _to;
  if not found then
    raise exception 'LEAVE_OUTSIDE_PERIOD: those dates are not inside one of your leave periods' using errcode = 'P0001';
  end if;
  select coalesce(sum(x.hours), 0), count(*) filter (where not x.has_pattern),
         coalesce(jsonb_agg(jsonb_build_object('date', x.day, 'hours', x.hours) order by x.day) filter (where x.hours > 0), '[]'::jsonb)
    into v_hours, v_missing, v_days
  from public.leave_day_hours(_tenant, v_emp, _from, _to) x;
  if v_missing > 0 then
    raise exception 'LEAVE_NO_PATTERN: working hours are not set for some of those dates' using errcode = 'P0001';
  end if;
  if v_hours <= 0 then
    raise exception 'LEAVE_NO_WORKING_HOURS: you have no working hours on those dates' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.leave_requests r where r.tenant_id = _tenant and r.employee_id = v_emp
             and r.status in ('pending', 'approved') and r.starts_on <= _to and r.ends_on >= _from) then
    raise exception 'LEAVE_OVERLAP: you already have leave requested or booked on some of those dates' using errcode = 'P0001';
  end if;
  select coalesce(sum(r.hours), 0) into v_used from public.leave_requests r where r.period_id = v_period.id and r.status in ('pending', 'approved');
  if v_used + v_hours > v_period.entitlement_hours then
    raise exception 'LEAVE_OVERBOOKED: that needs % hours but only % remain', v_hours, v_period.entitlement_hours - v_used using errcode = 'P0001';
  end if;
  insert into public.leave_requests (tenant_id, employee_id, period_id, starts_on, ends_on, hours, day_hours, note, requested_by)
  values (_tenant, v_emp, v_period.id, _from, _to, v_hours, v_days, left(coalesce(_note, ''), 1000), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.withdraw_leave(_tenant uuid, _request uuid, _version integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_emp uuid; r public.leave_requests;
begin
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if v_emp is null or not public.hr_self(_tenant, v_emp) then
    raise exception 'NOT_AUTHORISED: only the person who asked for the leave can withdraw it' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'LEAVE_NOT_PENDING: only a pending request can be withdrawn' using errcode = 'P0001'; end if;
  update public.leave_requests set status = 'withdrawn', decided_by = auth.uid(), decided_at = now() where id = _request;
end $$;

create or replace function public.decide_leave(_tenant uuid, _request uuid, _approve boolean, _note text, _version integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_emp uuid; r public.leave_requests; p public.leave_periods; v_used numeric;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can decide leave' using errcode = 'P0001';
  end if;
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  if exists (select 1 from public.employees e where e.id = v_emp and e.user_id = auth.uid()) then
    raise exception 'LEAVE_SELF_DECISION: you cannot decide your own leave; another Owner/Admin must' using errcode = 'P0001';
  end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'pending' then raise exception 'LEAVE_NOT_PENDING: this request has already been dealt with' using errcode = 'P0001'; end if;
  if _approve is null then raise exception 'LEAVE_BAD_DATES: choose approve or decline' using errcode = 'P0001'; end if;
  if not _approve and length(btrim(coalesce(_note, ''))) = 0 then
    raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001';
  end if;
  if _approve then
    select * into p from public.leave_periods where id = r.period_id;
    select coalesce(sum(x.hours), 0) into v_used from public.leave_requests x where x.period_id = r.period_id and x.status in ('pending', 'approved');
    if v_used > p.entitlement_hours or r.starts_on < p.starts_on or r.ends_on > p.ends_on then
      raise exception 'LEAVE_OVERBOOKED: approving this would go over the entitlement for the period' using errcode = 'P0001';
    end if;
  end if;
  update public.leave_requests set status = case when _approve then 'approved' else 'declined' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(coalesce(_note, '')), 1000) where id = _request;
end $$;

create or replace function public.cancel_leave(_tenant uuid, _request uuid, _note text, _version integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_emp uuid; r public.leave_requests;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can cancel booked leave' using errcode = 'P0001';
  end if;
  select employee_id into v_emp from public.leave_requests where id = _request and tenant_id = _tenant;
  if v_emp is null then raise exception 'LEAVE_NOT_FOUND: that leave request does not exist' using errcode = 'P0001'; end if;
  perform public.hr_leave_lock(v_emp);
  select * into r from public.leave_requests where id = _request for update;
  if r.version <> _version then raise exception 'STALE_RECORD: this request has changed' using errcode = 'P0001'; end if;
  if r.status <> 'approved' then raise exception 'LEAVE_NOT_APPROVED: only booked leave can be cancelled' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(_note, ''))) = 0 then raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001'; end if;
  update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(_note), 1000) where id = _request;
end $$;
revoke execute on function public.request_leave(uuid, date, date, text), public.withdraw_leave(uuid, uuid, integer),
  public.decide_leave(uuid, uuid, boolean, text, integer), public.cancel_leave(uuid, uuid, text, integer) from public, anon;
grant execute on function public.request_leave(uuid, date, date, text), public.withdraw_leave(uuid, uuid, integer),
  public.decide_leave(uuid, uuid, boolean, text, integer), public.cancel_leave(uuid, uuid, text, integer) to authenticated;

-- ============ 7 and 8. Payslips and employment contracts (PDF files) ============
create table public.employee_documents (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  kind text not null check (kind in ('payslip', 'contract')),
  title text not null default '' check (length(title) <= 200),
  period_start date,
  period_end date,
  effective_on date,
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid,
  uploaded_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text not null default '' check (length(void_reason) <= 1000),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check ((kind = 'payslip' and period_start is not null and period_end is not null and period_end >= period_start and effective_on is null)
      or (kind = 'contract' and effective_on is not null and period_start is null and period_end is null))
);
create index employee_documents_owner_idx on public.employee_documents (tenant_id, employee_id, kind);
grant select on public.employee_documents to authenticated;
grant all on public.employee_documents to service_role;
alter table public.employee_documents enable row level security;
create policy "Owner/Admins and the person read their documents" on public.employee_documents for select to authenticated
  using ((public.hr_admin(tenant_id)) or (voided_at is null and public.hr_self(tenant_id, employee_id)));

create or replace function public.employee_document_path_parts(_name text)
returns table (tenant_id uuid, employee_id uuid, kind text, document_id uuid)
language sql immutable set search_path = public as $$
  select (p[1])::uuid, (p[2])::uuid, p[3], (left(p[4], 36))::uuid
  from (select string_to_array(_name, '/') p) s
  where array_length(p, 1) = 4
    and p[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p[3] in ('payslip', 'contract')
    and p[4] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
$$;

-- Upload: Owner/Admin of that business only, to a new document id for a person in that business.
create or replace function public.can_write_employee_document_object(_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.hr_admin(x.tenant_id)
      and exists (select 1 from public.employees e where e.id = x.employee_id and e.tenant_id = x.tenant_id)
      and not exists (select 1 from public.employee_documents d where d.id = x.document_id)
    from public.employee_document_path_parts(_name) x), false)
$$;
-- Read: Owner/Admin of that business, or the person themselves for an exact, registered, non-withdrawn document.
create or replace function public.can_read_employee_document_object(_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select
      (public.hr_admin(x.tenant_id) and exists (select 1 from public.employees e where e.id = x.employee_id and e.tenant_id = x.tenant_id))
      or (public.hr_self(x.tenant_id, x.employee_id) and exists (
        select 1 from public.employee_documents d
        where d.id = x.document_id and d.storage_path = _name and d.tenant_id = x.tenant_id
          and d.employee_id = x.employee_id and d.kind = x.kind and d.voided_at is null))
    from public.employee_document_path_parts(_name) x), false)
$$;
revoke execute on function public.can_write_employee_document_object(text), public.can_read_employee_document_object(text) from public, anon;
grant execute on function public.can_write_employee_document_object(text), public.can_read_employee_document_object(text) to authenticated;

create policy "Authorised people read employee documents" on storage.objects for select to authenticated
  using (bucket_id = 'employee-documents' and public.can_read_employee_document_object(name));
create policy "Owner/Admins upload employee documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'employee-documents' and public.can_write_employee_document_object(name));
-- No update or delete policies: a stored file can never be overwritten or removed through the app.

create or replace function public.register_employee_document(
  _tenant uuid, _employee uuid, _document uuid, _kind text, _file_name text,
  _period_start date default null, _period_end date default null, _effective_on date default null, _title text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_path text; v_meta jsonb; v_size bigint;
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can add payslips and contracts' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.employees e where e.id = _employee and e.tenant_id = _tenant) then
    raise exception 'CROSS_TENANT_REFERENCE: that person is not in this business' using errcode = 'P0001';
  end if;
  if _document is null or _kind is null or _kind not in ('payslip', 'contract') then
    raise exception 'DOCUMENT_INVALID: choose payslip or contract' using errcode = 'P0001';
  end if;
  if _kind = 'payslip' and (_period_start is null or _period_end is null or _period_end < _period_start or _effective_on is not null) then
    raise exception 'DOCUMENT_INVALID: a payslip needs the first and last day of its pay period' using errcode = 'P0001';
  end if;
  if _kind = 'contract' and (_effective_on is null or _period_start is not null or _period_end is not null) then
    raise exception 'DOCUMENT_INVALID: a contract needs the date it takes effect' using errcode = 'P0001';
  end if;
  v_path := _tenant::text || '/' || _employee::text || '/' || _kind || '/' || _document::text || '.pdf';
  select o.metadata into v_meta from storage.objects o where o.bucket_id = 'employee-documents' and o.name = v_path;
  if not found then
    raise exception 'UPLOAD_MISSING: the file did not finish uploading' using errcode = 'P0001';
  end if;
  v_size := nullif(v_meta->>'size', '')::bigint;
  if coalesce(lower(v_meta->>'mimetype'), '') <> 'application/pdf' or v_size is null or v_size <= 0 or v_size > 10485760 then
    raise exception 'DOCUMENT_NOT_PDF: the file must be a PDF of 10 MB or less' using errcode = 'P0001';
  end if;
  insert into public.employee_documents (id, tenant_id, employee_id, kind, title, period_start, period_end, effective_on, storage_path, file_name, size_bytes, uploaded_by)
  values (_document, _tenant, _employee, _kind, left(btrim(coalesce(_title, '')), 200), _period_start, _period_end, _effective_on, v_path,
          left(coalesce(nullif(btrim(_file_name), ''), 'document.pdf'), 255), v_size, auth.uid());
  return _document;
end $$;

create or replace function public.void_employee_document(_tenant uuid, _document uuid, _reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.hr_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can withdraw a document' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(_reason, ''))) = 0 then raise exception 'LEAVE_REASON_REQUIRED: give a reason' using errcode = 'P0001'; end if;
  update public.employee_documents set voided_at = now(), voided_by = auth.uid(), void_reason = left(btrim(_reason), 1000)
  where id = _document and tenant_id = _tenant and voided_at is null;
  if not found then raise exception 'DOCUMENT_INVALID: that document does not exist or is already withdrawn' using errcode = 'P0001'; end if;
end $$;
revoke execute on function public.register_employee_document(uuid, uuid, uuid, text, text, date, date, date, text), public.void_employee_document(uuid, uuid, text) from public, anon;
grant execute on function public.register_employee_document(uuid, uuid, uuid, text, text, date, date, date, text), public.void_employee_document(uuid, uuid, text) to authenticated;
