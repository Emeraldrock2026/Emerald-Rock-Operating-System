-- Plan: saved programmes and templates for proposals and consultancy work, and the programme appendix of a proposal.
-- Additive only: three new tables, their helper functions and policies. No existing table, function, policy or row is changed.

create table public.plan_programmes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  request_id uuid not null,
  kind text not null default 'programme' check (kind in ('programme', 'template')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  revision text not null default 'A' check (revision ~ '^[A-Za-z0-9.\-]{1,12}$'),
  project_id uuid,
  opportunity_id uuid,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  version integer not null default 1,
  archived_at timestamptz,
  archived_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete restrict,
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id) on delete restrict,
  constraint plan_templates_unlinked check (kind = 'programme' or (project_id is null and opportunity_id is null))
);
create index plan_programmes_list_idx on public.plan_programmes (tenant_id, kind, updated_at desc, id);
create index plan_programmes_project_idx on public.plan_programmes (tenant_id, project_id) where project_id is not null;
create index plan_programmes_opportunity_idx on public.plan_programmes (tenant_id, opportunity_id) where opportunity_id is not null;
comment on table public.plan_programmes is 'Plan: programmes and reusable templates. Read through its policy; every change goes through the plan_* functions.';

-- Who may use Plan at all: an active member of an active business with Clients & Projects switched on.
create function public.plan_access(_tenant uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.is_active_member(_tenant) and public.module_enabled(_tenant, 'clients_projects'), false)
$$;
-- Who may read one programme. A programme tied to an enquiry follows the pipeline rule (Owner/Admin with Commercial) for everyone,
-- its author included. Otherwise: its author, an Owner/Admin, or someone who can see the project it is tied to. Templates are shared.
create function public.plan_can_read(_tenant uuid, _kind text, _created_by uuid, _project uuid, _opportunity uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.plan_access(_tenant) and case
    when _opportunity is not null then public.bd_access(_tenant)
    when _kind = 'template' then true
    when _created_by = auth.uid() or public.is_tenant_admin(_tenant) then true
    when _project is not null then public.can_view_project(_tenant, _project)
    else false end, false)
$$;
-- Who may change one programme: its author or an Owner/Admin, who can still see whatever it is tied to.
create function public.plan_can_write(_tenant uuid, _created_by uuid, _project uuid, _opportunity uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.plan_access(_tenant) and (_created_by = auth.uid() or public.is_tenant_admin(_tenant))
    and (_opportunity is null or public.bd_access(_tenant))
    and (_project is null or public.can_view_project(_tenant, _project)), false)
$$;
-- The saved document is checked in full by the app; the database bounds its size and shape so one save cannot fill the table.
create function public.plan_content_ok(_content jsonb) returns boolean language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(_content) = 'object' and octet_length(_content::text) <= 1500000
    and jsonb_typeof(_content -> 'activities') = 'array' and jsonb_array_length(_content -> 'activities') <= 1000, false)
$$;

grant select on public.plan_programmes to authenticated;
grant all on public.plan_programmes to service_role;
alter table public.plan_programmes enable row level security;
create policy "People read the programmes they may see" on public.plan_programmes for select to authenticated
  using ((select public.plan_can_read(tenant_id, kind, created_by, project_id, opportunity_id)));

