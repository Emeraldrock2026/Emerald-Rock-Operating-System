-- Employee onboarding and probation. Function-only: no table grants or policies, so every read and write is checked first.
create table public.employee_onboarding_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  start_date date not null,
  probation boolean not null default true,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, employee_id),
  unique (tenant_id, request_id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete restrict
);

create table public.employee_onboarding_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  plan_id uuid not null,
  stage text not null check (stage in ('before_start','day_one','first_week','follow_up')),
  category text not null check (category in ('equipment','software_access','induction','policies','training_review','role_expectations','other')),
  title text not null check (length(btrim(title)) between 1 and 160),
  owner text not null check (owner in ('hr','manager','starter')),
  due_on date not null,
  sort integer not null default 0,
  completed_at timestamptz,
  completed_by uuid,
  completed_by_name text,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  version integer not null default 1,
  check ((completed_at is null) = (completed_by_name is null)),
  foreign key (tenant_id, plan_id) references public.employee_onboarding_plans(tenant_id, id) on delete restrict
);
create index employee_onboarding_tasks_plan_idx on public.employee_onboarding_tasks (tenant_id, plan_id);

create table public.employee_probation_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  plan_id uuid not null,
  label text not null check (length(btrim(label)) between 1 and 80),
  due_on date not null,
  held_on date,
  held_recorded_by uuid,
  held_recorded_by_name text,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  version integer not null default 1,
  check ((held_on is null) = (held_recorded_by_name is null)),
  foreign key (tenant_id, plan_id) references public.employee_onboarding_plans(tenant_id, id) on delete restrict
);
create index employee_probation_reviews_plan_idx on public.employee_probation_reviews (tenant_id, plan_id);

create table public.employee_probation_decisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  plan_id uuid not null,
  revision integer not null,
  outcome text not null check (outcome in ('passed','extended','unsuccessful')),
  decided_on date not null,
  next_review_on date,
  recorded_by uuid,
  recorded_by_name text not null,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  check ((outcome = 'extended') = (next_review_on is not null)),
  unique (tenant_id, plan_id, revision),
  unique (tenant_id, request_id),
  foreign key (tenant_id, plan_id) references public.employee_onboarding_plans(tenant_id, id) on delete restrict
);

create table public.employee_onboarding_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  plan_id uuid not null,
  seq bigint generated always as identity,
  action text not null,
  detail text not null default '',
  actor uuid,
  actor_name text not null,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, plan_id) references public.employee_onboarding_plans(tenant_id, id) on delete restrict
);
create index employee_onboarding_events_plan_idx on public.employee_onboarding_events (tenant_id, plan_id, seq);

revoke all on public.employee_onboarding_plans, public.employee_onboarding_tasks, public.employee_probation_reviews, public.employee_probation_decisions, public.employee_onboarding_events from public, anon, authenticated;
grant all on public.employee_onboarding_plans, public.employee_onboarding_tasks, public.employee_probation_reviews, public.employee_probation_decisions, public.employee_onboarding_events to service_role;
alter table public.employee_onboarding_plans enable row level security;
alter table public.employee_onboarding_tasks enable row level security;
alter table public.employee_probation_reviews enable row level security;
alter table public.employee_probation_decisions enable row level security;
alter table public.employee_onboarding_events enable row level security;

-- Outcomes and history are kept: never edited or deleted, by anyone.
create or replace function public.guard_starter_history() returns trigger language plpgsql set search_path to 'public' as $function$
begin
  raise exception 'STARTER_HISTORY_LOCKED: probation outcomes and onboarding history are kept and cannot be changed' using errcode = 'P0001';
end $function$;
create trigger employee_probation_decisions_locked before update or delete on public.employee_probation_decisions for each row execute function public.guard_starter_history();
create trigger employee_onboarding_events_locked before update or delete on public.employee_onboarding_events for each row execute function public.guard_starter_history();

create or replace function public.starter_today(_tenant uuid) returns date language sql stable security definer set search_path to 'public' as $function$
  select (now() at time zone coalesce((select t.timezone from public.tenants t where t.id = _tenant), 'Europe/London'))::date
