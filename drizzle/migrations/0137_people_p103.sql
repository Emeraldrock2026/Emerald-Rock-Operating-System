-- P1.03 People & HR: recruitment (vacancies, candidates, applications, dated history, private CV files), a personal to-do list
-- and an HR-only offboarding checklist. Adds only: no existing table, row, function, policy or trigger is changed.
-- Recruitment and offboarding are function-only and Owner/Admin-only (hr_admin); nothing here is written to the history log.
-- The to-do list is readable and writable only by the person who owns each task.

create index if not exists employee_project_experience_project_idx on public.employee_project_experience (tenant_id, project_id);

-- ============ 1. Recruitment tables ============
create table public.recruitment_vacancies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  number integer not null check (number > 0),
  reference text not null check (length(btrim(reference)) between 1 and 40),
  title text not null check (length(btrim(title)) between 1 and 160),
  owner_employee_id uuid,
  opens_on date,
  closes_on date,
  status text not null default 'draft' check (status in ('draft','open','on_hold','closed','filled')),
  salary_min integer check (salary_min between 0 and 10000000),
  salary_max integer check (salary_max between 0 and 10000000),
  notes text not null default '' check (length(notes) <= 4000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, owner_employee_id) references public.employees (tenant_id, id) on delete restrict,
  check (closes_on is null or opens_on is null or closes_on >= opens_on),
  check (salary_max is null or salary_min is null or salary_max >= salary_min)
);
create unique index recruitment_vacancies_reference_idx on public.recruitment_vacancies (tenant_id, lower(btrim(reference)));
create index recruitment_vacancies_owner_idx on public.recruitment_vacancies (tenant_id, owner_employee_id);

create table public.recruitment_candidates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 1 and 200),
  email text check (email is null or (length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone text not null default '' check (length(phone) <= 40),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id)
);
create unique index recruitment_candidates_email_idx on public.recruitment_candidates (tenant_id, lower(email)) where email is not null;

create table public.recruitment_applications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  vacancy_id uuid not null,
  candidate_id uuid not null,
  source text not null default '' check (length(source) <= 120),
  applied_on date not null,
  stage text not null default 'applied' check (stage in ('applied','shortlisted','interview','offer','accepted','hired','unsuccessful','withdrawn')),
  outcome_reason text not null default '' check (length(outcome_reason) <= 500),
  notes text not null default '' check (length(notes) <= 4000),
  interview_on date,
  interview_feedback text not null default '' check (length(interview_feedback) <= 4000),
  next_action text not null default '' check (length(next_action) <= 300),
  next_action_due date,
  owner_employee_id uuid,
  cv_path text,
  cv_name text check (cv_name is null or length(cv_name) between 1 and 200),
  retention_review_on date,
  archived_at timestamptz,
  hired_employee_id uuid,
  handed_over_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, vacancy_id, candidate_id),
  foreign key (tenant_id, vacancy_id) references public.recruitment_vacancies (tenant_id, id) on delete restrict,
  foreign key (tenant_id, candidate_id) references public.recruitment_candidates (tenant_id, id) on delete restrict,
  foreign key (tenant_id, owner_employee_id) references public.employees (tenant_id, id) on delete restrict,
  foreign key (tenant_id, hired_employee_id) references public.employees (tenant_id, id) on delete restrict,
  check ((stage = 'hired') = (hired_employee_id is not null)),
  check ((cv_path is null) = (cv_name is null)),
  -- A CV can only ever be named inside this application's own folder.
  check (cv_path is null or cv_path ~ ('^' || tenant_id::text || '/' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|doc|docx)$'))
);
create index recruitment_applications_candidate_idx on public.recruitment_applications (tenant_id, candidate_id);
create index recruitment_applications_owner_idx on public.recruitment_applications (tenant_id, owner_employee_id);
create index recruitment_applications_hired_idx on public.recruitment_applications (tenant_id, hired_employee_id);

