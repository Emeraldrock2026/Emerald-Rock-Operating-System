-- PROPOSED, NOT APPLIED. Versioned, immutable programme integrity assessment history.
-- This file is deliberately kept outside drizzle/migrations so that no migration run can pick it up. Preview and the published app
-- share one database, so it must be reviewed and approved by Dan before it is applied through the normal migration route.
-- Additive only: one new table and two functions; no bucket or storage policy changes. Nothing existing is altered or dropped.
--
-- Design: an assessment is computed by trusted server code from the stored original file, never accepted from the browser.
--   1. The person uploads the original file to the existing private project-files bucket through record_project_file_version()
--      (existing rule: stored once, access follows project roles and module switches).
--   2. A server function checks can_assess_programme() AS THE USER, reads the stored bytes, computes the SHA-256, runs the same
--      deterministic engine (src/lib/domain/programme-integrity) and calls save_programme_assessment() with the service role.
--   3. Every run is a new row. Rows can never be updated or deleted. A re-run never overwrites an earlier assessment.
--   4. Verified scheduler evidence (critical path test, CPLI) can only ever be attached by that server path from an independently
--      generated file bound to the same source hash; there is no column or function a browser caller can use to mark it verified.

create table public.programme_assessments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  -- The Programmes register revision this assessment belongs to (project_records, module 'programmes').
  record_id uuid not null,
  -- The exact stored original file that was assessed, and the optional accepted baseline file.
  source_file_version_id uuid not null,
  baseline_file_version_id uuid,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  baseline_sha256 text check (baseline_sha256 is null or baseline_sha256 ~ '^[0-9a-f]{64}$'),
  source_file_name text not null check (length(source_file_name) between 1 and 255),
  source_format text not null check (source_format in ('xer','json')),
  source_bytes bigint not null check (source_bytes between 1 and 52428800),
  parser_version text not null,
  engine_version text not null,
  profile_id text not null,
  profile jsonb not null,
  -- The full deterministic report (checks, evidence, coverage, warnings) and the revision comparison, exactly as computed.
  report jsonb not null,
  comparison jsonb,
  score numeric(5,2),
  coverage numeric(5,2),
  provisional boolean not null,
  data_date_source text not null check (data_date_source in ('file','confirmed')),
  uploaded_by uuid not null,
  assessed_by uuid not null,
  assessed_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, record_id) references public.project_records (tenant_id, id) on delete restrict,
  check ((baseline_file_version_id is null) = (baseline_sha256 is null))
);
create index programme_assessments_record_idx on public.programme_assessments (tenant_id, record_id, assessed_at desc);
alter table public.programme_assessments enable row level security;
grant select on public.programme_assessments to authenticated;
grant all on public.programme_assessments to service_role;

-- Read: people who can open the project, while Programmes is on for the business and the project. No write policies at all.
create policy "Project viewers read programme assessments" on public.programme_assessments for select to authenticated
  using (public.can_view_project(tenant_id, project_id) and public.project_module_active(tenant_id, project_id, 'programmes'));

-- Append-only: the existing guard refuses every update and delete, for every role.
create trigger guard_programme_assessments before update or delete on public.programme_assessments
  for each row execute function public.guard_append_only();

-- Checked as the signed-in user before any server-side processing. Returns true or false, never null.
create function public.can_assess_programme(_tenant uuid, _project uuid, _record uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.can_contribute_project(_tenant, _project), false)
     and coalesce(public.project_module_active(_tenant, _project, 'programmes'), false)
     and exists (select 1 from public.project_records r where r.tenant_id = _tenant and r.project_id = _project and r.id = _record and r.module_id = 'programmes')
$$;
revoke all on function public.can_assess_programme(uuid, uuid, uuid) from public, anon;
grant execute on function public.can_assess_programme(uuid, uuid, uuid) to authenticated;