$function$;

-- 'admin', 'starter', 'manager' or null. Always a value or null, never an error; callers treat null as no access.
create or replace function public.starter_access(_tenant uuid, _employee uuid) returns text language sql stable security definer set search_path to 'public' as $function$
  select case
    when auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then null
    when coalesce(public.hr_admin(_tenant), false) then 'admin'
    when public.flag_me(_tenant) = _employee then 'starter'
    when exists (
      select 1 from public.line_managers lm
      join public.employees e on e.tenant_id = lm.tenant_id and e.id = lm.employee_id
      where lm.tenant_id = _tenant and lm.employee_id = _employee and e.active
        and lm.manager_employee_id <> lm.employee_id and lm.manager_employee_id = public.flag_me(_tenant)) then 'manager'
    else null end
$function$;

create or replace function public.starter_actor_name(_tenant uuid) returns text language sql stable security definer set search_path to 'public' as $function$
  select coalesce(
    (select e.full_name from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() limit 1),
    (select m.email from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = auth.uid() limit 1),
    'Unknown')
$function$;

create or replace function public.starter_event(_tenant uuid, _plan uuid, _action text, _detail text) returns void language sql security definer set search_path to 'public' as $function$
  insert into public.employee_onboarding_events (tenant_id, plan_id, action, detail, actor, actor_name)
  values (_tenant, _plan, _action, left(coalesce(_detail, ''), 300), auth.uid(), public.starter_actor_name(_tenant))
$function$;

create or replace function public.starter_check_new(_tenant uuid, _start date, _probation boolean, _weeks integer[], _request uuid) returns void language plpgsql stable security definer set search_path to 'public' as $function$
declare v_today date := public.starter_today(_tenant); v_n integer := coalesce(cardinality(_weeks), 0);
begin
  if _request is null or _start is null or _probation is null then
    raise exception 'STARTER_INVALID: a start date is needed' using errcode = 'P0001';
  end if;
  if _start < date '2000-01-01' or _start > v_today + 730 then
    raise exception 'STARTER_INVALID: the start date must be within the next two years' using errcode = 'P0001';
  end if;
  if _probation then
    if v_n < 1 or v_n > 6 or exists (select 1 from unnest(_weeks) w where w is null or w < 1 or w > 104)
       or (select count(distinct w) from unnest(_weeks) w) <> v_n then
      raise exception 'STARTER_WEEKS: give one to six different review weeks between 1 and 104' using errcode = 'P0001';
    end if;
  elsif v_n > 0 then
    raise exception 'STARTER_WEEKS: no review weeks are used when there is no probation' using errcode = 'P0001';
  end if;
end $function$;

-- Writes the plan, the standard checklist and the review dates. Internal: callers have already checked the user.
create or replace function public.starter_build_plan(_tenant uuid, _employee uuid, _start date, _probation boolean, _weeks integer[], _request uuid) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_plan uuid;
begin
  insert into public.employee_onboarding_plans (tenant_id, employee_id, start_date, probation, request_id, created_by)
  values (_tenant, _employee, _start, _probation, _request, auth.uid()) returning id into v_plan;

  insert into public.employee_onboarding_tasks (tenant_id, plan_id, stage, category, title, owner, due_on, sort, created_by)
  select _tenant, v_plan, t.stage, t.category, t.title, t.owner, _start + t.offs, t.sort, auth.uid()
  from (values
    ('before_start','equipment','Order and prepare equipment','hr',-3,10),
    ('before_start','software_access','Set up email, Emerald Rock OS login and software access','hr',-3,20),
    ('before_start','policies','Send the contract and starter information','hr',-3,30),
    ('before_start','induction','Plan the first-week induction and introductions','manager',-3,40),
    ('day_one','induction','Welcome, introductions and how we work','manager',0,10),
    ('day_one','equipment','Hand over equipment and check it works','manager',0,20),
    ('day_one','software_access','Sign in to email and Emerald Rock OS and confirm access works','starter',0,30),
    ('day_one','policies','Read the health and safety policy and staff handbook','starter',0,40),
    ('first_week','policies','Confirm the company policies have been read','starter',4,10),
    ('first_week','induction','Complete personal details in My Space','starter',4,20),
    ('first_week','training_review','Review required training and existing certificates with the starter','manager',4,30),
    ('first_week','role_expectations','Agree role expectations and first objectives','manager',4,40),
    ('follow_up','role_expectations','Check in on role expectations and workload','manager',28,10),
    ('follow_up','training_review','Confirm training needs are recorded in Training','hr',28,20),
    ('follow_up','software_access','Confirm all equipment and access is in place','hr',28,30)
  ) as t(stage, category, title, owner, offs, sort);

  if _probation then
    insert into public.employee_probation_reviews (tenant_id, plan_id, label, due_on, created_by)
    select _tenant, v_plan, 'Week ' || w || ' probation review', _start + w * 7, auth.uid() from unnest(_weeks) w;
  end if;
  perform public.starter_event(_tenant, v_plan, 'plan_started', '');
  return v_plan;