create function public.plan_note(_tenant uuid, _category text, _action text, _table text, _id uuid, _values jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
  values (_tenant, _category, case when _action in ('plan_created', 'plan_appendix_attached', 'plan_appendix_issued') then 'insert' when _action = 'plan_appendix_removed' then 'delete' else 'update' end,
    _table, _id::text, auth.uid(), (select email from auth.users where id = auth.uid()), null, coalesce(_values, '{}'::jsonb) || jsonb_build_object('event', _action));
end $$;

-- Links are checked as the person: a project they can see, an enquiry only with pipeline access. Never another business's.
create function public.plan_check_links(_tenant uuid, _kind text, _project uuid, _opportunity uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if _kind = 'template' and (_project is not null or _opportunity is not null) then raise exception 'PLAN_TEMPLATE_LINK: a template is not tied to a project or proposal' using errcode = 'P0001'; end if;
  if _project is not null and not (exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project) and public.can_view_project(_tenant, _project)) then
    raise exception 'PLAN_LINK_REFUSED: that project is not available to you' using errcode = 'P0001';
  end if;
  if _opportunity is not null and not (public.bd_access(_tenant) and exists (select 1 from public.opportunities o where o.tenant_id = _tenant and o.id = _opportunity)) then
    raise exception 'PLAN_LINK_REFUSED: that proposal is not available to you' using errcode = 'P0001';
  end if;
end $$;

-- Creates a programme or template. The same request never creates two, so a retry after a lost reply is safe.
create function public.plan_create(_tenant uuid, _request_id uuid, _kind text, _title text, _revision text, _project uuid, _opportunity uuid, _content jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.plan_access(_tenant) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  if _request_id is null or _kind is null or _kind not in ('programme', 'template') then raise exception 'PLAN_INVALID: the programme could not be read' using errcode = 'P0001'; end if;
  select p.id into v_id from public.plan_programmes p where p.tenant_id = _tenant and p.request_id = _request_id and p.created_by = auth.uid();
  if found then return v_id; end if;
  if not public.plan_content_ok(_content) then raise exception 'PLAN_TOO_LARGE: the programme is too large to save' using errcode = 'P0001'; end if;
  perform public.plan_check_links(_tenant, _kind, _project, _opportunity);
  insert into public.plan_programmes (tenant_id, request_id, kind, title, revision, project_id, opportunity_id, content, created_by, updated_by)
  values (_tenant, _request_id, _kind, btrim(_title), coalesce(nullif(btrim(_revision), ''), 'A'), _project, _opportunity, _content, auth.uid(), auth.uid())
  returning id into v_id;
  perform public.plan_note(_tenant, 'project', 'plan_created', 'plan_programmes', v_id, jsonb_build_object('kind', _kind, 'title', btrim(_title), 'project_id', _project, 'opportunity_id', _opportunity));
  return v_id;
end $$;

create function public.plan_locked(_tenant uuid, _id uuid, _expected_version integer) returns public.plan_programmes
language plpgsql security definer set search_path = public as $$
declare p public.plan_programmes;
begin
  select * into p from public.plan_programmes x where x.tenant_id = _tenant and x.id = _id for update;
  if not found or not public.plan_can_read(p.tenant_id, p.kind, p.created_by, p.project_id, p.opportunity_id) then raise exception 'PLAN_NOT_FOUND: that programme is not available' using errcode = 'P0001'; end if;
  if not public.plan_can_write(p.tenant_id, p.created_by, p.project_id, p.opportunity_id) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  if _expected_version is null or p.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  return p;
end $$;

-- Autosave. Refused when someone else saved first, so two windows never overwrite each other silently.
create function public.plan_save(_tenant uuid, _id uuid, _expected_version integer, _title text, _revision text, _content jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare p public.plan_programmes;
begin
  p := public.plan_locked(_tenant, _id, _expected_version);
  if p.archived_at is not null then raise exception 'PLAN_ARCHIVED: restore this programme before changing it' using errcode = 'P0001'; end if;
  if not public.plan_content_ok(_content) then raise exception 'PLAN_TOO_LARGE: the programme is too large to save' using errcode = 'P0001'; end if;
  update public.plan_programmes set title = btrim(_title), revision = coalesce(nullif(btrim(_revision), ''), 'A'), content = _content,
    version = version + 1, updated_at = now(), updated_by = auth.uid() where tenant_id = _tenant and id = _id;
  return p.version + 1;
end $$;

create function public.plan_rename(_tenant uuid, _id uuid, _expected_version integer, _title text)
returns integer language plpgsql security definer set search_path = public as $$
declare p public.plan_programmes;
begin
  p := public.plan_locked(_tenant, _id, _expected_version);
  update public.plan_programmes set title = btrim(_title), version = version + 1, updated_at = now(), updated_by = auth.uid() where tenant_id = _tenant and id = _id;
  perform public.plan_note(_tenant, 'project', 'plan_renamed', 'plan_programmes', _id, jsonb_build_object('from', p.title, 'to', btrim(_title)));
  return p.version + 1;
end $$;

create function public.plan_archive(_tenant uuid, _id uuid, _expected_version integer, _archived boolean)
returns integer language plpgsql security definer set search_path = public as $$
declare p public.plan_programmes;
begin
  p := public.plan_locked(_tenant, _id, _expected_version);
  update public.plan_programmes set archived_at = case when _archived then coalesce(archived_at, now()) end, archived_by = case when _archived then coalesce(archived_by, auth.uid()) end,
    version = version + 1, updated_by = auth.uid() where tenant_id = _tenant and id = _id;
  perform public.plan_note(_tenant, 'project', case when _archived then 'plan_archived' else 'plan_restored' end, 'plan_programmes', _id, jsonb_build_object('title', p.title));
  return p.version + 1;
end $$;

-- The current programme appendix of a proposal: at most one per enquiry, replaceable until a final copy is made.
create table public.plan_proposal_appendices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  opportunity_id uuid not null,
  programme_id uuid not null,
  programme_version integer not null,
  programme_title text not null,
  programme_revision text not null,
  page_size text not null check (page_size in ('A4', 'A3')),
  pages integer not null check (pages between 1 and 200),
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes > 0),
  attached_at timestamptz not null default now(),
  attached_by uuid not null,
  unique (tenant_id, opportunity_id),
  unique (tenant_id, id),
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id) on delete restrict,
  foreign key (tenant_id, programme_id) references public.plan_programmes (tenant_id, id) on delete restrict
);
create index plan_proposal_appendices_programme_idx on public.plan_proposal_appendices (tenant_id, programme_id);
grant select on public.plan_proposal_appendices to authenticated;
grant all on public.plan_proposal_appendices to service_role;
alter table public.plan_proposal_appendices enable row level security;
create policy "Commercial users read programme appendices" on public.plan_proposal_appendices for select to authenticated using ((select public.bd_access(tenant_id)));

