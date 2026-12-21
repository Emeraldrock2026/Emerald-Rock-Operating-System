-- Phase 5: performance and development. Existing check-ins, actions and reviews are kept as they are; nothing recorded before this is shared with a line manager.
alter table public.check_ins
  add column meeting_type text not null default 'check_in' check (meeting_type in ('check_in', 'development', 'support', 'quarterly_review')),
  add column shared_manager_id uuid;
alter table public.performance_reviews
  add column shared_manager_id uuid,
  add column upward_feedback text not null default '' check (length(upward_feedback) <= 5000),
  add column upward_at timestamptz;
create index check_ins_shared_manager_idx on public.check_ins (tenant_id, shared_manager_id);
create index performance_reviews_shared_manager_idx on public.performance_reviews (tenant_id, shared_manager_id);

-- The person's current line manager, when both are active and the manager has an active login in this business.
create or replace function public.perf_current_manager(_tenant uuid, _employee uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select lm.manager_employee_id from public.line_managers lm
  join public.employees m on m.tenant_id = lm.tenant_id and m.id = lm.manager_employee_id
  join public.employees e on e.tenant_id = lm.tenant_id and e.id = lm.employee_id
  where lm.tenant_id = _tenant and lm.employee_id = _employee and lm.employee_id <> lm.manager_employee_id
    and m.active and e.active and m.user_id is not null
    and exists (select 1 from public.tenant_memberships tm where tm.tenant_id = _tenant and tm.user_id = m.user_id and tm.status = 'active')
$$;
create or replace function public.perf_is_manager(_tenant uuid, _employee uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.is_active_member(_tenant) and exists (
    select 1 from public.employees m where m.tenant_id = _tenant and m.id = public.perf_current_manager(_tenant, _employee) and m.user_id = auth.uid()), false)
$$;
-- A record is open to the caller as manager only when it was shared with them when created and they are still the current manager.
create or replace function public.perf_shared_with_me(_tenant uuid, _employee uuid, _shared uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(_shared is not null and public.perf_is_manager(_tenant, _employee) and _shared = public.perf_current_manager(_tenant, _employee), false)
$$;
create or replace function public.perf_role(_tenant uuid, _employee uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null or _employee is null then null
    when public.hr_self(_tenant, _employee) then 'self'
    when public.hr_admin(_tenant) and exists (select 1 from public.employees e where e.id = _employee and e.tenant_id = _tenant) then 'admin'
    when public.perf_is_manager(_tenant, _employee) then 'manager'
    else null end
$$;
revoke execute on function public.perf_current_manager(uuid, uuid), public.perf_is_manager(uuid, uuid), public.perf_shared_with_me(uuid, uuid, uuid), public.perf_role(uuid, uuid) from public, anon, authenticated;

-- Sharing is decided once, when a record is created through the functions below, and never changed afterwards.
create or replace function public.guard_check_in_share() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('erc.perf_fn', true), '') = '1' then
      new.shared_manager_id := public.perf_current_manager(new.tenant_id, new.employee_id);
    else
      new.shared_manager_id := null;
    end if;
  else
    new.shared_manager_id := old.shared_manager_id;
  end if;
  return new;
end $$;
create trigger check_ins_share before insert or update on public.check_ins for each row execute function public.guard_check_in_share();

create or replace function public.guard_performance_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_self boolean := public.hr_self(new.tenant_id, new.employee_id);
  v_admin boolean := public.hr_admin(new.tenant_id);
  v_manager boolean;
  v_reflection boolean;
  v_feedback boolean;
  v_upward boolean;
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('erc.perf_fn', true), '') = '1' then
      new.shared_manager_id := public.perf_current_manager(new.tenant_id, new.employee_id);
    else
      new.shared_manager_id := null;
    end if;
  else
    new.shared_manager_id := old.shared_manager_id;
  end if;
  if auth.uid() is null then return new; end if;
  v_manager := public.perf_shared_with_me(new.tenant_id, new.employee_id, new.shared_manager_id);
  if tg_op = 'INSERT' then
    v_reflection := new.employee_reflection <> '';
    v_upward := new.upward_feedback <> '';
    v_feedback := new.manager_feedback <> '' or new.agreed_goals <> '' or new.status <> 'open';
    new.reflection_by := null; new.reflection_at := null; new.feedback_by := null; new.feedback_at := null; new.completed_at := null; new.upward_at := null;
  else
    if new.review_year <> old.review_year or new.review_quarter <> old.review_quarter then
      raise exception 'HR_IMMUTABLE: a review keeps its year and quarter' using errcode = 'P0001';
    end if;
    v_reflection := new.employee_reflection is distinct from old.employee_reflection;
    v_upward := new.upward_feedback is distinct from old.upward_feedback;
    v_feedback := new.manager_feedback is distinct from old.manager_feedback or new.agreed_goals is distinct from old.agreed_goals or new.status is distinct from old.status;
    new.reflection_by := old.reflection_by; new.reflection_at := old.reflection_at;
    new.feedback_by := old.feedback_by; new.feedback_at := old.feedback_at; new.completed_at := old.completed_at; new.upward_at := old.upward_at;
    if (v_reflection or v_upward) and old.status = 'completed' then
      raise exception 'REVIEW_COMPLETED: this review is completed; ask for it to be reopened' using errcode = 'P0001';
    end if;
  end if;
  if v_reflection or v_upward then
    if not v_self then
      raise exception 'REVIEW_AUTHOR: only the person themselves can write their reflection and their feedback for their manager' using errcode = 'P0001';
    end if;
    if v_reflection then new.reflection_by := auth.uid(); new.reflection_at := now(); end if;
    if v_upward then new.upward_at := now(); end if;
  end if;
  if v_feedback then
    if not (v_admin or v_manager) or v_self then
      raise exception 'REVIEW_AUTHOR: feedback, agreed goals and completion are recorded by the line manager or another Owner/Admin' using errcode = 'P0001';
    end if;
    new.feedback_by := auth.uid(); new.feedback_at := now();
    new.completed_at := case when new.status = 'completed' then now() else null end;
  end if;
  return new;
end $$;

-- ---- Personal development plan: owned by the person, read by their current line manager and Owner/Admins ----
create table public.development_plans (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  direction text not null default '' check (length(direction) <= 500),
  next_steps text not null default '' check (length(next_steps) <= 2000),
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
revoke all on public.development_plans from public, anon, authenticated;
grant all on public.development_plans to service_role;
alter table public.development_plans enable row level security;

create table public.development_goals (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  objective text not null check (length(btrim(objective)) between 1 and 300),
  success_measure text not null default '' check (length(success_measure) <= 500),
  target_on date,
  support_needed text not null default '' check (length(support_needed) <= 500),
  progress_note text not null default '' check (length(progress_note) <= 1000),
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'achieved', 'paused', 'dropped')),
  training_record_id uuid references public.training_records(id) on delete restrict,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create index development_goals_owner_idx on public.development_goals (tenant_id, employee_id);
create index development_goals_training_idx on public.development_goals (training_record_id);
revoke all on public.development_goals from public, anon, authenticated;
grant all on public.development_goals to service_role;
alter table public.development_goals enable row level security;

-- ---- Conversations ----
create or replace function public.save_meeting(_tenant uuid, _employee uuid, _meeting uuid, _type text, _scheduled_for date, _status text, _held_on date, _notes text, _version integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_role text := public.perf_role(_tenant, _employee); c public.check_ins; v_notes text := coalesce(_notes, ''); v_held date;
begin
  if v_role is null then raise exception 'NOT_AUTHORISED: you cannot record conversations for this person' using errcode = 'P0001'; end if;
  if _meeting is null or _version is null or _scheduled_for is null or _type is null or _type not in ('check_in', 'development', 'support', 'quarterly_review')
     or _status is null or _status not in ('scheduled', 'held', 'cancelled') then
    raise exception 'PERF_INVALID: choose the kind of conversation, its date and its status' using errcode = 'P0001';
  end if;
  v_held := case when _status = 'held' then coalesce(_held_on, _scheduled_for) end;
  if v_held is not null and v_held > public.tenant_today(_tenant) then
    raise exception 'PERF_BAD_DATES: a conversation cannot be marked as held on a future date' using errcode = 'P0001';
  end if;
  select * into c from public.check_ins x where x.id = _meeting for update;
  if found then
    if c.tenant_id <> _tenant or c.employee_id <> _employee or (v_role = 'manager' and not public.perf_shared_with_me(_tenant, _employee, c.shared_manager_id)) then
      raise exception 'NOT_AUTHORISED: that conversation is not shared with you' using errcode = 'P0001';
    end if;
    if _version = 0 then return c.id; end if;
    if c.version <> _version then raise exception 'STALE_RECORD: someone else changed this conversation' using errcode = 'P0001'; end if;
    if length(v_notes) > 2000 and v_notes is distinct from c.notes then
      raise exception 'PERF_NOTES_LONG: keep shared notes to 2,000 characters' using errcode = 'P0001';
    end if;
    update public.check_ins set meeting_type = _type, scheduled_for = _scheduled_for, status = _status, held_on = v_held, notes = v_notes where id = c.id;
    return c.id;
  end if;
  if _version <> 0 then raise exception 'STALE_RECORD: that conversation no longer exists' using errcode = 'P0001'; end if;
  if length(v_notes) > 2000 then raise exception 'PERF_NOTES_LONG: keep shared notes to 2,000 characters' using errcode = 'P0001'; end if;
  perform set_config('erc.perf_fn', '1', true);
  insert into public.check_ins (id, tenant_id, employee_id, meeting_type, scheduled_for, status, held_on, notes)
  values (_meeting, _tenant, _employee, _type, _scheduled_for, _status, v_held, v_notes);
  perform set_config('erc.perf_fn', '', true);
  return _meeting;
end $$;

create or replace function public.save_meeting_action(_tenant uuid, _meeting uuid, _action uuid, _description text, _owner text, _due_on date, _done boolean, _version integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.check_ins; a public.check_in_actions; v_role text; v_text text := btrim(coalesce(_description, ''));
begin
  select * into c from public.check_ins x where x.id = _meeting and x.tenant_id = _tenant;
  if found then v_role := public.perf_role(_tenant, c.employee_id); end if;
  if v_role is null or (v_role = 'manager' and not public.perf_shared_with_me(_tenant, c.employee_id, c.shared_manager_id)) then
    raise exception 'NOT_AUTHORISED: that conversation is not shared with you' using errcode = 'P0001';
  end if;
  if _action is null or _version is null or length(v_text) not between 1 and 1000 or _owner is null or _owner not in ('employee', 'manager') then
    raise exception 'PERF_INVALID: say what the action is and who owns it' using errcode = 'P0001';
  end if;
  select * into a from public.check_in_actions x where x.id = _action for update;
  if found then
    if a.tenant_id <> _tenant or a.check_in_id <> c.id then raise exception 'NOT_AUTHORISED: that action belongs to another conversation' using errcode = 'P0001'; end if;
    if _version = 0 then return a.id; end if;
    if a.version <> _version then raise exception 'STALE_RECORD: someone else changed this action' using errcode = 'P0001'; end if;
    update public.check_in_actions set description = v_text, owner = _owner, due_on = _due_on, done = coalesce(_done, false) where id = a.id;
    return a.id;
  end if;
  if _version <> 0 then raise exception 'STALE_RECORD: that action no longer exists' using errcode = 'P0001'; end if;
  insert into public.check_in_actions (id, tenant_id, employee_id, check_in_id, description, owner, due_on, done)
  values (_action, _tenant, c.employee_id, c.id, v_text, _owner, _due_on, coalesce(_done, false));
  return _action;
end $$;

-- ---- Quarterly reviews ----
create or replace function public.start_review(_tenant uuid, _employee uuid, _year integer, _quarter integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_role text := public.perf_role(_tenant, _employee); r public.performance_reviews; v_id uuid;
begin
  if v_role is null then raise exception 'NOT_AUTHORISED: you cannot start a review for this person' using errcode = 'P0001'; end if;
  if _year is null or _year not between 2000 and 2100 or _quarter is null or _quarter not between 1 and 4 then
    raise exception 'PERF_INVALID: choose a year and a quarter' using errcode = 'P0001';
  end if;
  select * into r from public.performance_reviews x where x.tenant_id = _tenant and x.employee_id = _employee and x.review_year = _year and x.review_quarter = _quarter;
  if found then
    if v_role = 'manager' and not public.perf_shared_with_me(_tenant, _employee, r.shared_manager_id) then
      raise exception 'PERF_REVIEW_PRIVATE: a review for that quarter already exists and is not shared with you' using errcode = 'P0001';
    end if;
    return r.id;
  end if;
  perform set_config('erc.perf_fn', '1', true);
  insert into public.performance_reviews (tenant_id, employee_id, review_year, review_quarter) values (_tenant, _employee, _year, _quarter) returning id into v_id;
  perform set_config('erc.perf_fn', '', true);
  return v_id;
end $$;

create or replace function public.save_review_reflection(_tenant uuid, _review uuid, _reflection text, _upward text, _version integer)
returns void language plpgsql security definer set search_path = public as $$
declare r public.performance_reviews;
begin
  select * into r from public.performance_reviews x where x.id = _review and x.tenant_id = _tenant for update;
  if not found or not coalesce(public.hr_self(_tenant, r.employee_id), false) then
    raise exception 'NOT_AUTHORISED: only the person themselves can write their reflection' using errcode = 'P0001';
  end if;
  if r.version <> _version then raise exception 'STALE_RECORD: someone else changed this review' using errcode = 'P0001'; end if;
  if length(coalesce(_reflection, '')) > 10000 or length(coalesce(_upward, '')) > 5000 then raise exception 'PERF_INVALID: that is too long to save' using errcode = 'P0001'; end if;
  update public.performance_reviews set employee_reflection = coalesce(_reflection, ''), upward_feedback = coalesce(_upward, '') where id = r.id;
end $$;

create or replace function public.save_review_feedback(_tenant uuid, _review uuid, _feedback text, _goals text, _status text, _version integer)
returns void language plpgsql security definer set search_path = public as $$
declare r public.performance_reviews; v_role text;
begin
  select * into r from public.performance_reviews x where x.id = _review and x.tenant_id = _tenant for update;
  if found then v_role := public.perf_role(_tenant, r.employee_id); end if;
  if v_role is null or v_role = 'self' or (v_role = 'manager' and not public.perf_shared_with_me(_tenant, r.employee_id, r.shared_manager_id)) then
    raise exception 'NOT_AUTHORISED: feedback is recorded by the line manager or another Owner/Admin' using errcode = 'P0001';
  end if;
  if r.version <> _version then raise exception 'STALE_RECORD: someone else changed this review' using errcode = 'P0001'; end if;
  if _status is null or _status not in ('open', 'completed') or length(coalesce(_feedback, '')) > 10000 or length(coalesce(_goals, '')) > 10000 then
    raise exception 'PERF_INVALID: that could not be saved' using errcode = 'P0001';
  end if;
  update public.performance_reviews set manager_feedback = coalesce(_feedback, ''), agreed_goals = coalesce(_goals, ''), status = _status where id = r.id;
end $$;

-- ---- Development plan and objectives: the person only ----
create or replace function public.save_development_plan(_tenant uuid, _employee uuid, _direction text, _next_steps text, _version integer)
returns void language plpgsql security definer set search_path = public as $$
declare p public.development_plans;
begin
  if auth.uid() is null or not coalesce(public.hr_self(_tenant, _employee), false) then
    raise exception 'NOT_AUTHORISED: only the person themselves can change their development plan' using errcode = 'P0001';
  end if;
  if length(coalesce(_direction, '')) > 500 or length(coalesce(_next_steps, '')) > 2000 then raise exception 'PERF_INVALID: that is too long to save' using errcode = 'P0001'; end if;
  select * into p from public.development_plans x where x.tenant_id = _tenant and x.employee_id = _employee for update;
  if found then
    if p.version <> coalesce(_version, -1) then raise exception 'STALE_RECORD: the plan changed since it was opened' using errcode = 'P0001'; end if;
    update public.development_plans set direction = btrim(coalesce(_direction, '')), next_steps = btrim(coalesce(_next_steps, '')), version = p.version + 1, updated_at = now(), updated_by = auth.uid()
    where tenant_id = _tenant and employee_id = _employee;
  else
    if coalesce(_version, -1) <> 0 then raise exception 'STALE_RECORD: the plan changed since it was opened' using errcode = 'P0001'; end if;
    insert into public.development_plans (tenant_id, employee_id, direction, next_steps, updated_by) values (_tenant, _employee, btrim(coalesce(_direction, '')), btrim(coalesce(_next_steps, '')), auth.uid());
  end if;
end $$;

create or replace function public.save_development_goal(_tenant uuid, _employee uuid, _goal uuid, _objective text, _measure text, _target_on date, _support text, _progress text, _status text, _training uuid, _version integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare g public.development_goals; v_obj text := btrim(coalesce(_objective, ''));
begin
  if auth.uid() is null or not coalesce(public.hr_self(_tenant, _employee), false) then
    raise exception 'NOT_AUTHORISED: only the person themselves can change their objectives' using errcode = 'P0001';
  end if;
  if _goal is null or _version is null or length(v_obj) not between 1 and 300 or length(coalesce(_measure, '')) > 500 or length(coalesce(_support, '')) > 500
     or length(coalesce(_progress, '')) > 1000 or _status is null or _status not in ('not_started', 'in_progress', 'achieved', 'paused', 'dropped') then
    raise exception 'PERF_INVALID: give the objective and check the lengths' using errcode = 'P0001';
  end if;
  if _training is not null and not exists (select 1 from public.training_records t where t.id = _training and t.tenant_id = _tenant and t.employee_id = _employee
      and t.kind in ('course', 'certification') and t.status <> 'cancelled') then
    raise exception 'PERF_TRAINING_LINK: choose one of your own courses or certificates' using errcode = 'P0001';
  end if;
  select * into g from public.development_goals x where x.id = _goal for update;
  if found then
    if g.tenant_id <> _tenant or g.employee_id <> _employee then raise exception 'NOT_AUTHORISED: that objective belongs to someone else' using errcode = 'P0001'; end if;
    if _version = 0 then return g.id; end if;
    if g.version <> _version then raise exception 'STALE_RECORD: the objective changed since it was opened' using errcode = 'P0001'; end if;
    update public.development_goals set objective = v_obj, success_measure = btrim(coalesce(_measure, '')), target_on = _target_on, support_needed = btrim(coalesce(_support, '')),
      progress_note = btrim(coalesce(_progress, '')), status = _status, training_record_id = _training, version = g.version + 1, updated_at = now(), updated_by = auth.uid() where id = g.id;
    return g.id;
  end if;
  if _version <> 0 then raise exception 'STALE_RECORD: that objective no longer exists' using errcode = 'P0001'; end if;
  insert into public.development_goals (id, tenant_id, employee_id, objective, success_measure, target_on, support_needed, progress_note, status, training_record_id, created_by, updated_by)
  values (_goal, _tenant, _employee, v_obj, btrim(coalesce(_measure, '')), _target_on, btrim(coalesce(_support, '')), btrim(coalesce(_progress, '')), _status, _training, auth.uid(), auth.uid());
  return _goal;
end $$;

-- ---- Reads ----
create or replace function public.performance_person(_tenant uuid, _employee uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.perf_role(_tenant, _employee); v_mgr uuid; v_open boolean;
begin
  if v_role is null then raise exception 'NOT_AUTHORISED: these records are shared only with the person, their current line manager and Owner/Admins' using errcode = 'P0001'; end if;
  v_mgr := public.perf_current_manager(_tenant, _employee);
  v_open := v_role <> 'manager';
  return jsonb_build_object(
    'viewer', v_role, 'today', public.tenant_today(_tenant),
    'employee', (select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'job_title', e.job_title, 'active', e.active) from public.employees e where e.id = _employee and e.tenant_id = _tenant),
    'manager', (select jsonb_build_object('id', m.id, 'full_name', m.full_name) from public.employees m where m.id = v_mgr),
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'meeting_type', c.meeting_type, 'scheduled_for', c.scheduled_for, 'status', c.status, 'held_on', c.held_on,
        'notes', c.notes, 'version', c.version, 'shared', c.shared_manager_id is not null and c.shared_manager_id = v_mgr,
        'shared_name', (select s.full_name from public.employees s where s.id = c.shared_manager_id)) order by c.scheduled_for desc, c.id)
      from public.check_ins c where c.tenant_id = _tenant and c.employee_id = _employee and (v_open or (c.shared_manager_id is not null and c.shared_manager_id = v_mgr))), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'check_in_id', a.check_in_id, 'description', a.description, 'owner', a.owner, 'due_on', a.due_on,
        'done', a.done, 'done_on', a.done_on, 'version', a.version) order by a.created_at, a.id)
      from public.check_in_actions a join public.check_ins c on c.id = a.check_in_id
      where a.tenant_id = _tenant and a.employee_id = _employee and (v_open or (c.shared_manager_id is not null and c.shared_manager_id = v_mgr))), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'review_year', r.review_year, 'review_quarter', r.review_quarter, 'status', r.status,
        'employee_reflection', r.employee_reflection, 'upward_feedback', r.upward_feedback, 'manager_feedback', r.manager_feedback, 'agreed_goals', r.agreed_goals,
        'completed_at', r.completed_at, 'version', r.version, 'shared', r.shared_manager_id is not null and r.shared_manager_id = v_mgr,
        'shared_name', (select s.full_name from public.employees s where s.id = r.shared_manager_id)) order by r.review_year desc, r.review_quarter desc)
      from public.performance_reviews r where r.tenant_id = _tenant and r.employee_id = _employee and (v_open or (r.shared_manager_id is not null and r.shared_manager_id = v_mgr))), '[]'::jsonb),
    'plan', (select jsonb_build_object('direction', p.direction, 'next_steps', p.next_steps, 'version', p.version) from public.development_plans p where p.tenant_id = _tenant and p.employee_id = _employee),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'objective', g.objective, 'success_measure', g.success_measure, 'target_on', g.target_on, 'support_needed', g.support_needed,
        'progress_note', g.progress_note, 'status', g.status, 'version', g.version,
        'training', (select jsonb_build_object('id', t.id, 'title', t.title, 'kind', t.kind, 'status', t.status, 'completed_on', t.completed_on, 'expires_on', t.expires_on)
          from public.training_records t where t.id = g.training_record_id and t.status <> 'cancelled')) order by g.created_at, g.id)
      from public.development_goals g where g.tenant_id = _tenant and g.employee_id = _employee), '[]'::jsonb),
    'training', case when v_role = 'self' then coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', t.kind, 'status', t.status) order by t.title, t.id)
      from public.training_records t where t.tenant_id = _tenant and t.employee_id = _employee and t.kind in ('course', 'certification') and t.status <> 'cancelled'), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- Overview for Owner/Admins (every active person) and current line managers (their active direct reports, shared records only).