end $function$;

-- Explicit start for someone already in People. One plan per person: a retry or second attempt returns the plan that exists.
create or replace function public.start_employee_onboarding(_tenant uuid, _employee uuid, _start date, _probation boolean, _weeks integer[], _request uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_plan uuid; v_other uuid;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can start onboarding' using errcode = 'P0001';
  end if;
  perform public.starter_check_new(_tenant, _start, _probation, _weeks, _request);
  if _employee is null or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee and e.active) then
    raise exception 'STARTER_NO_PERSON: that person is not an active person in this business' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('starter:' || _tenant::text, 0));
  select p.id into v_plan from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.employee_id = _employee;
  if found then return jsonb_build_object('plan_id', v_plan, 'employee_id', _employee, 'existing', true); end if;
  select p.employee_id into v_other from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.request_id = _request;
  if found then raise exception 'STARTER_INVALID: that request has already been used' using errcode = 'P0001'; end if;
  v_plan := public.starter_build_plan(_tenant, _employee, _start, _probation, _weeks, _request);
  return jsonb_build_object('plan_id', v_plan, 'employee_id', _employee, 'existing', false);
end $function$;

-- New person and their plan in one step, so a retry of the same request can never add the person twice.
create or replace function public.add_employee_with_onboarding(_tenant uuid, _full_name text, _job_title text, _email text, _start date, _probation boolean, _weeks integer[], _request uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_plan uuid; v_employee uuid;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can start onboarding' using errcode = 'P0001';
  end if;
  perform public.starter_check_new(_tenant, _start, _probation, _weeks, _request);
  perform pg_advisory_xact_lock(hashtextextended('starter:' || _tenant::text, 0));
  select p.id, p.employee_id into v_plan, v_employee from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.request_id = _request;
  if found then return jsonb_build_object('plan_id', v_plan, 'employee_id', v_employee, 'existing', true); end if;
  insert into public.employees (tenant_id, full_name, job_title, email)
  values (_tenant, btrim(coalesce(_full_name, '')), btrim(coalesce(_job_title, '')), nullif(btrim(coalesce(_email, '')), ''))
  returning id into v_employee;
  v_plan := public.starter_build_plan(_tenant, v_employee, _start, _probation, _weeks, _request);
  return jsonb_build_object('plan_id', v_plan, 'employee_id', v_employee, 'existing', false);
end $function$;

create or replace function public.save_onboarding_task(_tenant uuid, _plan uuid, _task uuid, _stage text, _category text, _title text, _owner text, _due date, _version integer) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_id uuid; v_title text := btrim(coalesce(_title, '')); v_plan public.employee_onboarding_plans;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the checklist' using errcode = 'P0001';
  end if;
  select * into v_plan from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.id = _plan;
  if not found then raise exception 'STARTER_NOT_FOUND: that onboarding plan is not available' using errcode = 'P0001'; end if;
  if _stage is null or _stage not in ('before_start','day_one','first_week','follow_up')
     or _category is null or _category not in ('equipment','software_access','induction','policies','training_review','role_expectations','other')
     or _owner is null or _owner not in ('hr','manager','starter')
     or length(v_title) < 1 or length(v_title) > 160
     or _due is null or _due < v_plan.start_date - 90 or _due > v_plan.start_date + 730 then
    raise exception 'STARTER_INVALID: check the task, who is responsible and the due date' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('starter_plan:' || _plan::text, 0));
  if _task is null then
    if (select count(*) from public.employee_onboarding_tasks t where t.tenant_id = _tenant and t.plan_id = _plan and t.removed_at is null) >= 80 then
      raise exception 'STARTER_TOO_MANY: this plan already has 80 tasks' using errcode = 'P0001';
    end if;
    insert into public.employee_onboarding_tasks (tenant_id, plan_id, stage, category, title, owner, due_on, sort, created_by)
    values (_tenant, _plan, _stage, _category, v_title, _owner, _due,
      coalesce((select max(t.sort) from public.employee_onboarding_tasks t where t.tenant_id = _tenant and t.plan_id = _plan and t.stage = _stage), 0) + 10, auth.uid())
    returning id into v_id;
    perform public.starter_event(_tenant, _plan, 'task_added', v_title);
  else
    update public.employee_onboarding_tasks t set stage = _stage, category = _category, title = v_title, owner = _owner, due_on = _due, version = t.version + 1
    where t.tenant_id = _tenant and t.plan_id = _plan and t.id = _task and t.removed_at is null and t.version = _version returning t.id into v_id;
    if v_id is null then raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001'; end if;
    perform public.starter_event(_tenant, _plan, 'task_changed', v_title);
  end if;
  return v_id;
