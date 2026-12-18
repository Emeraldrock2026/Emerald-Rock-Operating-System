-- Time: weekly timesheets, approval and approved-only client worklog (ERC internal release 1).
-- Additive only. All writes go through the functions below; tables are read-only to signed-in users.

insert into public.modules (id, name, description, depends_on, sort_order, kind, built) values
  ('timesheets', 'Time', 'Weekly timesheets, approval and an approved-only client worklog.', '{clients_projects}', 4, 'business', true)
on conflict (id) do nothing;
insert into public.tenant_modules (tenant_id, module_id, enabled)
select t.id, 'timesheets', false from public.tenants t
on conflict do nothing;

alter table public.audit_log drop constraint audit_log_category_check;
alter table public.audit_log add constraint audit_log_category_check check (category = any (array['tenant','module','membership','employee','working_pattern','project','allocation','commercial','project_detail','template','client','timesheet']::text[]));

-- ============ Tables ============
create table public.timesheets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'returned')),
  generated_at timestamptz,
  submitted_at timestamptz,
  submitted_by uuid,
  decided_at timestamptz,
  decided_by uuid,
  return_reason text check (return_reason is null or length(return_reason) <= 2000),
  self_approved boolean not null default false,
  self_approval_reason text check (self_approval_reason is null or length(self_approval_reason) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, employee_id, week_start),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check (not self_approved or (status = 'approved' and length(btrim(coalesce(self_approval_reason, ''))) > 0))
);
create index timesheets_status_idx on public.timesheets (tenant_id, status, week_start);
grant select on public.timesheets to authenticated;
grant all on public.timesheets to service_role;
alter table public.timesheets enable row level security;
create trigger timesheets_stamp_insert before insert on public.timesheets for each row execute function public.stamp_insert();
create trigger timesheets_stamp_update before update on public.timesheets for each row execute function public.stamp_update();

create table public.timesheet_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  timesheet_id uuid not null,
  work_date date not null,
  kind text not null check (kind in ('project_chargeable', 'project_non_chargeable', 'internal')),
  project_id uuid,
  internal_category text,
  planned_hours numeric(5,2) check (planned_hours is null or (planned_hours >= 0 and planned_hours <= 24)),
  actual_hours numeric(5,2) not null default 0 check (actual_hours >= 0 and actual_hours <= 24),
  source_allocation_id uuid,
  private_note text not null default '' check (length(private_note) <= 2000),
  client_narrative text not null default '' check (length(client_narrative) <= 2000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, timesheet_id) references public.timesheets (tenant_id, id) on delete restrict,
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete restrict,
  unique (timesheet_id, source_allocation_id),
  check (
    (kind = 'internal' and project_id is null
      and internal_category in ('admin', 'business_development', 'training', 'management', 'leave', 'other'))
    or (kind <> 'internal' and project_id is not null and internal_category is null)
  )
);
create index timesheet_lines_sheet_idx on public.timesheet_lines (tenant_id, timesheet_id, work_date);
create index timesheet_lines_project_idx on public.timesheet_lines (tenant_id, project_id, work_date);
grant select on public.timesheet_lines to authenticated;
grant all on public.timesheet_lines to service_role;
alter table public.timesheet_lines enable row level security;
create trigger timesheet_lines_stamp_insert before insert on public.timesheet_lines for each row execute function public.stamp_insert();
create trigger timesheet_lines_stamp_update before update on public.timesheet_lines for each row execute function public.stamp_update();

create table public.timesheet_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  timesheet_id uuid not null,
  action text not null check (action in ('created', 'generated', 'saved', 'submitted', 'recalled', 'approved', 'self_approved', 'returned')),
  actor_id uuid,
  actor_email text,
  occurred_at timestamptz not null default now(),
  detail jsonb not null default '{}'::jsonb,
  foreign key (tenant_id, timesheet_id) references public.timesheets (tenant_id, id) on delete restrict
);
create index timesheet_events_sheet_idx on public.timesheet_events (tenant_id, timesheet_id, id);
grant select on public.timesheet_events to authenticated;
grant all on public.timesheet_events to service_role;
alter table public.timesheet_events enable row level security;
create trigger timesheet_events_append_only before update or delete on public.timesheet_events for each row execute function public.prevent_audit_change();

