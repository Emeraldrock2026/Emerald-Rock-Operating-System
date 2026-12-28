-- Professional profile, employment history, memberships, skills, project experience and Development Pathway.
-- Adds seven tables, six functions and their access rules. Changes no existing table, row, function, policy or trigger.
-- Reads and edits follow the existing My Space rule hr_can_view(): the person themselves or an Owner/Admin of their business.
-- Nothing here is written to the history log, like the rest of My Space.

-- ============ 1. Professional profile (one row per person) ============
create table public.employee_career_profiles (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  professional_title text not null default '' check (length(professional_title) <= 120),
  summary text not null default '' check (length(summary) <= 1500),
  years_experience integer check (years_experience between 0 and 70),
  photo_path text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  -- A photo can only ever be named inside this person's own folder.
  check (photo_path is null or photo_path ~ ('^' || tenant_id::text || '/' || employee_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'))
);

-- ============ 2. Employment history ============
create table public.employee_employment_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  employer text not null check (length(btrim(employer)) between 1 and 200),
  role text not null default '' check (length(role) <= 200),
  started_on date,
  ended_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check (ended_on is null or started_on is null or ended_on >= started_on)
);
create index employee_employment_history_owner_idx on public.employee_employment_history (tenant_id, employee_id);

-- ============ 3. Professional memberships ============
create table public.employee_memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 200),
  grade text not null default '' check (length(grade) <= 120),
  postnominals text not null default '' check (length(postnominals) <= 40),
  renewal_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create index employee_memberships_owner_idx on public.employee_memberships (tenant_id, employee_id);

-- ============ 4. Skills and competencies (1 Awareness .. 5 Expert; empty level = not rated) ============
create table public.employee_skills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  category text not null check (category in ('software', 'professional')),
  name text not null check (length(btrim(name)) between 1 and 120),
  level smallint check (level between 1 and 5),
  rated_by text not null default 'self' check (rated_by in ('self', 'admin')),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict
);
create unique index employee_skills_one_per_name on public.employee_skills (tenant_id, employee_id, lower(btrim(name)));

-- Who set the rating is recorded by the database, never taken from the screen.
create function public.employee_skill_rated_by() returns trigger
language plpgsql set search_path = public as $fn$
begin
  if tg_op = 'INSERT' or new.level is distinct from old.level then
    new.rated_by := case when coalesce(public.hr_self(new.tenant_id, new.employee_id), false) then 'self' else 'admin' end;
  else
    new.rated_by := old.rated_by;
  end if;
  return new;
end $fn$;