end $function$;

create or replace function public.remove_onboarding_task(_tenant uuid, _task uuid, _version integer) returns void language plpgsql security definer set search_path to 'public' as $function$
declare v public.employee_onboarding_tasks;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the checklist' using errcode = 'P0001';
  end if;
  update public.employee_onboarding_tasks t set removed_at = now(), version = t.version + 1
  where t.tenant_id = _tenant and t.id = _task and t.removed_at is null and t.version = _version returning * into v;
  if not found then raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001'; end if;
  perform public.starter_event(_tenant, v.plan_id, 'task_removed', v.title);
end $function$;

-- Tick or reopen. HR/admin any task; the current line manager only manager tasks; the starter only their own starter tasks.
create or replace function public.set_onboarding_task_done(_tenant uuid, _task uuid, _done boolean, _version integer) returns void language plpgsql security definer set search_path to 'public' as $function$
declare v public.employee_onboarding_tasks; v_employee uuid; v_role text;
begin
  select t.* into v from public.employee_onboarding_tasks t where t.tenant_id = _tenant and t.id = _task and t.removed_at is null;
  if found then select p.employee_id into v_employee from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.id = v.plan_id; end if;
  v_role := public.starter_access(_tenant, v_employee);
  if v.id is null or v_role is null or _done is null
     or not (v_role = 'admin' or (v_role = 'manager' and v.owner = 'manager') or (v_role = 'starter' and v.owner = 'starter')) then
    raise exception 'NOT_AUTHORISED: that task is not yours to change' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('starter_plan:' || v.plan_id::text, 0));
  select t.* into v from public.employee_onboarding_tasks t where t.id = _task;
  if (v.completed_at is not null) = _done then return; end if;
  if v.version <> _version or v.removed_at is not null then
    raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001';
  end if;
  if _done then
    update public.employee_onboarding_tasks t set completed_at = now(), completed_by = auth.uid(), completed_by_name = public.starter_actor_name(_tenant), version = t.version + 1 where t.id = _task;
    perform public.starter_event(_tenant, v.plan_id, 'task_completed', v.title);
  else
    update public.employee_onboarding_tasks t set completed_at = null, completed_by = null, completed_by_name = null, version = t.version + 1 where t.id = _task;
    perform public.starter_event(_tenant, v.plan_id, 'task_reopened', v.title);
  end if;