create or replace function public.performance_overview(_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean; v_me uuid; v_today date; v_q integer; v_y integer;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: sign in to this business first' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  select e.id into v_me from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid() and e.active;
  v_today := public.tenant_today(_tenant); v_q := extract(quarter from v_today)::int; v_y := extract(year from v_today)::int;
  return jsonb_build_object('today', v_today, 'me', v_me,
    'scope', case when v_admin then 'all' when exists (select 1 from public.employees e where e.tenant_id = _tenant and e.active and v_me is not null and public.perf_current_manager(_tenant, e.id) = v_me) then 'reports' else 'none' end,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'job_title', e.job_title,
        'manager_name', (select m.full_name from public.employees m where m.id = x.mgr),
        'scheduled', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'date', c.scheduled_for, 'type', c.meeting_type) order by c.scheduled_for, c.id)
          from public.check_ins c where c.tenant_id = _tenant and c.employee_id = e.id and c.status = 'scheduled' and (v_admin or c.shared_manager_id = v_me)), '[]'::jsonb),
        'last_held', (select max(c.held_on) from public.check_ins c where c.tenant_id = _tenant and c.employee_id = e.id and c.status = 'held' and (v_admin or c.shared_manager_id = v_me)),
        'actions', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'description', a.description, 'owner', a.owner, 'due_on', a.due_on) order by a.due_on nulls last, a.id)
          from public.check_in_actions a join public.check_ins c on c.id = a.check_in_id
          where a.tenant_id = _tenant and a.employee_id = e.id and not a.done and (v_admin or c.shared_manager_id = v_me)), '[]'::jsonb),
        'goals', coalesce((select jsonb_agg(jsonb_build_object('status', g.status, 'target_on', g.target_on) order by g.id)
          from public.development_goals g where g.tenant_id = _tenant and g.employee_id = e.id and g.status <> 'dropped'), '[]'::jsonb),
        'review', (select r.status from public.performance_reviews r where r.tenant_id = _tenant and r.employee_id = e.id and r.review_year = v_y and r.review_quarter = v_q
          and (v_admin or r.shared_manager_id = v_me))) order by e.full_name, e.id)
      from public.employees e cross join lateral (select public.perf_current_manager(_tenant, e.id) as mgr) x
      where e.tenant_id = _tenant and e.active and (v_admin or (v_me is not null and x.mgr = v_me))), '[]'::jsonb));