create table public.recruitment_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  vacancy_id uuid not null,
  application_id uuid,
  kind text not null check (length(kind) between 1 and 40),
  from_value text,
  to_value text,
  note text not null default '' check (length(note) <= 500),
  actor uuid,
  at timestamptz not null default now(),
  foreign key (tenant_id, vacancy_id) references public.recruitment_vacancies (tenant_id, id) on delete restrict,
  foreign key (tenant_id, application_id) references public.recruitment_applications (tenant_id, id) on delete restrict
);
create index recruitment_events_vacancy_idx on public.recruitment_events (tenant_id, vacancy_id, at desc);
create index recruitment_events_application_idx on public.recruitment_events (tenant_id, application_id);

create function public.guard_recruitment_events() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'RECRUIT_HISTORY: recruitment history cannot be changed' using errcode = 'P0001'; end $$;
create trigger recruitment_events_append_only before update or delete on public.recruitment_events for each row execute function public.guard_recruitment_events();

revoke all on public.recruitment_vacancies, public.recruitment_candidates, public.recruitment_applications, public.recruitment_events from public, anon, authenticated;
grant all on public.recruitment_vacancies, public.recruitment_candidates, public.recruitment_applications, public.recruitment_events to service_role;
alter table public.recruitment_vacancies enable row level security;
alter table public.recruitment_candidates enable row level security;
alter table public.recruitment_applications enable row level security;
alter table public.recruitment_events enable row level security;

-- ============ 2. Recruitment functions (Owner/Admin only) ============
create function public.recruit_guard(_tenant uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.hr_admin(_tenant), false) or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can use recruitment' using errcode = 'P0001';
  end if;
end $$;

create function public.recruit_log(_tenant uuid, _vacancy uuid, _application uuid, _kind text, _from text, _to text, _note text) returns void
language sql security definer set search_path = public as $$
  insert into public.recruitment_events (tenant_id, vacancy_id, application_id, kind, from_value, to_value, note, actor)
  values (_tenant, _vacancy, _application, _kind, _from, _to, left(btrim(coalesce(_note, '')), 500), auth.uid())
$$;

create function public.recruit_date(_v text) returns date language plpgsql immutable set search_path = public as $$
begin
  if _v is null or btrim(_v) = '' then return null; end if;
  if _v !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'RECRUIT_INVALID: use a real date' using errcode = 'P0001'; end if;
  return _v::date;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'RECRUIT_INVALID: use a real date' using errcode = 'P0001';
end $$;

create function public.recruit_person_ok(_tenant uuid, _employee uuid) returns boolean language sql stable security definer set search_path = public as $$
  select _employee is null or exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee and e.active)
$$;

create function public.recruitment_overview(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.recruit_guard(_tenant);
  return jsonb_build_object(
    'vacancies', coalesce((select jsonb_agg(to_jsonb(v) - 'tenant_id' - 'created_by' - 'updated_by' order by v.number desc) from public.recruitment_vacancies v where v.tenant_id = _tenant), '[]'::jsonb),
    'candidates', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone, 'version', c.version) order by lower(c.full_name), c.id) from public.recruitment_candidates c where c.tenant_id = _tenant), '[]'::jsonb),
    'applications', coalesce((select jsonb_agg(to_jsonb(a) - 'tenant_id' - 'created_by' - 'updated_by' order by a.applied_on desc, a.id) from public.recruitment_applications a where a.tenant_id = _tenant), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'vacancy_id', e.vacancy_id, 'application_id', e.application_id, 'kind', e.kind, 'from', e.from_value, 'to', e.to_value, 'note', e.note, 'at', e.at,
        'by', coalesce((select p.full_name from public.employees p where p.tenant_id = _tenant and p.user_id = e.actor), 'Owner/Admin')) order by e.at desc, e.id) from public.recruitment_events e where e.tenant_id = _tenant), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name) order by lower(p.full_name), p.id) from public.employees p where p.tenant_id = _tenant and p.active), '[]'::jsonb));
end $$;