-- What each final copy of a proposal carried as its programme appendix. Written once, never changed.
create table public.plan_appendix_issues (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  opportunity_id uuid not null,
  revision_id uuid not null unique references public.opportunity_proposal_revisions (id) on delete restrict,
  programme_id uuid not null,
  programme_version integer not null,
  programme_title text not null,
  programme_revision text not null,
  page_size text not null,
  pages integer not null,
  sha256 text not null,
  size_bytes integer not null,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null,
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id) on delete restrict,
  foreign key (tenant_id, programme_id) references public.plan_programmes (tenant_id, id) on delete restrict
);
create index plan_appendix_issues_opportunity_idx on public.plan_appendix_issues (tenant_id, opportunity_id);
create index plan_appendix_issues_programme_idx on public.plan_appendix_issues (tenant_id, programme_id);
grant select on public.plan_appendix_issues to authenticated;
grant all on public.plan_appendix_issues to service_role;
alter table public.plan_appendix_issues enable row level security;
create policy "Commercial users read issued programme appendices" on public.plan_appendix_issues for select to authenticated using ((select public.bd_access(tenant_id)));
create function public.plan_appendix_issue_locked() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'PLAN_APPENDIX_ISSUED: the record of an issued appendix cannot be changed' using errcode = 'P0001'; end $$;
create trigger plan_appendix_issues_locked before update or delete on public.plan_appendix_issues for each row execute function public.plan_appendix_issue_locked();