end $$;

revoke execute on function public.guard_check_in_share() from public, anon, authenticated;
revoke execute on function public.save_meeting(uuid, uuid, uuid, text, date, text, date, text, integer), public.save_meeting_action(uuid, uuid, uuid, text, text, date, boolean, integer),
  public.start_review(uuid, uuid, integer, integer), public.save_review_reflection(uuid, uuid, text, text, integer), public.save_review_feedback(uuid, uuid, text, text, text, integer),
  public.save_development_plan(uuid, uuid, text, text, integer), public.save_development_goal(uuid, uuid, uuid, text, text, date, text, text, text, uuid, integer),
  public.performance_person(uuid, uuid), public.performance_overview(uuid) from public, anon;
grant execute on function public.save_meeting(uuid, uuid, uuid, text, date, text, date, text, integer), public.save_meeting_action(uuid, uuid, uuid, text, text, date, boolean, integer),
  public.start_review(uuid, uuid, integer, integer), public.save_review_reflection(uuid, uuid, text, text, integer), public.save_review_feedback(uuid, uuid, text, text, text, integer),
  public.save_development_plan(uuid, uuid, text, text, integer), public.save_development_goal(uuid, uuid, uuid, text, text, date, text, text, text, uuid, integer),
  public.performance_person(uuid, uuid), public.performance_overview(uuid) to authenticated;