-- ============ 5. Project experience (typed entries, and personal additions to linked projects) ============
create function public.employee_on_project(_tenant uuid, _employee uuid, _project uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce(public.hr_can_view(_tenant, _employee) and (
    exists (select 1 from public.project_team pt where pt.tenant_id = _tenant and pt.employee_id = _employee and pt.project_id = _project)
    or exists (select 1 from public.allocations a where a.tenant_id = _tenant and a.employee_id = _employee and a.project_id = _project)), false)
$fn$;
revoke all on function public.employee_on_project(uuid, uuid, uuid) from public, anon;
grant execute on function public.employee_on_project(uuid, uuid, uuid) to authenticated, service_role;

create table public.employee_project_experience (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  project_id uuid,
  name text not null default '' check (length(name) <= 200),
  client text not null default '' check (length(client) <= 200),
  value_gbp numeric(14, 2) check (value_gbp >= 0),
  sector text not null default '' check (length(sector) <= 120),
  contract_type text not null default '' check (length(contract_type) <= 120),
  role text not null default '' check (length(role) <= 200),
  started_on date,
  ended_on date,
  responsibilities text not null default '' check (length(responsibilities) <= 3000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete restrict,
  check (project_id is not null or length(btrim(name)) >= 1),
  check (ended_on is null or started_on is null or ended_on >= started_on)
);
create index employee_project_experience_owner_idx on public.employee_project_experience (tenant_id, employee_id);
-- One personal entry per linked project, so a linked project never appears twice.
create unique index employee_project_experience_one_per_project on public.employee_project_experience (tenant_id, employee_id, project_id) where project_id is not null;

create function public.employee_experience_guard() returns trigger
language plpgsql set search_path = public as $fn$
begin
  if new.project_id is distinct from old.project_id then
    raise exception 'EXPERIENCE_LINK_FIXED: an entry cannot be moved to another project' using errcode = 'P0001';
  end if;
  return new;
end $fn$;

-- ============ 6. Development Pathway (levels are defined by each business; none are supplied) ============
create table public.pathway_levels (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  role_summary text not null default '' check (length(role_summary) <= 2000),
  responsibilities text not null default '' check (length(responsibilities) <= 5000),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id)
);
create unique index pathway_levels_one_per_name on public.pathway_levels (tenant_id, lower(btrim(name)));

create table public.employee_pathway_levels (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  employee_id uuid not null,
  level_id uuid not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  foreign key (tenant_id, level_id) references public.pathway_levels (tenant_id, id) on delete restrict
);
create index employee_pathway_levels_level_idx on public.employee_pathway_levels (tenant_id, level_id);

-- ============ Grants, row rules and stamps ============
revoke all on public.employee_career_profiles, public.employee_employment_history, public.employee_memberships, public.employee_skills,
  public.employee_project_experience, public.pathway_levels, public.employee_pathway_levels from public, anon, authenticated;
grant select, insert, update on public.employee_career_profiles to authenticated;
grant select, insert, update, delete on public.employee_employment_history, public.employee_memberships, public.employee_skills,
  public.employee_project_experience, public.pathway_levels, public.employee_pathway_levels to authenticated;
grant all on public.employee_career_profiles, public.employee_employment_history, public.employee_memberships, public.employee_skills,
  public.employee_project_experience, public.pathway_levels, public.employee_pathway_levels to service_role;

alter table public.employee_career_profiles enable row level security;
alter table public.employee_employment_history enable row level security;
alter table public.employee_memberships enable row level security;
alter table public.employee_skills enable row level security;
alter table public.employee_project_experience enable row level security;
alter table public.pathway_levels enable row level security;
alter table public.employee_pathway_levels enable row level security;

create policy career_profiles_read on public.employee_career_profiles for select to authenticated using ((select public.hr_can_view(tenant_id, employee_id)));
create policy career_profiles_add on public.employee_career_profiles for insert to authenticated with check ((select public.hr_can_view(tenant_id, employee_id)));
create policy career_profiles_edit on public.employee_career_profiles for update to authenticated using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));

create policy employment_history_read on public.employee_employment_history for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy employment_history_add on public.employee_employment_history for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy employment_history_edit on public.employee_employment_history for update to authenticated using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create policy employment_history_remove on public.employee_employment_history for delete to authenticated using (public.hr_can_view(tenant_id, employee_id));

create policy memberships_read on public.employee_memberships for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy memberships_add on public.employee_memberships for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy memberships_edit on public.employee_memberships for update to authenticated using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create policy memberships_remove on public.employee_memberships for delete to authenticated using (public.hr_can_view(tenant_id, employee_id));

create policy skills_read on public.employee_skills for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy skills_add on public.employee_skills for insert to authenticated with check (public.hr_can_view(tenant_id, employee_id));
create policy skills_edit on public.employee_skills for update to authenticated using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create policy skills_remove on public.employee_skills for delete to authenticated using (public.hr_can_view(tenant_id, employee_id));

create policy project_experience_read on public.employee_project_experience for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy project_experience_add on public.employee_project_experience for insert to authenticated
  with check (public.hr_can_view(tenant_id, employee_id) and (project_id is null or public.employee_on_project(tenant_id, employee_id, project_id)));
create policy project_experience_edit on public.employee_project_experience for update to authenticated using (public.hr_can_view(tenant_id, employee_id)) with check (public.hr_can_view(tenant_id, employee_id));
create policy project_experience_remove on public.employee_project_experience for delete to authenticated using (public.hr_can_view(tenant_id, employee_id));

create policy pathway_levels_read on public.pathway_levels for select to authenticated using ((select public.is_active_member(tenant_id)));
create policy pathway_levels_add on public.pathway_levels for insert to authenticated with check ((select public.hr_admin(tenant_id)));
create policy pathway_levels_edit on public.pathway_levels for update to authenticated using ((select public.hr_admin(tenant_id))) with check ((select public.hr_admin(tenant_id)));
create policy pathway_levels_remove on public.pathway_levels for delete to authenticated using ((select public.hr_admin(tenant_id)));