end $function$;

create or replace function public.set_onboarding_probation(_tenant uuid, _plan uuid, _probation boolean, _version integer) returns void language plpgsql security definer set search_path to 'public' as $function$
declare v public.employee_onboarding_plans;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change probation' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('starter_plan:' || _plan::text, 0));
  select * into v from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.id = _plan;
  if not found or _probation is null then raise exception 'STARTER_NOT_FOUND: that onboarding plan is not available' using errcode = 'P0001'; end if;
  if v.probation = _probation then return; end if;
  if v.version <> _version then raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001'; end if;
  if not _probation then
    if exists (select 1 from public.employee_probation_decisions d where d.tenant_id = _tenant and d.plan_id = _plan)
       or exists (select 1 from public.employee_probation_reviews r where r.tenant_id = _tenant and r.plan_id = _plan and r.removed_at is null and r.held_on is not null) then
      raise exception 'STARTER_PROBATION_USED: a review was held or an outcome recorded, so probation stays on to keep that history' using errcode = 'P0001';
    end if;
    update public.employee_probation_reviews r set removed_at = now(), version = r.version + 1 where r.tenant_id = _tenant and r.plan_id = _plan and r.removed_at is null;
  end if;
  update public.employee_onboarding_plans p set probation = _probation, version = p.version + 1 where p.id = _plan;
  perform public.starter_event(_tenant, _plan, case when _probation then 'probation_on' else 'probation_off' end, '');
end $function$;

create or replace function public.save_probation_review(_tenant uuid, _plan uuid, _review uuid, _label text, _due date, _version integer) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v_id uuid; v_label text := btrim(coalesce(_label, '')); v_plan public.employee_onboarding_plans;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change review dates' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('starter_plan:' || _plan::text, 0));
  select * into v_plan from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.id = _plan;
  if not found then raise exception 'STARTER_NOT_FOUND: that onboarding plan is not available' using errcode = 'P0001'; end if;
  if not v_plan.probation then raise exception 'STARTER_NO_PROBATION: this plan has no probation' using errcode = 'P0001'; end if;
  if length(v_label) < 1 or length(v_label) > 80 or _due is null or _due < v_plan.start_date or _due > v_plan.start_date + 1095 then
    raise exception 'STARTER_INVALID: give the review a name and a date on or after the start date' using errcode = 'P0001';
  end if;
  if _review is null then
    if (select count(*) from public.employee_probation_reviews r where r.tenant_id = _tenant and r.plan_id = _plan and r.removed_at is null) >= 12 then
      raise exception 'STARTER_TOO_MANY: this plan already has 12 review dates' using errcode = 'P0001';
    end if;
    insert into public.employee_probation_reviews (tenant_id, plan_id, label, due_on, created_by) values (_tenant, _plan, v_label, _due, auth.uid()) returning id into v_id;
    perform public.starter_event(_tenant, _plan, 'review_added', v_label || ' ' || to_char(_due, 'DD/MM/YYYY'));
  else
    if exists (select 1 from public.employee_probation_reviews r where r.tenant_id = _tenant and r.plan_id = _plan and r.id = _review and r.held_on is not null) then
      raise exception 'STARTER_REVIEW_HELD: a review that was held is kept as it is' using errcode = 'P0001';
    end if;
    update public.employee_probation_reviews r set label = v_label, due_on = _due, version = r.version + 1
    where r.tenant_id = _tenant and r.plan_id = _plan and r.id = _review and r.removed_at is null and r.version = _version returning r.id into v_id;
    if v_id is null then raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001'; end if;
    perform public.starter_event(_tenant, _plan, 'review_changed', v_label || ' ' || to_char(_due, 'DD/MM/YYYY'));
  end if;
  return v_id;
end $function$;