create function public.recruitment_vacancy_save(_tenant uuid, _id uuid, _data jsonb, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.recruitment_vacancies; n integer; v_title text := btrim(coalesce(_data->>'title', '')); v_ref text := btrim(coalesce(_data->>'reference', ''));
  v_owner uuid := nullif(_data->>'owner_employee_id', '')::uuid; v_opens date := public.recruit_date(_data->>'opens_on'); v_closes date := public.recruit_date(_data->>'closes_on');
  v_status text := coalesce(nullif(_data->>'status', ''), 'draft'); v_min integer := nullif(_data->>'salary_min', '')::integer; v_max integer := nullif(_data->>'salary_max', '')::integer;
  v_notes text := coalesce(_data->>'notes', '');
begin
  perform public.recruit_guard(_tenant);
  if length(v_title) not between 1 and 160 or length(v_ref) > 40 or v_status not in ('draft','open','on_hold','closed','filled') or length(v_notes) > 4000
     or (v_opens is not null and v_closes is not null and v_closes < v_opens) or v_min not between 0 and 10000000 or v_max not between 0 and 10000000
     or (v_min is not null and v_max is not null and v_max < v_min) or not public.recruit_person_ok(_tenant, v_owner) then
    raise exception 'RECRUIT_INVALID: check the role, dates, salary range and owner' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('recruit:' || _tenant::text, 0));
  if _id is null then
    select coalesce(max(x.number), 0) + 1 into n from public.recruitment_vacancies x where x.tenant_id = _tenant;
    if v_ref = '' then v_ref := 'VAC-' || lpad(n::text, 4, '0'); end if;
    if exists (select 1 from public.recruitment_vacancies x where x.tenant_id = _tenant and lower(btrim(x.reference)) = lower(v_ref)) then
      raise exception 'RECRUIT_REFERENCE: another vacancy already uses that reference' using errcode = 'P0001';
    end if;
    insert into public.recruitment_vacancies (tenant_id, number, reference, title, owner_employee_id, opens_on, closes_on, status, salary_min, salary_max, notes, created_by, updated_by)
    values (_tenant, n, v_ref, v_title, v_owner, v_opens, v_closes, v_status, v_min, v_max, v_notes, auth.uid(), auth.uid()) returning * into v;
    perform public.recruit_log(_tenant, v.id, null, 'vacancy_created', null, v.status, '');
  else
    select * into v from public.recruitment_vacancies x where x.tenant_id = _tenant and x.id = _id for update;
    if not found then raise exception 'RECRUIT_NOT_FOUND: that vacancy is not available' using errcode = 'P0001'; end if;
    if v.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
    if v.archived_at is not null then raise exception 'RECRUIT_ARCHIVED: restore it from the archive first' using errcode = 'P0001'; end if;
    if v_ref = '' then v_ref := v.reference; end if;
    if exists (select 1 from public.recruitment_vacancies x where x.tenant_id = _tenant and x.id <> _id and lower(btrim(x.reference)) = lower(v_ref)) then
      raise exception 'RECRUIT_REFERENCE: another vacancy already uses that reference' using errcode = 'P0001';
    end if;
    if v.status is distinct from v_status then perform public.recruit_log(_tenant, v.id, null, 'vacancy_status', v.status, v_status, ''); end if;
    update public.recruitment_vacancies set reference = v_ref, title = v_title, owner_employee_id = v_owner, opens_on = v_opens, closes_on = v_closes, status = v_status,
      salary_min = v_min, salary_max = v_max, notes = v_notes, updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id returning * into v;
  end if;
  return jsonb_build_object('id', v.id, 'reference', v.reference, 'version', v.version);
end $$;