create policy employee_pathway_read on public.employee_pathway_levels for select to authenticated using (public.hr_can_view(tenant_id, employee_id));
create policy employee_pathway_add on public.employee_pathway_levels for insert to authenticated with check ((select public.hr_admin(tenant_id)));
create policy employee_pathway_edit on public.employee_pathway_levels for update to authenticated using ((select public.hr_admin(tenant_id))) with check ((select public.hr_admin(tenant_id)));
create policy employee_pathway_remove on public.employee_pathway_levels for delete to authenticated using ((select public.hr_admin(tenant_id)));

create trigger employee_career_profiles_stamp_insert before insert on public.employee_career_profiles for each row execute function public.stamp_insert();
create trigger employee_career_profiles_stamp_update before update on public.employee_career_profiles for each row execute function public.stamp_update();
create trigger employee_career_profiles_owner before update on public.employee_career_profiles for each row execute function public.hr_guard_owner();
create trigger employee_employment_history_stamp_insert before insert on public.employee_employment_history for each row execute function public.stamp_insert();
create trigger employee_employment_history_stamp_update before update on public.employee_employment_history for each row execute function public.stamp_update();
create trigger employee_employment_history_owner before update on public.employee_employment_history for each row execute function public.hr_guard_owner();
create trigger employee_memberships_stamp_insert before insert on public.employee_memberships for each row execute function public.stamp_insert();
create trigger employee_memberships_stamp_update before update on public.employee_memberships for each row execute function public.stamp_update();
create trigger employee_memberships_owner before update on public.employee_memberships for each row execute function public.hr_guard_owner();
create trigger employee_skills_stamp_insert before insert on public.employee_skills for each row execute function public.stamp_insert();
create trigger employee_skills_stamp_update before update on public.employee_skills for each row execute function public.stamp_update();
create trigger employee_skills_owner before update on public.employee_skills for each row execute function public.hr_guard_owner();
create trigger employee_skills_rated_by before insert or update on public.employee_skills for each row execute function public.employee_skill_rated_by();
create trigger employee_project_experience_stamp_insert before insert on public.employee_project_experience for each row execute function public.stamp_insert();
create trigger employee_project_experience_stamp_update before update on public.employee_project_experience for each row execute function public.stamp_update();
create trigger employee_project_experience_owner before update on public.employee_project_experience for each row execute function public.hr_guard_owner();
create trigger employee_project_experience_link before update on public.employee_project_experience for each row execute function public.employee_experience_guard();
create trigger pathway_levels_stamp_insert before insert on public.pathway_levels for each row execute function public.stamp_insert();
create trigger pathway_levels_stamp_update before update on public.pathway_levels for each row execute function public.stamp_update();
create trigger employee_pathway_levels_stamp_insert before insert on public.employee_pathway_levels for each row execute function public.stamp_insert();
create trigger employee_pathway_levels_stamp_update before update on public.employee_pathway_levels for each row execute function public.stamp_update();
create trigger employee_pathway_levels_owner before update on public.employee_pathway_levels for each row execute function public.hr_guard_owner();