create or replace function public.remove_probation_review(_tenant uuid, _review uuid, _version integer) returns void language plpgsql security definer set search_path to 'public' as $function$
declare v public.employee_probation_reviews;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change review dates' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.employee_probation_reviews r where r.tenant_id = _tenant and r.id = _review and r.held_on is not null) then
    raise exception 'STARTER_REVIEW_HELD: a review that was held is kept as it is' using errcode = 'P0001';
  end if;
  update public.employee_probation_reviews r set removed_at = now(), version = r.version + 1
  where r.tenant_id = _tenant and r.id = _review and r.removed_at is null and r.version = _version returning * into v;
  if not found then raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001'; end if;
  perform public.starter_event(_tenant, v.plan_id, 'review_removed', v.label);
end $function$;

-- Record that a review took place (a date only). HR/admin or the current line manager; only HR/admin can clear it.
create or replace function public.set_probation_review_held(_tenant uuid, _review uuid, _held_on date, _version integer) returns void language plpgsql security definer set search_path to 'public' as $function$
declare v public.employee_probation_reviews; v_plan public.employee_onboarding_plans; v_role text;
begin
  select r.* into v from public.employee_probation_reviews r where r.tenant_id = _tenant and r.id = _review and r.removed_at is null;
  if found then select * into v_plan from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.id = v.plan_id; end if;
  v_role := public.starter_access(_tenant, v_plan.employee_id);
  if v.id is null or v_role is null or v_role not in ('admin', 'manager') or (_held_on is null and v_role <> 'admin') then
    raise exception 'NOT_AUTHORISED: that review is not yours to change' using errcode = 'P0001';
  end if;
  if _held_on is not null and (_held_on < v_plan.start_date or _held_on > public.starter_today(_tenant)) then
    raise exception 'STARTER_INVALID: the date held must be on or after the start date and not in the future' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('starter_plan:' || v.plan_id::text, 0));
  select r.* into v from public.employee_probation_reviews r where r.id = _review;
  if v.held_on is not distinct from _held_on then return; end if;
  if v.version <> _version or v.removed_at is not null then
    raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001';
  end if;
  if v.held_on is not null and v_role <> 'admin' then
    raise exception 'STARTER_REVIEW_HELD: a review that was held is kept as it is' using errcode = 'P0001';
  end if;
  if _held_on is null then
    update public.employee_probation_reviews r set held_on = null, held_recorded_by = null, held_recorded_by_name = null, version = r.version + 1 where r.id = _review;
    perform public.starter_event(_tenant, v.plan_id, 'review_held_cleared', v.label);
  else
    update public.employee_probation_reviews r set held_on = _held_on, held_recorded_by = auth.uid(), held_recorded_by_name = public.starter_actor_name(_tenant), version = r.version + 1 where r.id = _review;
    perform public.starter_event(_tenant, v.plan_id, 'review_held', v.label || ' ' || to_char(_held_on, 'DD/MM/YYYY'));
  end if;
end $function$;