-- ============ Policies (read only; writes are functions) ============
create policy "People see their own timesheets; Owner/Admins see all"
  on public.timesheets for select to authenticated
  using (
    public.module_enabled(tenant_id, 'timesheets') and (
      public.is_tenant_admin(tenant_id)
      or (public.is_active_member(tenant_id) and employee_id = public.current_employee_id(tenant_id))
    )
  );
create policy "Timesheet lines follow their timesheet"
  on public.timesheet_lines for select to authenticated
  using (exists (select 1 from public.timesheets t where t.tenant_id = timesheet_lines.tenant_id and t.id = timesheet_lines.timesheet_id));
create policy "Timesheet history follows its timesheet"
  on public.timesheet_events for select to authenticated
  using (exists (select 1 from public.timesheets t where t.tenant_id = timesheet_events.tenant_id and t.id = timesheet_events.timesheet_id));

-- ============ Guards (apply to every writer, including privileged ones) ============
create or replace function public.guard_timesheet()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'TIMESHEET_LOCKED: only drafts can be removed' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'BAD_TRANSITION: a timesheet starts as a draft' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.status = 'approved' then
    raise exception 'TIMESHEET_LOCKED: approved timesheets cannot be changed' using errcode = 'P0001';
  end if;
  if new.employee_id <> old.employee_id or new.week_start <> old.week_start then
    raise exception 'IMMUTABLE: a timesheet cannot move to another person or week' using errcode = 'P0001';
  end if;
  if new.generated_at is distinct from old.generated_at and old.generated_at is not null then
    raise exception 'IMMUTABLE: planned work is brought in once per week' using errcode = 'P0001';
  end if;
  if new.status <> old.status and not (
       (old.status in ('draft', 'returned') and new.status = 'submitted')
    or (old.status = 'submitted' and new.status in ('draft', 'approved', 'returned'))
  ) then
    raise exception 'BAD_TRANSITION: a timesheet cannot go from % to %', old.status, new.status using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger timesheets_guard before insert or update or delete on public.timesheets for each row execute function public.guard_timesheet();

create or replace function public.guard_timesheet_line()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row public.timesheet_lines;
  v_sheet public.timesheets;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  select * into v_sheet from public.timesheets where tenant_id = v_row.tenant_id and id = v_row.timesheet_id;
  if not found then
    raise exception 'CROSS_TENANT_REFERENCE: timesheet not found in this business' using errcode = 'P0001';
  end if;
  if v_sheet.status not in ('draft', 'returned') then
    raise exception 'TIMESHEET_LOCKED: this timesheet has been submitted or approved' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.work_date < v_sheet.week_start or new.work_date > v_sheet.week_start + 6 then
    raise exception 'DATE_OUTSIDE_WEEK: the date must fall in the timesheet week' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    if new.timesheet_id <> old.timesheet_id
       or new.source_allocation_id is distinct from old.source_allocation_id
       or new.planned_hours is distinct from old.planned_hours then
      raise exception 'IMMUTABLE: planned hours and their source cannot be changed' using errcode = 'P0001';
    end if;
    if old.source_allocation_id is not null
       and (new.work_date <> old.work_date or new.project_id is distinct from old.project_id or new.kind = 'internal') then
      raise exception 'PLANNED_LINE_FIXED: planned work keeps its project and date' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger timesheet_lines_guard before insert or update or delete on public.timesheet_lines for each row execute function public.guard_timesheet_line();

create or replace function public.guard_timesheet_day_total()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select coalesce(sum(l.actual_hours), 0) from public.timesheet_lines l
      where l.timesheet_id = new.timesheet_id and l.work_date = new.work_date) > 24 then
    raise exception 'DAY_OVER_24: a day cannot hold more than 24 hours' using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger timesheet_lines_day_total after insert or update on public.timesheet_lines for each row execute function public.guard_timesheet_day_total();

create trigger timesheets_audit after insert or update or delete on public.timesheets for each row execute function public.write_audit('timesheet');
create trigger timesheet_lines_audit after insert or update or delete on public.timesheet_lines for each row execute function public.write_audit('timesheet');