-- ============ Reads that cross tables ============
-- The projects a person is associated with (on the project team, or planned on it up to today), with only details the
-- caller may already see on that project. Never money. Planned work after today is "ongoing", never finished.
create function public.employee_profile_projects(_tenant uuid, _employee uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not coalesce(public.hr_can_view(_tenant, _employee), false) then
    raise exception 'NOT_AUTHORISED: project experience is for the person themselves or an Owner/Admin' using errcode = 'P0001';
  end if;
  if not coalesce(public.module_enabled(_tenant, 'clients_projects'), false) then return v_out; end if;
  select coalesce(jsonb_agg(jsonb_build_object('project_id', x.id, 'reference', x.reference, 'name', x.name, 'client', x.client,
           'sector_code', x.sector_code, 'contract_form', x.contract_form, 'first_on', x.first_on, 'last_on', x.last_on, 'ongoing', x.ongoing)
           order by x.last_on desc, x.first_on desc, x.reference, x.id), '[]'::jsonb)
    into v_out
  from (
    select p.id, p.reference, p.name, c.name as client, p.sector_code, p.contract_form,
           coalesce(al.first_on, p.start_date) as first_on,
           coalesce(al.last_on, least(p.planned_finish_date, current_date)) as last_on,
           coalesce(al.ahead, false) or (al.first_on is null and p.status in ('active', 'on_hold') and p.planned_finish_date >= current_date) as ongoing
    from public.projects p
    left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
    left join lateral (
      select min(a.allocation_date) filter (where a.allocation_date <= current_date) as first_on,
             max(a.allocation_date) filter (where a.allocation_date <= current_date) as last_on,
             bool_or(a.allocation_date > current_date) as ahead
      from public.allocations a where a.tenant_id = p.tenant_id and a.project_id = p.id and a.employee_id = _employee) al on true
    where p.tenant_id = _tenant and p.status <> 'draft'
      and coalesce(public.can_view_project(_tenant, p.id), false)
      and (al.first_on is not null
        or (p.start_date <= current_date and exists (select 1 from public.project_team pt where pt.tenant_id = _tenant and pt.project_id = p.id and pt.employee_id = _employee)))
  ) x;
  return v_out;
end $fn$;
revoke all on function public.employee_profile_projects(uuid, uuid) from public, anon;
grant execute on function public.employee_profile_projects(uuid, uuid) to authenticated, service_role;

-- Saved skill ratings for the Training & Competence matrix: the same people as training_matrix() and nothing else.
create function public.skills_matrix(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare v_me uuid; v_admin boolean; v_people jsonb; v_skills jsonb;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: skills are not available to you in this business' using errcode = 'P0001';
  end if;
  v_admin := coalesce(public.hr_admin(_tenant), false);
  v_me := public.flag_me(_tenant);
  with scope as (
    select e.id, e.full_name, e.job_title
    from public.employees e
    where e.tenant_id = _tenant and e.active
      and (v_admin or (v_me is not null and e.id <> v_me and exists (
        select 1 from public.line_managers lm
        where lm.tenant_id = _tenant and lm.employee_id = e.id and lm.manager_employee_id = v_me)))
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'full_name', s.full_name, 'job_title', s.job_title) order by lower(s.full_name), s.id) from scope s), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('employee_id', k.employee_id, 'category', k.category, 'name', btrim(k.name), 'level', k.level, 'rated_by', k.rated_by) order by k.employee_id, k.id)
      from public.employee_skills k join scope s on s.id = k.employee_id where k.tenant_id = _tenant), '[]'::jsonb)
  into v_people, v_skills;
  return jsonb_build_object('scope', case when v_admin then 'all' when jsonb_array_length(v_people) > 0 then 'reports' else 'none' end,
    'can_edit', v_admin, 'me', v_me, 'people', v_people, 'skills', v_skills);
end $fn$;
revoke all on function public.skills_matrix(uuid) from public, anon;
grant execute on function public.skills_matrix(uuid) to authenticated, service_role;

-- ============ Private photos (bucket employee-photos, created separately) ============
-- A photo is reachable only at <business>/<person>/<id>.jpg, and only by that person or an Owner/Admin of that business.
create function public.employee_photo_access(_name text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce((
    select public.hr_can_view(m[1]::uuid, m[2]::uuid)
       and exists (select 1 from public.employees e where e.tenant_id = m[1]::uuid and e.id = m[2]::uuid)
    from regexp_match(_name, '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$') as m), false)
$fn$;
revoke all on function public.employee_photo_access(text) from public, anon;
grant execute on function public.employee_photo_access(text) to authenticated, service_role;

create policy "Person and Owner/Admin read profile photos" on storage.objects for select to authenticated
  using (bucket_id = 'employee-photos' and public.employee_photo_access(name));
create policy "Person and Owner/Admin add profile photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'employee-photos' and public.employee_photo_access(name));
create policy "Person and Owner/Admin remove profile photos" on storage.objects for delete to authenticated
  using (bucket_id = 'employee-photos' and public.employee_photo_access(name));