-- Ties (or unties) a programme to a project and/or an enquiry. A programme attached to a proposal stays with that proposal.
create function public.plan_link(_tenant uuid, _id uuid, _expected_version integer, _project uuid, _opportunity uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare p public.plan_programmes;
begin
  p := public.plan_locked(_tenant, _id, _expected_version);
  perform public.plan_check_links(_tenant, p.kind, _project, _opportunity);
  if p.opportunity_id is distinct from _opportunity and exists (select 1 from public.plan_proposal_appendices a where a.tenant_id = _tenant and a.programme_id = _id) then
    raise exception 'PLAN_ATTACHED: remove this programme from the proposal before changing its proposal link' using errcode = 'P0001';
  end if;
  update public.plan_programmes set project_id = _project, opportunity_id = _opportunity, version = version + 1, updated_at = now(), updated_by = auth.uid() where tenant_id = _tenant and id = _id;
  perform public.plan_note(_tenant, 'project', 'plan_linked', 'plan_programmes', _id, jsonb_build_object('project_id', _project, 'opportunity_id', _opportunity));
  return p.version + 1;
end $$;

-- Attaches the stored PDF of exactly the saved programme to its proposal. Replaces an earlier attachment; issued copies are untouched.
create function public.plan_attach_appendix(_tenant uuid, _programme uuid, _expected_version integer, _path text, _sha256 text, _size integer, _pages integer, _page_size text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.plan_programmes; o public.opportunities; v_old text; v_id uuid;
begin
  if not public.bd_access(_tenant) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  p := public.plan_locked(_tenant, _programme, _expected_version);
  if p.kind <> 'programme' or p.archived_at is not null or p.opportunity_id is null then raise exception 'PLAN_NOT_LINKED: link this programme to a proposal first' using errcode = 'P0001'; end if;
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = p.opportunity_id for update;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'PROPOSAL_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  if _path is null or _path !~ ('^' || _tenant::text || '/' || p.opportunity_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
     or _sha256 is null or _sha256 !~ '^[0-9a-f]{64}$' or coalesce(_size, 0) <= 0 or coalesce(_pages, 0) not between 1 and 200 or _page_size is null or _page_size not in ('A4', 'A3')
     or not exists (select 1 from storage.objects s where s.bucket_id = 'proposals' and s.name = _path and s.owner_id = auth.uid()::text)
     or exists (select 1 from public.opportunity_proposal_revisions r where r.storage_path = _path) then
    raise exception 'PLAN_APPENDIX_FILE: the programme PDF was not stored' using errcode = 'P0001';
  end if;
  select a.storage_path into v_old from public.plan_proposal_appendices a where a.tenant_id = _tenant and a.opportunity_id = p.opportunity_id;
  delete from public.plan_proposal_appendices a where a.tenant_id = _tenant and a.opportunity_id = p.opportunity_id;
  insert into public.plan_proposal_appendices (tenant_id, opportunity_id, programme_id, programme_version, programme_title, programme_revision, page_size, pages, storage_path, sha256, size_bytes, attached_by)
  values (_tenant, p.opportunity_id, p.id, p.version, p.title, p.revision, _page_size, _pages, _path, _sha256, _size, auth.uid()) returning id into v_id;
  perform public.plan_note(_tenant, 'commercial', 'plan_appendix_attached', 'plan_proposal_appendices', v_id, jsonb_build_object('opportunity_id', p.opportunity_id, 'programme_id', p.id, 'revision', p.revision, 'pages', _pages));
  return jsonb_build_object('id', v_id, 'replaced_path', v_old);
end $$;

-- Takes the current appendix off a proposal. Final copies already made keep theirs. Returns the stored file's path so it can be removed.
create function public.plan_remove_appendix(_tenant uuid, _opportunity uuid) returns text language plpgsql security definer set search_path = public as $$
declare v_path text; v_id uuid;
begin
  if not public.bd_access(_tenant) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  delete from public.plan_proposal_appendices a where a.tenant_id = _tenant and a.opportunity_id = _opportunity returning a.storage_path, a.id into v_path, v_id;
  if v_id is null then return null; end if;
  perform public.plan_note(_tenant, 'commercial', 'plan_appendix_removed', 'plan_proposal_appendices', v_id, jsonb_build_object('opportunity_id', _opportunity));
  return v_path;
end $$;

-- Records which appendix a final copy carried, straight after that copy is stored by the same person. Once per final copy.
create function public.plan_record_appendix_issue(_tenant uuid, _opportunity uuid, _revision uuid, _sha256 text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.plan_proposal_appendices; r public.opportunity_proposal_revisions; v_id uuid;
begin
  if not public.bd_access(_tenant) then raise exception 'NOT_AUTHORISED' using errcode = 'P0001'; end if;
  select * into r from public.opportunity_proposal_revisions x where x.tenant_id = _tenant and x.opportunity_id = _opportunity and x.id = _revision;
  if not found or r.finalised_by is distinct from auth.uid() or r.finalised_at < now() - interval '15 minutes' then raise exception 'PLAN_APPENDIX_ISSUE: that final copy cannot take an appendix record' using errcode = 'P0001'; end if;
  select i.id into v_id from public.plan_appendix_issues i where i.revision_id = _revision;
  if found then return v_id; end if;
  select * into a from public.plan_proposal_appendices x where x.tenant_id = _tenant and x.opportunity_id = _opportunity;
  if not found or a.sha256 is distinct from _sha256 then raise exception 'PLAN_APPENDIX_ISSUE: the attached programme changed while the final copy was made' using errcode = 'P0001'; end if;
  insert into public.plan_appendix_issues (tenant_id, opportunity_id, revision_id, programme_id, programme_version, programme_title, programme_revision, page_size, pages, sha256, size_bytes, recorded_by)
  values (_tenant, _opportunity, _revision, a.programme_id, a.programme_version, a.programme_title, a.programme_revision, a.page_size, a.pages, a.sha256, a.size_bytes, auth.uid()) returning id into v_id;
  perform public.plan_note(_tenant, 'commercial', 'plan_appendix_issued', 'plan_appendix_issues', v_id, jsonb_build_object('opportunity_id', _opportunity, 'revision_id', _revision, 'programme_id', a.programme_id));
  return v_id;
end $$;

revoke execute on function public.plan_access(uuid), public.plan_can_read(uuid, text, uuid, uuid, uuid), public.plan_can_write(uuid, uuid, uuid, uuid), public.plan_content_ok(jsonb),
  public.plan_note(uuid, text, text, text, uuid, jsonb), public.plan_check_links(uuid, text, uuid, uuid), public.plan_locked(uuid, uuid, integer), public.plan_appendix_issue_locked(),
  public.plan_create(uuid, uuid, text, text, text, uuid, uuid, jsonb), public.plan_save(uuid, uuid, integer, text, text, jsonb), public.plan_rename(uuid, uuid, integer, text),
  public.plan_archive(uuid, uuid, integer, boolean), public.plan_link(uuid, uuid, integer, uuid, uuid),
  public.plan_attach_appendix(uuid, uuid, integer, text, text, integer, integer, text), public.plan_remove_appendix(uuid, uuid), public.plan_record_appendix_issue(uuid, uuid, uuid, text)
  from public, anon;
grant execute on function public.plan_access(uuid), public.plan_can_read(uuid, text, uuid, uuid, uuid), public.plan_can_write(uuid, uuid, uuid, uuid),
  public.plan_create(uuid, uuid, text, text, text, uuid, uuid, jsonb), public.plan_save(uuid, uuid, integer, text, text, jsonb), public.plan_rename(uuid, uuid, integer, text),
  public.plan_archive(uuid, uuid, integer, boolean), public.plan_link(uuid, uuid, integer, uuid, uuid),
  public.plan_attach_appendix(uuid, uuid, integer, text, text, integer, integer, text), public.plan_remove_appendix(uuid, uuid), public.plan_record_appendix_issue(uuid, uuid, uuid, text)
  to authenticated, service_role;
revoke execute on function public.plan_note(uuid, text, text, text, uuid, jsonb), public.plan_check_links(uuid, text, uuid, uuid), public.plan_locked(uuid, uuid, integer) from authenticated;