create function public.recruitment_vacancy_archive(_tenant uuid, _id uuid, _archive boolean, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.recruitment_vacancies;
begin
  perform public.recruit_guard(_tenant);
  select * into v from public.recruitment_vacancies x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'RECRUIT_NOT_FOUND: that vacancy is not available' using errcode = 'P0001'; end if;
  if v.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if coalesce(_archive, false) = (v.archived_at is not null) then return jsonb_build_object('id', v.id, 'version', v.version); end if;
  if _archive and (v.status not in ('closed','filled') or exists (select 1 from public.recruitment_applications a where a.tenant_id = _tenant and a.vacancy_id = _id and a.stage not in ('hired','unsuccessful','withdrawn'))) then
    raise exception 'RECRUIT_STILL_OPEN: close the vacancy and give every application an outcome first' using errcode = 'P0001';
  end if;
  update public.recruitment_vacancies set archived_at = case when _archive then now() end, updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id returning * into v;
  perform public.recruit_log(_tenant, _id, null, case when _archive then 'vacancy_archived' else 'vacancy_restored' end, null, null, '');
  return jsonb_build_object('id', v.id, 'version', v.version);
end $$;

create function public.recruitment_application_save(_tenant uuid, _id uuid, _vacancy uuid, _candidate uuid, _data jsonb, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.recruitment_applications; v public.recruitment_vacancies; v_cand uuid := _candidate;
  v_name text := btrim(coalesce(_data->>'full_name', '')); v_email text := nullif(lower(btrim(coalesce(_data->>'email', ''))), ''); v_phone text := btrim(coalesce(_data->>'phone', ''));
  v_source text := btrim(coalesce(_data->>'source', '')); v_applied date := public.recruit_date(_data->>'applied_on'); v_notes text := coalesce(_data->>'notes', '');
  v_int date := public.recruit_date(_data->>'interview_on'); v_feedback text := coalesce(_data->>'interview_feedback', ''); v_next text := btrim(coalesce(_data->>'next_action', ''));
  v_due date := public.recruit_date(_data->>'next_action_due'); v_owner uuid := nullif(_data->>'owner_employee_id', '')::uuid; v_review date := public.recruit_date(_data->>'retention_review_on');
begin
  perform public.recruit_guard(_tenant);
  if length(v_name) not between 1 and 200 or (v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')) or length(v_phone) > 40
     or length(v_source) > 120 or v_applied is null or v_applied > current_date + 1 or length(v_notes) > 4000 or length(v_feedback) > 4000 or length(v_next) > 300
     or not public.recruit_person_ok(_tenant, v_owner) then
    raise exception 'RECRUIT_INVALID: check the name, email, dates and owner' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('recruit:' || _tenant::text, 0));
  if _id is null then
    select * into v from public.recruitment_vacancies x where x.tenant_id = _tenant and x.id = _vacancy;
    if not found then raise exception 'RECRUIT_NOT_FOUND: that vacancy is not available' using errcode = 'P0001'; end if;
    if v.archived_at is not null or v.status in ('closed','filled') then raise exception 'RECRUIT_VACANCY_CLOSED: this vacancy is closed to new applications' using errcode = 'P0001'; end if;
    if v_cand is not null then
      if not exists (select 1 from public.recruitment_candidates c where c.tenant_id = _tenant and c.id = v_cand) then raise exception 'RECRUIT_NOT_FOUND: that candidate is not available' using errcode = 'P0001'; end if;
    elsif v_email is not null then
      select c.id into v_cand from public.recruitment_candidates c where c.tenant_id = _tenant and lower(c.email) = v_email;
    end if;
    if v_cand is null then
      insert into public.recruitment_candidates (tenant_id, full_name, email, phone, created_by, updated_by) values (_tenant, v_name, v_email, v_phone, auth.uid(), auth.uid()) returning id into v_cand;
    end if;
    if exists (select 1 from public.recruitment_applications x where x.tenant_id = _tenant and x.vacancy_id = _vacancy and x.candidate_id = v_cand) then
      raise exception 'RECRUIT_DUPLICATE: this candidate already has an application for this vacancy' using errcode = 'P0001';
    end if;
    insert into public.recruitment_applications (tenant_id, vacancy_id, candidate_id, source, applied_on, notes, interview_on, interview_feedback, next_action, next_action_due, owner_employee_id, retention_review_on, created_by, updated_by)
    values (_tenant, _vacancy, v_cand, v_source, v_applied, v_notes, v_int, v_feedback, v_next, v_due, v_owner, v_review, auth.uid(), auth.uid()) returning * into a;
    perform public.recruit_log(_tenant, _vacancy, a.id, 'application_added', null, 'applied', '');
  else
    select * into a from public.recruitment_applications x where x.tenant_id = _tenant and x.id = _id for update;
    if not found then raise exception 'RECRUIT_NOT_FOUND: that application is not available' using errcode = 'P0001'; end if;
    if a.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
    if a.archived_at is not null then raise exception 'RECRUIT_ARCHIVED: restore it from the archive first' using errcode = 'P0001'; end if;
    if v_email is not null and exists (select 1 from public.recruitment_candidates c where c.tenant_id = _tenant and c.id <> a.candidate_id and lower(c.email) = v_email) then
      raise exception 'RECRUIT_CANDIDATE_EMAIL: another candidate already has that email address' using errcode = 'P0001';
    end if;
    update public.recruitment_candidates set full_name = v_name, email = v_email, phone = v_phone, updated_at = now(), updated_by = auth.uid(), version = version + 1 where tenant_id = _tenant and id = a.candidate_id;
    if a.interview_on is distinct from v_int then perform public.recruit_log(_tenant, a.vacancy_id, a.id, 'interview_date', a.interview_on::text, v_int::text, ''); end if;
    if a.next_action is distinct from v_next or a.next_action_due is distinct from v_due then perform public.recruit_log(_tenant, a.vacancy_id, a.id, 'next_action', a.next_action_due::text, v_due::text, v_next); end if;
    update public.recruitment_applications set source = v_source, applied_on = v_applied, notes = v_notes, interview_on = v_int, interview_feedback = v_feedback, next_action = v_next,
      next_action_due = v_due, owner_employee_id = v_owner, retention_review_on = v_review, updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id returning * into a;
  end if;
  return jsonb_build_object('id', a.id, 'candidate_id', a.candidate_id, 'version', a.version);
end $$;

-- Stage moves. Hired is reached only through recruitment_handover(); an unsuccessful or withdrawn outcome needs a reason.
create function public.recruitment_move(_tenant uuid, _id uuid, _stage text, _reason text, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.recruitment_applications; v_reason text := btrim(coalesce(_reason, ''));
begin
  perform public.recruit_guard(_tenant);
  select * into a from public.recruitment_applications x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'RECRUIT_NOT_FOUND: that application is not available' using errcode = 'P0001'; end if;
  if a.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if a.archived_at is not null then raise exception 'RECRUIT_ARCHIVED: restore it from the archive first' using errcode = 'P0001'; end if;
  if _stage is null or _stage not in ('applied','shortlisted','interview','offer','accepted','unsuccessful','withdrawn') or _stage = a.stage or a.stage = 'hired' or length(v_reason) > 500 then
    raise exception 'RECRUIT_STAGE: that stage move is not allowed' using errcode = 'P0001';
  end if;
  if _stage in ('unsuccessful','withdrawn') and length(v_reason) < 3 then raise exception 'RECRUIT_REASON: give a short reason' using errcode = 'P0001'; end if;
  if a.stage in ('unsuccessful','withdrawn') and _stage not in ('unsuccessful','withdrawn') and length(v_reason) < 3 then raise exception 'RECRUIT_REASON: give a short reason for reopening' using errcode = 'P0001'; end if;
  update public.recruitment_applications set stage = _stage, outcome_reason = case when _stage in ('unsuccessful','withdrawn') then v_reason else '' end,
    retention_review_on = case when _stage in ('unsuccessful','withdrawn') then coalesce(retention_review_on, (current_date + interval '6 months')::date) else retention_review_on end,
    updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id;
  perform public.recruit_log(_tenant, a.vacancy_id, a.id, 'stage', a.stage, _stage, v_reason);
  return jsonb_build_object('id', a.id, 'stage', _stage, 'version', a.version + 1);
end $$;

-- The one-time, confirmed handover of an accepted candidate to the existing onboarding. Only the name, the vacancy's role and the email
-- go across; notes, feedback and the CV stay in recruitment. No login, membership or invitation is created.
create function public.recruitment_handover(_tenant uuid, _id uuid, _start date, _probation boolean, _weeks integer[], _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.recruitment_applications; c public.recruitment_candidates; v public.recruitment_vacancies; r jsonb; v_emp uuid;
begin
  perform public.recruit_guard(_tenant);
  select * into a from public.recruitment_applications x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'RECRUIT_NOT_FOUND: that application is not available' using errcode = 'P0001'; end if;
  if a.hired_employee_id is not null or a.stage = 'hired' then raise exception 'RECRUIT_HANDED_OVER: this candidate has already been handed over to onboarding' using errcode = 'P0001'; end if;
  if a.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if a.stage <> 'accepted' or a.archived_at is not null then raise exception 'RECRUIT_NOT_ACCEPTED: only an accepted offer can be handed over to onboarding' using errcode = 'P0001'; end if;
  select * into c from public.recruitment_candidates x where x.tenant_id = _tenant and x.id = a.candidate_id;
  select * into v from public.recruitment_vacancies x where x.tenant_id = _tenant and x.id = a.vacancy_id;
  if c.email is not null and exists (select 1 from public.employees e where e.tenant_id = _tenant and lower(e.email) = lower(c.email)) then
    raise exception 'RECRUIT_EMPLOYEE_EXISTS: a person with that email address is already in People' using errcode = 'P0001';
  end if;
  r := public.add_employee_with_onboarding(_tenant, c.full_name, v.title, c.email, _start, coalesce(_probation, false), _weeks, gen_random_uuid());
  v_emp := (r->>'employee_id')::uuid;
  update public.recruitment_applications set stage = 'hired', hired_employee_id = v_emp, handed_over_at = now(), updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id;
  perform public.recruit_log(_tenant, a.vacancy_id, a.id, 'handover', 'accepted', 'hired', '');
  return jsonb_build_object('id', a.id, 'employee_id', v_emp, 'plan_id', r->>'plan_id', 'version', a.version + 1);
end $$;

create function public.recruitment_set_cv(_tenant uuid, _id uuid, _path text, _name text, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.recruitment_applications;
begin
  perform public.recruit_guard(_tenant);
  select * into a from public.recruitment_applications x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'RECRUIT_NOT_FOUND: that application is not available' using errcode = 'P0001'; end if;
  if a.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if _path is not null and (_path not like _tenant::text || '/' || _id::text || '/%' or length(btrim(coalesce(_name, ''))) not between 1 and 200
     or not exists (select 1 from storage.objects o where o.bucket_id = 'recruitment-files' and o.name = _path)) then
    raise exception 'RECRUIT_FILE: upload the CV first' using errcode = 'P0001';
  end if;
  update public.recruitment_applications set cv_path = _path, cv_name = case when _path is null then null else btrim(_name) end, updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id;
  perform public.recruit_log(_tenant, a.vacancy_id, a.id, case when _path is null then 'cv_removed' else 'cv_added' end, null, null, '');
  return jsonb_build_object('id', a.id, 'version', a.version + 1, 'previous', a.cv_path);
end $$;

create function public.recruitment_archive(_tenant uuid, _id uuid, _archive boolean, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.recruitment_applications;
begin
  perform public.recruit_guard(_tenant);
  select * into a from public.recruitment_applications x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'RECRUIT_NOT_FOUND: that application is not available' using errcode = 'P0001'; end if;
  if a.version is distinct from _version then raise exception 'RECRUIT_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if coalesce(_archive, false) = (a.archived_at is not null) then return jsonb_build_object('id', a.id, 'version', a.version); end if;
  if _archive and a.stage not in ('hired','unsuccessful','withdrawn') then raise exception 'RECRUIT_STILL_OPEN: give the application an outcome first' using errcode = 'P0001'; end if;
  update public.recruitment_applications set archived_at = case when _archive then now() end, updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id;
  perform public.recruit_log(_tenant, a.vacancy_id, a.id, case when _archive then 'application_archived' else 'application_restored' end, null, null, '');
  return jsonb_build_object('id', a.id, 'version', a.version + 1);
end $$;

-- Private CV files: <business>/<application>/<uuid>.(pdf|doc|docx), Owner/Admin of that business only.
create function public.recruitment_object_ok(_name text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare t uuid; a uuid;
begin
  if auth.uid() is null or _name is null or _name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|doc|docx)$' then return false; end if;
  t := split_part(_name, '/', 1)::uuid; a := split_part(_name, '/', 2)::uuid;
  return coalesce(public.hr_admin(t) and public.is_active_member(t) and exists (select 1 from public.recruitment_applications x where x.tenant_id = t and x.id = a), false);
end $$;
create function public.recruitment_object_removable(_name text) returns boolean language sql stable security definer set search_path = public as $$
  select public.recruitment_object_ok(_name) and not exists (select 1 from public.recruitment_applications x where x.cv_path = _name)
$$;
create policy "Recruitment files: Owner/Admin read" on storage.objects for select to authenticated using (bucket_id = 'recruitment-files' and public.recruitment_object_ok(name));
create policy "Recruitment files: Owner/Admin upload" on storage.objects for insert to authenticated with check (bucket_id = 'recruitment-files' and public.recruitment_object_ok(name));
create policy "Recruitment files: Owner/Admin remove unused files" on storage.objects for delete to authenticated using (bucket_id = 'recruitment-files' and public.recruitment_object_removable(name));

-- ============ 3. Personal to-do list (private to its owner, even from Owner/Admins and managers) ============
create table public.personal_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  user_id uuid not null default auth.uid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  notes text not null default '' check (length(notes) <= 2000),
  due_on date,
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  project_id uuid,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete set null (project_id)
);
create index personal_tasks_owner_idx on public.personal_tasks (tenant_id, user_id, due_on);
create index personal_tasks_project_idx on public.personal_tasks (tenant_id, project_id);

create function public.guard_personal_task() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id is distinct from old.tenant_id or new.user_id is distinct from old.user_id or new.id is distinct from old.id then
      raise exception 'TASK_OWNER: a task cannot be moved to another person or business' using errcode = 'P0001';
    end if;
    new.created_at := old.created_at; new.updated_at := now();
  end if;
  -- A project can be linked only while the person may open it; an existing link is kept as it is.
  if new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id)
     and auth.uid() is not null and not coalesce(public.can_view_project(new.tenant_id, new.project_id), false) then
    raise exception 'TASK_PROJECT: that project is not available to you' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger personal_tasks_guard before insert or update on public.personal_tasks for each row execute function public.guard_personal_task();

revoke all on public.personal_tasks from public, anon;
grant select, insert, update, delete on public.personal_tasks to authenticated;
grant all on public.personal_tasks to service_role;
alter table public.personal_tasks enable row level security;
create policy personal_tasks_read on public.personal_tasks for select to authenticated using (user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy personal_tasks_add on public.personal_tasks for insert to authenticated with check (user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy personal_tasks_edit on public.personal_tasks for update to authenticated using (user_id = (select auth.uid()) and public.is_active_member(tenant_id)) with check (user_id = (select auth.uid()) and public.is_active_member(tenant_id));
create policy personal_tasks_remove on public.personal_tasks for delete to authenticated using (user_id = (select auth.uid()) and public.is_active_member(tenant_id));

-- ============ 4. Offboarding checklist (Owner/Admin only; ticks record what was done and never change anyone's access) ============
create table public.employee_offboarding (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  leaving_on date not null,
  status text not null default 'open' check (status in ('open','completed','cancelled')),
  items jsonb not null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create unique index employee_offboarding_one_open on public.employee_offboarding (tenant_id, employee_id) where status = 'open';
create index employee_offboarding_employee_idx on public.employee_offboarding (tenant_id, employee_id, created_at desc);
revoke all on public.employee_offboarding from public, anon, authenticated;
grant all on public.employee_offboarding to service_role;
alter table public.employee_offboarding enable row level security;

create function public.offboarding_get(_tenant uuid, _employee uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.recruit_guard(_tenant);
  return (select to_jsonb(o) - 'tenant_id' - 'created_by' - 'updated_by' from public.employee_offboarding o where o.tenant_id = _tenant and o.employee_id = _employee order by o.created_at desc limit 1);
end $$;

create function public.offboarding_start(_tenant uuid, _employee uuid, _leaving date) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.recruit_guard(_tenant);
  if _leaving is null or _leaving < current_date - 366 or _leaving > current_date + 731 or not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _employee) then
    raise exception 'OFFBOARD_INVALID: check the person and the leaving date' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('offboard:' || _employee::text, 0));
  if exists (select 1 from public.employee_offboarding o where o.tenant_id = _tenant and o.employee_id = _employee and o.status = 'open') then
    raise exception 'OFFBOARD_OPEN: this person already has an open offboarding checklist' using errcode = 'P0001';
  end if;
  insert into public.employee_offboarding (tenant_id, employee_id, leaving_on, items, created_by, updated_by)
  values (_tenant, _employee, _leaving, (select jsonb_agg(jsonb_build_object('key', k, 'done_at', null, 'note', '') order by o) from unnest(array['handover','assets','access','knowledge']) with ordinality x(k, o)), auth.uid(), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

create function public.offboarding_item(_tenant uuid, _id uuid, _key text, _done boolean, _note text, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.employee_offboarding; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.recruit_guard(_tenant);
  select * into o from public.employee_offboarding x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'OFFBOARD_NOT_FOUND: that checklist is not available' using errcode = 'P0001'; end if;
  if o.version is distinct from _version then raise exception 'OFFBOARD_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if o.status <> 'open' or _key is null or _key not in ('handover','assets','access','knowledge') or length(v_note) > 500 then
    raise exception 'OFFBOARD_INVALID: that checklist item cannot be changed' using errcode = 'P0001';
  end if;
  update public.employee_offboarding set items = (select jsonb_agg(case when i->>'key' = _key then jsonb_build_object('key', _key, 'done_at', case when coalesce(_done, false) then coalesce(i->>'done_at', now()::text) end, 'note', v_note) else i end order by n)
      from jsonb_array_elements(o.items) with ordinality x(i, n)), updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id;
  return jsonb_build_object('id', _id, 'version', o.version + 1);
end $$;

create function public.offboarding_close(_tenant uuid, _id uuid, _status text, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.employee_offboarding;
begin
  perform public.recruit_guard(_tenant);
  select * into o from public.employee_offboarding x where x.tenant_id = _tenant and x.id = _id for update;
  if not found then raise exception 'OFFBOARD_NOT_FOUND: that checklist is not available' using errcode = 'P0001'; end if;
  if o.version is distinct from _version then raise exception 'OFFBOARD_VERSION: someone else changed this' using errcode = 'P0001'; end if;
  if o.status <> 'open' or _status is null or _status not in ('completed','cancelled') then raise exception 'OFFBOARD_INVALID: that checklist cannot be closed that way' using errcode = 'P0001'; end if;
  if _status = 'completed' and exists (select 1 from jsonb_array_elements(o.items) i where i->>'done_at' is null) then
    raise exception 'OFFBOARD_INCOMPLETE: tick every item before completing the checklist' using errcode = 'P0001';
  end if;
  update public.employee_offboarding set status = _status, closed_at = now(), updated_at = now(), updated_by = auth.uid(), version = version + 1 where id = _id;
  return jsonb_build_object('id', _id, 'version', o.version + 1);
end $$;

-- ============ 5. Who may call what ============
revoke execute on function public.guard_recruitment_events(), public.guard_personal_task(), public.recruit_guard(uuid), public.recruit_log(uuid, uuid, uuid, text, text, text, text), public.recruit_date(text),
  public.recruit_person_ok(uuid, uuid), public.recruitment_overview(uuid), public.recruitment_vacancy_save(uuid, uuid, jsonb, integer), public.recruitment_vacancy_archive(uuid, uuid, boolean, integer),
  public.recruitment_application_save(uuid, uuid, uuid, uuid, jsonb, integer), public.recruitment_move(uuid, uuid, text, text, integer), public.recruitment_handover(uuid, uuid, date, boolean, integer[], integer),
  public.recruitment_set_cv(uuid, uuid, text, text, integer), public.recruitment_archive(uuid, uuid, boolean, integer), public.recruitment_object_ok(text), public.recruitment_object_removable(text),
  public.offboarding_get(uuid, uuid), public.offboarding_start(uuid, uuid, date), public.offboarding_item(uuid, uuid, text, boolean, text, integer), public.offboarding_close(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.recruitment_overview(uuid), public.recruitment_vacancy_save(uuid, uuid, jsonb, integer), public.recruitment_vacancy_archive(uuid, uuid, boolean, integer),
  public.recruitment_application_save(uuid, uuid, uuid, uuid, jsonb, integer), public.recruitment_move(uuid, uuid, text, text, integer), public.recruitment_handover(uuid, uuid, date, boolean, integer[], integer),
  public.recruitment_set_cv(uuid, uuid, text, text, integer), public.recruitment_archive(uuid, uuid, boolean, integer), public.recruitment_object_ok(text), public.recruitment_object_removable(text),
  public.offboarding_get(uuid, uuid), public.offboarding_start(uuid, uuid, date), public.offboarding_item(uuid, uuid, text, boolean, text, integer), public.offboarding_close(uuid, uuid, text, integer),
  public.guard_personal_task() to authenticated, service_role;