-- An explicit outcome recorded by HR/admin. History only: it never changes the person's status, login or access.
create or replace function public.record_probation_decision(_tenant uuid, _plan uuid, _outcome text, _decided_on date, _next_review_on date, _version integer, _request uuid) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare v public.employee_onboarding_plans; v_old public.employee_probation_decisions; v_id uuid; v_rev integer;
begin
  if not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can record a probation outcome' using errcode = 'P0001';
  end if;
  if _request is null then raise exception 'STARTER_DECISION: choose an outcome and a date' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('starter_plan:' || _plan::text, 0));
  select * into v from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.id = _plan;
  if not found then raise exception 'STARTER_NOT_FOUND: that onboarding plan is not available' using errcode = 'P0001'; end if;
  select * into v_old from public.employee_probation_decisions d where d.tenant_id = _tenant and d.request_id = _request;
  if found then
    if v_old.plan_id = _plan then return v_old.id; end if;
    raise exception 'STARTER_DECISION: that request has already been used' using errcode = 'P0001';
  end if;
  if not v.probation then raise exception 'STARTER_NO_PROBATION: this plan has no probation' using errcode = 'P0001'; end if;
  if v.version <> _version then raise exception 'STARTER_STALE: this was changed by someone else' using errcode = 'P0001'; end if;
  if _outcome is null or _outcome not in ('passed','extended','unsuccessful') or _decided_on is null
     or _decided_on < v.start_date or _decided_on > public.starter_today(_tenant) then
    raise exception 'STARTER_DECISION: choose an outcome and a date on or after the start date, not in the future' using errcode = 'P0001';
  end if;
  if (_outcome = 'extended') <> (_next_review_on is not null)
     or (_next_review_on is not null and (_next_review_on <= _decided_on or _next_review_on > _decided_on + 366)) then
    raise exception 'STARTER_DECISION: an extension needs the next review date, after the decision and within a year; other outcomes have none' using errcode = 'P0001';
  end if;
  select coalesce(max(d.revision), 0) + 1 into v_rev from public.employee_probation_decisions d where d.tenant_id = _tenant and d.plan_id = _plan;
  insert into public.employee_probation_decisions (tenant_id, plan_id, revision, outcome, decided_on, next_review_on, recorded_by, recorded_by_name, request_id)
  values (_tenant, _plan, v_rev, _outcome, _decided_on, _next_review_on, auth.uid(), public.starter_actor_name(_tenant), _request) returning id into v_id;
  if _outcome = 'extended' then
    insert into public.employee_probation_reviews (tenant_id, plan_id, label, due_on, created_by) values (_tenant, _plan, 'Probation review', _next_review_on, auth.uid());
  else
    update public.employee_probation_reviews r set removed_at = now(), version = r.version + 1
    where r.tenant_id = _tenant and r.plan_id = _plan and r.removed_at is null and r.held_on is null;
  end if;
  update public.employee_onboarding_plans p set version = p.version + 1 where p.id = _plan;
  perform public.starter_event(_tenant, _plan, 'decision_recorded', _outcome);
  return v_id;
end $function$;

-- The one read. Scope is decided here: every plan for an Owner/Admin, active direct reports for a current line manager,
-- and separately the caller's own starter tasks and review dates. Outcomes and history go to Owner/Admins only.
create or replace function public.employee_onboarding(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_me uuid; v_admin boolean; v_plans jsonb; v_mine jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: onboarding is not available to you in this business' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  v_me := public.flag_me(_tenant);

  select coalesce(jsonb_agg(x.j order by x.start_date desc, lower(x.full_name), x.id), '[]'::jsonb) into v_plans
  from (
    select p.id, p.start_date, e.full_name,
      jsonb_build_object('id', p.id, 'employee_id', e.id, 'full_name', e.full_name, 'job_title', e.job_title, 'active', e.active,
        'start_date', p.start_date, 'probation', p.probation, 'version', p.version,
        'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'stage', t.stage, 'category', t.category, 'title', t.title, 'owner', t.owner,
            'due_on', t.due_on, 'completed_at', t.completed_at, 'completed_by_name', t.completed_by_name, 'version', t.version) order by t.due_on, t.sort, t.id)
          from public.employee_onboarding_tasks t where t.tenant_id = _tenant and t.plan_id = p.id and t.removed_at is null), '[]'::jsonb),
        'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'due_on', r.due_on, 'held_on', r.held_on, 'version', r.version) order by r.due_on, r.id)
          from public.employee_probation_reviews r where r.tenant_id = _tenant and r.plan_id = p.id and r.removed_at is null), '[]'::jsonb))
      || case when v_admin then jsonb_build_object(
        'decisions', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'revision', d.revision, 'outcome', d.outcome, 'decided_on', d.decided_on,
            'next_review_on', d.next_review_on, 'recorded_by_name', d.recorded_by_name, 'created_at', d.created_at) order by d.revision desc)
          from public.employee_probation_decisions d where d.tenant_id = _tenant and d.plan_id = p.id), '[]'::jsonb),
        'events', coalesce((select jsonb_agg(jsonb_build_object('action', ev.action, 'detail', ev.detail, 'actor_name', ev.actor_name, 'created_at', ev.created_at) order by ev.seq desc)
          from (select * from public.employee_onboarding_events ev0 where ev0.tenant_id = _tenant and ev0.plan_id = p.id order by ev0.seq desc limit 30) ev), '[]'::jsonb))
        else '{}'::jsonb end as j
    from public.employee_onboarding_plans p
    join public.employees e on e.tenant_id = p.tenant_id and e.id = p.employee_id
    where p.tenant_id = _tenant
      and (v_admin or (v_me is not null and e.active and e.id <> v_me and exists (
        select 1 from public.line_managers lm where lm.tenant_id = _tenant and lm.employee_id = e.id and lm.manager_employee_id = v_me)))
  ) x;

  if v_me is not null then
    select jsonb_build_object('id', p.id, 'start_date', p.start_date,
      'tasks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'stage', t.stage, 'category', t.category, 'title', t.title, 'owner', t.owner,
          'due_on', t.due_on, 'completed_at', t.completed_at, 'completed_by_name', t.completed_by_name, 'version', t.version) order by t.due_on, t.sort, t.id)
        from public.employee_onboarding_tasks t where t.tenant_id = _tenant and t.plan_id = p.id and t.removed_at is null and t.owner = 'starter'), '[]'::jsonb),
      'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'due_on', r.due_on, 'held_on', r.held_on, 'version', r.version) order by r.due_on, r.id)
        from public.employee_probation_reviews r where r.tenant_id = _tenant and r.plan_id = p.id and r.removed_at is null), '[]'::jsonb))
    into v_mine
    from public.employee_onboarding_plans p where p.tenant_id = _tenant and p.employee_id = v_me;
  end if;

  return jsonb_build_object('role', case when v_admin then 'admin' when jsonb_array_length(v_plans) > 0 then 'manager' else 'none' end,
    'me', v_me, 'plans', v_plans, 'mine', v_mine);