-- Saved only by the server (service role) after can_assess_programme() passed as the user. Re-checks every binding itself:
-- the record, both file versions and the project must all belong to the same business and project.
create function public.save_programme_assessment(_tenant uuid, _project uuid, _record uuid, _user uuid, _source_version uuid, _baseline_version uuid,
  _source jsonb, _baseline_sha256 text, _parser_version text, _engine_version text, _profile jsonb, _report jsonb, _comparison jsonb, _data_date_source text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_uploader uuid;
begin
  if not exists (select 1 from public.project_records r where r.tenant_id = _tenant and r.project_id = _project and r.id = _record and r.module_id = 'programmes') then
    raise exception 'ASSESSMENT_RECORD: the programme revision is not in this project' using errcode = 'P0001'; end if;
  if not coalesce(public.project_module_active(_tenant, _project, 'programmes'), false)
     or not exists (select 1 from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = _user and m.status = 'active')
     or not (exists (select 1 from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = _user and m.status = 'active' and m.role = 'owner_admin')
       or exists (select 1 from public.project_team pt join public.employees e on e.tenant_id=pt.tenant_id and e.id=pt.employee_id where pt.tenant_id=_tenant and pt.project_id=_project and e.user_id=_user and e.active and pt.project_role in ('project_admin','member'))) then
    raise exception 'ASSESSMENT_ACCESS: the person no longer has contributor access to this programme' using errcode='P0001'; end if;
  select v.uploaded_by into v_uploader from public.project_file_versions v join public.project_files f on f.tenant_id = v.tenant_id and f.id = v.file_id
    where v.tenant_id = _tenant and v.id = _source_version and f.project_id = _project and f.module_id = 'programmes'
      and exists (select 1 from public.project_records r where r.tenant_id=_tenant and r.project_id=_project and r.id=_record
        and r.fields->>'file_id'=f.id::text and r.fields->>'file_version'=v.version_no::text);
  if not found then raise exception 'ASSESSMENT_FILE: the programme file is not stored in this project' using errcode = 'P0001'; end if;
  if _baseline_version is not null and not exists (select 1 from public.project_file_versions v join public.project_files f on f.tenant_id = v.tenant_id and f.id = v.file_id
    where v.tenant_id = _tenant and v.id = _baseline_version and f.project_id = _project and f.module_id = 'programmes'
      and exists (select 1 from public.project_records r where r.tenant_id=_tenant and r.project_id=_project and r.module_id='programmes'
        and r.fields->>'file_id'=f.id::text and r.fields->>'file_version'=v.version_no::text and r.fields->>'kind'='accepted')) then
    raise exception 'ASSESSMENT_BASELINE: the baseline file is not stored in this project' using errcode = 'P0001'; end if;
  insert into public.programme_assessments (tenant_id, project_id, record_id, source_file_version_id, baseline_file_version_id, source_sha256, baseline_sha256, source_file_name, source_format,
    source_bytes, parser_version, engine_version, profile_id, profile, report, comparison, score, coverage, provisional, data_date_source, uploaded_by, assessed_by)
  values (_tenant, _project, _record, _source_version, _baseline_version, _source->>'sha256', _baseline_sha256, _source->>'fileName', _source->>'format',
    (_source->>'sizeBytes')::bigint, _parser_version, _engine_version, _profile->>'id', _profile, _report, _comparison,
    (_report->'summary'->>'score')::numeric, (_report->'summary'->>'coverage')::numeric, coalesce((_report->'summary'->>'provisional')::boolean, true), _data_date_source, coalesce(v_uploader, _user), _user)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.save_programme_assessment(uuid, uuid, uuid, uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_programme_assessment(uuid, uuid, uuid, uuid, uuid, uuid, jsonb, text, text, text, jsonb, jsonb, jsonb, text) to service_role;

-- Before applying: add/validate tenant-composite foreign keys to project_file_versions (which currently has no tenant/id unique key),
-- validate the source version against the frozen register revision, and independently verify baseline identity/acceptance and bytes.
-- Confirm the column names of project_file_versions / project_files against the live schema (uploaded_by, file_id,
-- project_id) and adjust this file, then run docs/programme-integrity/proposed/programme_assessments_acceptance.sql (rolled back).