-- ============ Helpers ============
-- The signed-in person's own employee record. Identity is never guessed from an email address.
create or replace function public.my_timesheet_employee(_tenant uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
  v_active boolean;
begin
  if auth.uid() is null
     or not coalesce(public.is_active_member(_tenant), false)
     or not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'NOT_AUTHORISED: Time is not available to you in this business' using errcode = 'P0001';
  end if;
  select e.id, e.active into v_id, v_active from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid();
  if v_id is null then
    raise exception 'NOT_LINKED: your login is not linked to a person record' using errcode = 'P0001';
  end if;
  if not coalesce(v_active, false) then
    raise exception 'EMPLOYEE_INACTIVE: your person record is inactive' using errcode = 'P0001';
  end if;
  return v_id;
end $$;

create or replace function public.log_timesheet_event(_tenant uuid, _timesheet uuid, _action text, _detail jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if auth.uid() is not null then
    select email into v_email from auth.users where id = auth.uid();
  end if;
  insert into public.timesheet_events (tenant_id, timesheet_id, action, actor_id, actor_email, detail)
  values (_tenant, _timesheet, _action, auth.uid(), v_email, coalesce(_detail, '{}'::jsonb));
end $$;

-- ============ Open a week, optionally bringing in planned work once ============
create or replace function public.open_timesheet(_tenant uuid, _week_start date, _generate boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_emp uuid;
  v_new uuid;
  v_sheet public.timesheets;
  v_n integer := 0;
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
      insert into public.timesheet_lines (tenant_id, timesheet_id, work_date, kind, project_id, planned_hours, actual_hours, source_allocation_id)
      select a.tenant_id, v_sheet.id, a.allocation_date, 'project_chargeable', a.project_id, a.hours, a.hours, a.id
      from public.allocations a
      where a.tenant_id = _tenant and a.employee_id = v_emp
        and a.allocation_date between _week_start and _week_start + 6
      order by a.allocation_date, a.created_at, a.id
      on conflict (timesheet_id, source_allocation_id) do nothing;
      get diagnostics v_n = row_count;
    end if;
    update public.timesheets set generated_at = now() where id = v_sheet.id;
    perform public.log_timesheet_event(_tenant, v_sheet.id, 'generated', jsonb_build_object('planned_lines', v_n));
  end if;
  return v_sheet.id;
end $$;

-- ============ Save the whole set of lines in one transaction ============
create or replace function public.save_timesheet(_timesheet uuid, _version integer, _lines jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_sheet public.timesheets;
  v_emp uuid;
  v_old public.timesheet_lines;
  r jsonb;
  v_id uuid;
  v_keep uuid[] := '{}';
  v_kind text;
  v_date date;
  v_hours numeric;
  v_project uuid;
  v_cat text;
  v_note text;
  v_narr text;
  v_status public.project_status;
  v_ver integer;
  v_total numeric;
begin
  select * into v_sheet from public.timesheets where id = _timesheet for update;
  if not found then
    raise exception 'NOT_AUTHORISED: timesheet not found' using errcode = 'P0001';
  end if;
  v_emp := public.my_timesheet_employee(v_sheet.tenant_id);
  if v_sheet.employee_id <> v_emp then
    raise exception 'NOT_AUTHORISED: you can only change your own timesheet' using errcode = 'P0001';
  end if;
  if v_sheet.status not in ('draft', 'returned') then
    raise exception 'TIMESHEET_LOCKED: this timesheet has been submitted or approved' using errcode = 'P0001';
  end if;
  if v_sheet.version is distinct from _version then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  if _lines is null or jsonb_typeof(_lines) <> 'array' or jsonb_array_length(_lines) > 200 then
    raise exception 'BAD_LINES: send up to 200 lines' using errcode = 'P0001';
  end if;

  for r in select value from jsonb_array_elements(_lines) loop
    v_kind := r->>'kind';
    v_date := (r->>'work_date')::date;
    v_hours := coalesce((r->>'actual_hours')::numeric, 0);
    v_project := nullif(r->>'project_id', '')::uuid;
    v_cat := nullif(r->>'internal_category', '');
    v_note := coalesce(r->>'private_note', '');
    v_narr := coalesce(r->>'client_narrative', '');
    if v_hours is null or v_hours < 0 or v_hours > 24 or v_hours <> round(v_hours, 2) then
      raise exception 'BAD_HOURS: hours must be between 0 and 24 with at most two decimal places' using errcode = 'P0001';
    end if;
    if v_kind is null or v_kind not in ('project_chargeable', 'project_non_chargeable', 'internal') then
      raise exception 'BAD_LINE: choose a type for every line' using errcode = 'P0001';
    end if;
    if v_kind = 'internal' then
      v_project := null;
    else
      v_cat := null;
      if v_project is null then
        raise exception 'BAD_LINE: choose a project for every project line' using errcode = 'P0001';
      end if;
    end if;

    v_id := nullif(r->>'id', '')::uuid;
    if v_id is not null then
      select * into v_old from public.timesheet_lines where id = v_id and timesheet_id = _timesheet;
      if not found then
        raise exception 'STALE_RECORD: a line no longer exists' using errcode = 'P0001';
      end if;
    end if;

    -- A project newly put on a line must be in this business, open for time and visible to the person.
    if v_project is not null and (v_id is null or v_old.project_id is distinct from v_project) then
      select p.status into v_status from public.projects p where p.tenant_id = v_sheet.tenant_id and p.id = v_project;
      if not found then
        raise exception 'CROSS_TENANT_REFERENCE: that project is not in this business' using errcode = 'P0001';
      end if;
      if v_status in ('draft', 'archived') then
        raise exception 'PROJECT_NOT_BOOKABLE: time cannot be recorded on % projects', v_status using errcode = 'P0001';
      end if;
      if not coalesce(public.is_tenant_manager(v_sheet.tenant_id), false)
         and not coalesce(public.employee_allocated_to(v_sheet.tenant_id, v_project), false) then
        raise exception 'PROJECT_NOT_YOURS: you can only record time on projects you are planned on' using errcode = 'P0001';
      end if;
    end if;

    if v_id is null then
      insert into public.timesheet_lines (tenant_id, timesheet_id, work_date, kind, project_id, internal_category, actual_hours, private_note, client_narrative)
      values (v_sheet.tenant_id, _timesheet, v_date, v_kind, v_project, v_cat, v_hours, v_note, v_narr)
      returning id into v_id;
    elsif v_old.work_date <> v_date or v_old.kind <> v_kind or v_old.project_id is distinct from v_project
          or v_old.internal_category is distinct from v_cat or v_old.actual_hours <> v_hours
          or v_old.private_note <> v_note or v_old.client_narrative <> v_narr then
      update public.timesheet_lines
      set work_date = v_date, kind = v_kind, project_id = v_project, internal_category = v_cat,
          actual_hours = v_hours, private_note = v_note, client_narrative = v_narr
      where id = v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  if exists (select 1 from public.timesheet_lines l
             where l.timesheet_id = _timesheet and not (l.id = any (v_keep)) and l.source_allocation_id is not null) then
    raise exception 'PLANNED_LINE_KEPT: planned work stays on the timesheet; set its hours to 0 instead' using errcode = 'P0001';
  end if;
  delete from public.timesheet_lines l where l.timesheet_id = _timesheet and not (l.id = any (v_keep));

  select coalesce(sum(actual_hours), 0) into v_total from public.timesheet_lines where timesheet_id = _timesheet;
  update public.timesheets set updated_at = now() where id = _timesheet returning version into v_ver;
  perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet, 'saved',
    jsonb_build_object('lines', coalesce(array_length(v_keep, 1), 0), 'actual_hours', v_total));
  return v_ver;
end $$;

-- ============ Submit / recall (the person) ============
create or replace function public.submit_timesheet(_timesheet uuid, _version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_sheet public.timesheets;
  v_ver integer;
  v_total numeric;
begin
  select * into v_sheet from public.timesheets where id = _timesheet for update;
  if not found then
    raise exception 'NOT_AUTHORISED: timesheet not found' using errcode = 'P0001';
  end if;
  if v_sheet.employee_id <> public.my_timesheet_employee(v_sheet.tenant_id) then
    raise exception 'NOT_AUTHORISED: you can only submit your own timesheet' using errcode = 'P0001';
  end if;
  if v_sheet.status not in ('draft', 'returned') then
    raise exception 'TIMESHEET_LOCKED: this timesheet has been submitted or approved' using errcode = 'P0001';
  end if;
  if v_sheet.version is distinct from _version then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  select coalesce(sum(actual_hours), 0) into v_total from public.timesheet_lines where timesheet_id = _timesheet;
  if v_total <= 0 then
    raise exception 'EMPTY_TIMESHEET: record some hours before submitting' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.timesheet_lines l where l.timesheet_id = _timesheet
             and l.kind = 'project_chargeable' and l.actual_hours > 0 and length(btrim(l.client_narrative)) = 0) then
    raise exception 'NARRATIVE_REQUIRED: chargeable time needs a client narrative' using errcode = 'P0001';
  end if;
  update public.timesheets
  set status = 'submitted', submitted_at = now(), submitted_by = auth.uid(), decided_at = null, decided_by = null
  where id = _timesheet returning version into v_ver;
  perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet, 'submitted',
    jsonb_build_object('actual_hours', v_total, 'resubmission', v_sheet.status = 'returned'));
  return v_ver;
end $$;

create or replace function public.recall_timesheet(_timesheet uuid, _version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_sheet public.timesheets;
  v_ver integer;
begin
  select * into v_sheet from public.timesheets where id = _timesheet for update;
  if not found then
    raise exception 'NOT_AUTHORISED: timesheet not found' using errcode = 'P0001';
  end if;
  if v_sheet.employee_id <> public.my_timesheet_employee(v_sheet.tenant_id) then
    raise exception 'NOT_AUTHORISED: you can only recall your own timesheet' using errcode = 'P0001';
  end if;
  if v_sheet.status <> 'submitted' then
    raise exception 'NOT_SUBMITTED: only a timesheet awaiting approval can be recalled' using errcode = 'P0001';
  end if;
  if v_sheet.version is distinct from _version then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  update public.timesheets set status = 'draft', submitted_at = null, submitted_by = null
  where id = _timesheet returning version into v_ver;
  perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet, 'recalled', '{}'::jsonb);
  return v_ver;
end $$;

-- ============ Approve / return (Owner/Admin) ============
create or replace function public.decide_timesheet(_timesheet uuid, _version integer, _decision text, _reason text default null, _confirm_self boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_sheet public.timesheets;
  v_self boolean;
  v_reason text := btrim(coalesce(_reason, ''));
  v_ver integer;
begin
  select * into v_sheet from public.timesheets where id = _timesheet for update;
  if not found
     or auth.uid() is null
     or not coalesce(public.module_enabled(v_sheet.tenant_id, 'timesheets'), false)
     or not coalesce(public.is_tenant_admin(v_sheet.tenant_id), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can approve or return timesheets' using errcode = 'P0001';
  end if;
  if v_sheet.status <> 'submitted' then
    raise exception 'NOT_SUBMITTED: only a timesheet awaiting approval can be decided' using errcode = 'P0001';
  end if;
  if v_sheet.version is distinct from _version then
    raise exception 'STALE_RECORD: changed elsewhere' using errcode = 'P0001';
  end if;
  if length(v_reason) > 2000 then
    raise exception 'REASON_TOO_LONG: keep the reason under 2,000 characters' using errcode = 'P0001';
  end if;
  v_self := exists (select 1 from public.employees e where e.tenant_id = v_sheet.tenant_id and e.id = v_sheet.employee_id and e.user_id = auth.uid());

  if _decision = 'return' then
    if v_reason = '' then
      raise exception 'RETURN_REASON_REQUIRED: say what needs changing' using errcode = 'P0001';
    end if;
    update public.timesheets
    set status = 'returned', decided_at = now(), decided_by = auth.uid(), return_reason = v_reason
    where id = _timesheet returning version into v_ver;
    perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet, 'returned', jsonb_build_object('reason', v_reason));
  elsif _decision = 'approve' then
    if v_self then
      if exists (select 1 from public.tenant_memberships m
                 where m.tenant_id = v_sheet.tenant_id and m.role = 'owner_admin' and m.status = 'active'
                   and m.user_id is distinct from auth.uid()) then
        raise exception 'SELF_APPROVAL_NOT_ALLOWED: another Owner/Admin must approve your time' using errcode = 'P0001';
      end if;
      if not coalesce(_confirm_self, false) or v_reason = '' then
        raise exception 'SELF_APPROVAL_CONFIRM: confirm that you are approving your own time and give a reason' using errcode = 'P0001';
      end if;
    end if;
    update public.timesheets
    set status = 'approved', decided_at = now(), decided_by = auth.uid(), return_reason = null,
        self_approved = v_self, self_approval_reason = case when v_self then v_reason end
    where id = _timesheet returning version into v_ver;
    perform public.log_timesheet_event(v_sheet.tenant_id, _timesheet,
      case when v_self then 'self_approved' else 'approved' end,
      case when v_reason = '' then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  else
    raise exception 'BAD_TIMESHEET_DECISION: choose approve or return' using errcode = 'P0001';
  end if;
  return v_ver;
end $$;

-- Number of other active Owner/Admins, so the screen can explain who may approve.
create or replace function public.other_active_admins(_tenant uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when coalesce(public.is_tenant_admin(_tenant), false) then
    (select count(*)::integer from public.tenant_memberships m
     where m.tenant_id = _tenant and m.role = 'owner_admin' and m.status = 'active' and m.user_id is distinct from auth.uid())
  else null end
$$;

-- ============ Approved-only client worklog: no private notes, no rates ============
create or replace function public.client_worklog(_tenant uuid, _from date, _to date, _project uuid default null)
returns table (
  line_id uuid, work_date date, project_id uuid, project_reference text, project_name text,
  client_name text, person text, chargeable boolean, hours numeric, client_narrative text
) language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null
     or not coalesce(public.module_enabled(_tenant, 'timesheets'), false)
     or not coalesce(public.module_enabled(_tenant, 'clients_projects'), false)
     or not coalesce(public.is_tenant_manager(_tenant), false) then
    raise exception 'NOT_AUTHORISED: the client worklog is for managers' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _from > _to or _to - _from > 366 then
    raise exception 'BAD_RANGE: choose a start on or before the end, up to a year apart' using errcode = 'P0001';
  end if;
  return query
  select l.id, l.work_date, p.id, p.reference, p.name, c.name, e.full_name,
         l.kind = 'project_chargeable', l.actual_hours, l.client_narrative
  from public.timesheet_lines l
  join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
  join public.projects p on p.tenant_id = l.tenant_id and p.id = l.project_id
  join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
  left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
  where l.tenant_id = _tenant and t.status = 'approved' and l.kind <> 'internal' and l.actual_hours > 0
    and l.work_date between _from and _to
    and (_project is null or l.project_id = _project)
  order by l.work_date, p.reference, e.full_name, l.id;
end $$;

-- ============ Function access ============
revoke execute on function public.guard_timesheet(), public.guard_timesheet_line(), public.guard_timesheet_day_total(),
  public.log_timesheet_event(uuid, uuid, text, jsonb), public.my_timesheet_employee(uuid)
from public, anon, authenticated;
revoke execute on function public.open_timesheet(uuid, date, boolean), public.save_timesheet(uuid, integer, jsonb),
  public.submit_timesheet(uuid, integer), public.recall_timesheet(uuid, integer),
  public.decide_timesheet(uuid, integer, text, text, boolean), public.other_active_admins(uuid),
  public.client_worklog(uuid, date, date, uuid)
from public, anon;
grant execute on function public.open_timesheet(uuid, date, boolean), public.save_timesheet(uuid, integer, jsonb),
  public.submit_timesheet(uuid, integer), public.recall_timesheet(uuid, integer),
  public.decide_timesheet(uuid, integer, text, text, boolean), public.other_active_admins(uuid),
  public.client_worklog(uuid, date, date, uuid)
to authenticated, service_role;