end $function$;

revoke all on function public.guard_starter_history(), public.starter_today(uuid), public.starter_access(uuid, uuid), public.starter_actor_name(uuid),
  public.starter_event(uuid, uuid, text, text), public.starter_check_new(uuid, date, boolean, integer[], uuid),
  public.starter_build_plan(uuid, uuid, date, boolean, integer[], uuid) from public, anon, authenticated;
revoke all on function public.start_employee_onboarding(uuid, uuid, date, boolean, integer[], uuid),
  public.add_employee_with_onboarding(uuid, text, text, text, date, boolean, integer[], uuid),
  public.save_onboarding_task(uuid, uuid, uuid, text, text, text, text, date, integer),
  public.remove_onboarding_task(uuid, uuid, integer),
  public.set_onboarding_task_done(uuid, uuid, boolean, integer),
  public.set_onboarding_probation(uuid, uuid, boolean, integer),
  public.save_probation_review(uuid, uuid, uuid, text, date, integer),
  public.remove_probation_review(uuid, uuid, integer),
  public.set_probation_review_held(uuid, uuid, date, integer),
  public.record_probation_decision(uuid, uuid, text, date, date, integer, uuid),
  public.employee_onboarding(uuid) from public, anon;
grant execute on function public.start_employee_onboarding(uuid, uuid, date, boolean, integer[], uuid),
  public.add_employee_with_onboarding(uuid, text, text, text, date, boolean, integer[], uuid),
  public.save_onboarding_task(uuid, uuid, uuid, text, text, text, text, date, integer),
  public.remove_onboarding_task(uuid, uuid, integer),
  public.set_onboarding_task_done(uuid, uuid, boolean, integer),
  public.set_onboarding_probation(uuid, uuid, boolean, integer),
  public.save_probation_review(uuid, uuid, uuid, text, date, integer),
  public.remove_probation_review(uuid, uuid, integer),
  public.set_probation_review_held(uuid, uuid, date, integer),
  public.record_probation_decision(uuid, uuid, text, date, date, integer, uuid),
  public.employee_onboarding(uuid) to authenticated, service_role;