-- Phase 4: employment documents and policy acknowledgements. Function-only tables; private bucket hr-documents (created with the storage tool).
create table public.hr_documents (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  kind text not null check (kind in ('policy', 'handbook', 'contract')),
  title text not null check (length(btrim(title)) between 1 and 200),
  employee_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check ((kind = 'contract') = (employee_id is not null))
);
create index hr_documents_tenant_idx on public.hr_documents (tenant_id, created_at);
create index hr_documents_employee_idx on public.hr_documents (tenant_id, employee_id);
revoke all on public.hr_documents from public, anon, authenticated;
grant all on public.hr_documents to service_role;
alter table public.hr_documents enable row level security;

create table public.hr_document_versions (
  id uuid primary key,
  tenant_id uuid not null,
  document_id uuid not null,
  version_no integer not null check (version_no >= 1),
  version_label text not null check (length(btrim(version_label)) between 1 and 40),
  storage_path text unique,
  employee_document_id uuid unique references public.employee_documents(id) on delete restrict,
  file_name text not null check (length(file_name) between 1 and 255),
  size_bytes bigint not null check (size_bytes > 0),
  acknowledge_by date,
  review_on date,
  request_id uuid not null,
  issued_by uuid,
  issued_by_name text not null default '',
  issued_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  unique (document_id, version_no),
  foreign key (tenant_id, document_id) references public.hr_documents (tenant_id, id) on delete restrict,
  check ((storage_path is null) <> (employee_document_id is null))
);
create unique index hr_document_versions_label_idx on public.hr_document_versions (document_id, lower(btrim(version_label)));
create index hr_document_versions_document_idx on public.hr_document_versions (tenant_id, document_id);
revoke all on public.hr_document_versions from public, anon, authenticated;
grant all on public.hr_document_versions to service_role;
alter table public.hr_document_versions enable row level security;

create table public.hr_document_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  version_id uuid not null,
  employee_id uuid not null,
  assigned_by uuid,
  assigned_at timestamptz not null default clock_timestamp(),
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  unique (version_id, employee_id),
  foreign key (tenant_id, version_id) references public.hr_document_versions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete restrict,
  check ((acknowledged_at is null) = (acknowledged_by is null))
);
create index hr_document_assignments_employee_idx on public.hr_document_assignments (tenant_id, employee_id);
create index hr_document_assignments_version_idx on public.hr_document_assignments (tenant_id, version_id);
revoke all on public.hr_document_assignments from public, anon, authenticated;
grant all on public.hr_document_assignments to service_role;
alter table public.hr_document_assignments enable row level security;

-- History is fixed: issued documents and versions never change; an assignment only ever gains its one acknowledgement.
create or replace function public.guard_hr_document_history() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'hr_document_assignments' and tg_op = 'UPDATE'
     and old.acknowledged_at is null and new.acknowledged_at is not null and new.acknowledged_by is not null
     and new.id = old.id and new.tenant_id = old.tenant_id and new.version_id = old.version_id and new.employee_id = old.employee_id
     and new.assigned_at = old.assigned_at and new.assigned_by is not distinct from old.assigned_by then
    return new;
  end if;
  raise exception 'HRDOC_HISTORY_FIXED: issued documents and acknowledgements cannot be changed or removed' using errcode = 'P0001';
end $$;
create trigger hr_documents_fixed before update or delete on public.hr_documents for each row execute function public.guard_hr_document_history();
create trigger hr_document_versions_fixed before update or delete on public.hr_document_versions for each row execute function public.guard_hr_document_history();
create trigger hr_document_assignments_fixed before update or delete on public.hr_document_assignments for each row execute function public.guard_hr_document_history();

-- ---- Private files: <tenant>/<document>/<version>.pdf ----
create or replace function public.hr_document_path_parts(_name text)
returns table (tenant_id uuid, document_id uuid, version_id uuid)
language sql immutable set search_path = public as $$
  select (p[1])::uuid, (p[2])::uuid, (left(p[3], 36))::uuid
  from (select string_to_array(_name, '/') p) s
  where array_length(p, 1) = 3
    and p[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and p[3] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
$$;
create or replace function public.can_write_hr_document_object(_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.hr_admin(x.tenant_id)
      and not exists (select 1 from public.hr_document_versions v where v.id = x.version_id)
    from public.hr_document_path_parts(_name) x), false)
$$;
-- Read: an Owner/Admin of that business, or an active person the exact registered version was assigned to.
create or replace function public.can_read_hr_document_object(_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.hr_admin(x.tenant_id) or exists (
        select 1 from public.hr_document_versions v
        join public.hr_document_assignments a on a.version_id = v.id and a.tenant_id = v.tenant_id
        where v.id = x.version_id and v.tenant_id = x.tenant_id and v.document_id = x.document_id and v.storage_path = _name
          and public.hr_self(x.tenant_id, a.employee_id))
    from public.hr_document_path_parts(_name) x), false)
$$;
revoke execute on function public.can_write_hr_document_object(text), public.can_read_hr_document_object(text) from public, anon;
grant execute on function public.can_write_hr_document_object(text), public.can_read_hr_document_object(text) to authenticated;
create policy "Authorised people read issued HR documents" on storage.objects for select to authenticated
  using (bucket_id = 'hr-documents' and public.can_read_hr_document_object(name));
create policy "Owner/Admins upload HR documents" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-documents' and public.can_write_hr_document_object(name));
-- No update or delete policies: an issued file can never be overwritten or removed through the app.

create or replace function public.hr_document_recipients_ok(_tenant uuid, _recipients uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_n integer := coalesce(cardinality(_recipients), 0);
begin
  if v_n = 0 then raise exception 'HRDOC_NO_RECIPIENTS: choose at least one person' using errcode = 'P0001'; end if;
  if v_n > 500 or v_n <> (select count(distinct r) from unnest(_recipients) r where r is not null) then
    raise exception 'HRDOC_INVALID: the list of people is not valid' using errcode = 'P0001';
  end if;
  if v_n <> (select count(*) from public.employees e where e.tenant_id = _tenant and e.active and e.id = any(_recipients)) then
    raise exception 'HRDOC_RECIPIENT: every person chosen must be an active person in this business' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.hr_document_recipients_ok(uuid, uuid[]) from public, anon, authenticated;

-- Issue a first version of a new document, or the next version of an existing one. Replay-safe on _request; stale refused.
create or replace function public.issue_hr_document(
  _tenant uuid, _request uuid, _document uuid, _version uuid, _kind text, _title text, _version_label text, _file_name text,
  _employee_document uuid, _acknowledge_by date, _review_on date, _recipients uuid[], _expected_versions integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare d public.hr_documents; v_seen record; v_count integer; v_today date; v_path text; v_meta jsonb; v_size bigint; v_file text; v_label text; c public.employee_documents;
begin
  if auth.uid() is null or not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can issue documents' using errcode = 'P0001';
  end if;
  if _request is null or _document is null or _version is null or _expected_versions is null or _expected_versions < 0 then
    raise exception 'HRDOC_INVALID: that could not be issued' using errcode = 'P0001';
  end if;
  select v.id, v.document_id into v_seen from public.hr_document_versions v where v.tenant_id = _tenant and v.request_id = _request;
  if found then
    if v_seen.id <> _version or v_seen.document_id <> _document then
      raise exception 'HRDOC_INVALID: that request was already used for another document' using errcode = 'P0001';
    end if;
    return v_seen.id;
  end if;
  v_label := btrim(coalesce(_version_label, ''));
  if length(v_label) not between 1 and 40 then raise exception 'HRDOC_INVALID: give the version, up to 40 characters' using errcode = 'P0001'; end if;
  v_today := public.tenant_today(_tenant);
  if (_acknowledge_by is not null and _acknowledge_by < v_today) or (_review_on is not null and _review_on < v_today) then
    raise exception 'HRDOC_BAD_DATES: dates must be today or later' using errcode = 'P0001';
  end if;
  perform public.hr_document_recipients_ok(_tenant, _recipients);

  select * into d from public.hr_documents x where x.id = _document for update;
  if found then
    if d.tenant_id <> _tenant then raise exception 'NOT_AUTHORISED: that document is not in this business' using errcode = 'P0001'; end if;
  else
    if _expected_versions <> 0 then raise exception 'STALE_RECORD: that document no longer matches' using errcode = 'P0001'; end if;
    if _kind is null or _kind not in ('policy', 'handbook', 'contract') or length(btrim(coalesce(_title, ''))) not between 1 and 200 then
      raise exception 'HRDOC_INVALID: give a title and choose policy, handbook or contract' using errcode = 'P0001';
    end if;
    insert into public.hr_documents (id, tenant_id, kind, title, employee_id, created_by)
    values (_document, _tenant, _kind, btrim(_title), case when _kind = 'contract' then _recipients[1] end, auth.uid())
    returning * into d;
  end if;
  select count(*) into v_count from public.hr_document_versions v where v.document_id = d.id;
  if v_count <> _expected_versions then
    raise exception 'STALE_RECORD: another version was issued since this was opened' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hr_document_versions v where v.document_id = d.id and lower(btrim(v.version_label)) = lower(v_label)) then
    raise exception 'HRDOC_VERSION_EXISTS: that version has already been issued for this document' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hr_document_versions v where v.id = _version) then
    raise exception 'HRDOC_INVALID: that could not be issued' using errcode = 'P0001';
  end if;

  if d.kind = 'contract' then
    if cardinality(_recipients) <> 1 or _recipients[1] <> d.employee_id then
      raise exception 'HRDOC_CONTRACT_ONE: a contract is issued to one person, the person it belongs to' using errcode = 'P0001';
    end if;
    select * into c from public.employee_documents x
    where x.id = _employee_document and x.tenant_id = _tenant and x.employee_id = d.employee_id and x.kind = 'contract' and x.voided_at is null;
    if not found then raise exception 'HRDOC_CONTRACT_FILE: choose a contract already stored for that person' using errcode = 'P0001'; end if;
    if exists (select 1 from public.hr_document_versions v where v.employee_document_id = c.id) then
      raise exception 'HRDOC_CONTRACT_USED: that stored contract has already been issued' using errcode = 'P0001';
    end if;
    v_path := null; v_file := c.file_name; v_size := c.size_bytes;
  else
    if _employee_document is not null then raise exception 'HRDOC_INVALID: only a contract uses a stored contract file' using errcode = 'P0001'; end if;
    v_path := _tenant::text || '/' || d.id::text || '/' || _version::text || '.pdf';
    select o.metadata into v_meta from storage.objects o where o.bucket_id = 'hr-documents' and o.name = v_path;
    if not found then raise exception 'UPLOAD_MISSING: the file did not finish uploading' using errcode = 'P0001'; end if;
    v_size := nullif(v_meta->>'size', '')::bigint;
    if coalesce(lower(v_meta->>'mimetype'), '') <> 'application/pdf' or v_size is null or v_size <= 0 or v_size > 10485760 then
      raise exception 'DOCUMENT_NOT_PDF: the file must be a PDF of 10 MB or less' using errcode = 'P0001';
    end if;
    v_file := left(coalesce(nullif(btrim(_file_name), ''), 'document.pdf'), 255);
  end if;

  insert into public.hr_document_versions (id, tenant_id, document_id, version_no, version_label, storage_path, employee_document_id, file_name, size_bytes,
    acknowledge_by, review_on, request_id, issued_by, issued_by_name)
  values (_version, _tenant, d.id, v_count + 1, v_label, v_path, case when d.kind = 'contract' then c.id end, v_file, v_size,
    _acknowledge_by, _review_on, _request, auth.uid(),
    coalesce((select e.full_name from public.employees e where e.tenant_id = _tenant and e.user_id = auth.uid()), ''));
  insert into public.hr_document_assignments (tenant_id, version_id, employee_id, assigned_by)
  select _tenant, _version, r, auth.uid() from unnest(_recipients) r;
  return _version;
end $$;

-- More people for the current version of a policy or handbook (for example a new starter). Never for contracts or older versions.
create or replace function public.add_hr_document_recipients(_tenant uuid, _version uuid, _recipients uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare v public.hr_document_versions; d public.hr_documents; v_n integer;
begin
  if auth.uid() is null or not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can issue documents' using errcode = 'P0001';
  end if;
  select * into v from public.hr_document_versions x where x.id = _version and x.tenant_id = _tenant;
  if not found then raise exception 'NOT_AUTHORISED: that document is not in this business' using errcode = 'P0001'; end if;
  select * into d from public.hr_documents x where x.id = v.document_id for update;
  if d.kind = 'contract' then raise exception 'HRDOC_CONTRACT_ONE: a contract is issued to one person, the person it belongs to' using errcode = 'P0001'; end if;
  if exists (select 1 from public.hr_document_versions x where x.document_id = d.id and x.version_no > v.version_no) then
    raise exception 'HRDOC_SUPERSEDED: a newer version has been issued' using errcode = 'P0001';
  end if;
  perform public.hr_document_recipients_ok(_tenant, _recipients);
  insert into public.hr_document_assignments (tenant_id, version_id, employee_id, assigned_by)
  select _tenant, v.id, r, auth.uid() from unnest(_recipients) r on conflict (version_id, employee_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- The person's own acknowledgement of receipt of one exact version. Never on someone's behalf; repeating it changes nothing.
create or replace function public.acknowledge_hr_document(_tenant uuid, _assignment uuid, _version uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.hr_document_assignments; v public.hr_document_versions;
begin
  if auth.uid() is null then raise exception 'NOT_AUTHORISED: sign in first' using errcode = 'P0001'; end if;
  select * into a from public.hr_document_assignments x where x.id = _assignment and x.tenant_id = _tenant for update;
  if not found or not coalesce(public.hr_self(_tenant, a.employee_id), false) then
    raise exception 'NOT_AUTHORISED: only the person a document was issued to can acknowledge it' using errcode = 'P0001';
  end if;
  if _version is null or a.version_id <> _version then
    raise exception 'HRDOC_SUPERSEDED: that is not the version issued to you here' using errcode = 'P0001';
  end if;
  if a.acknowledged_at is not null then return; end if;
  select * into v from public.hr_document_versions x where x.id = a.version_id;
  if exists (select 1 from public.hr_document_versions x where x.document_id = v.document_id and x.version_no > v.version_no) then
    raise exception 'HRDOC_SUPERSEDED: a newer version has been issued' using errcode = 'P0001';
  end if;
  if v.employee_document_id is not null and exists (select 1 from public.employee_documents e where e.id = v.employee_document_id and e.voided_at is not null) then
    raise exception 'HRDOC_WITHDRAWN: that contract has been withdrawn' using errcode = 'P0001';
  end if;
  update public.hr_document_assignments set acknowledged_at = clock_timestamp(), acknowledged_by = auth.uid() where id = a.id;
end $$;

-- One row per issued version, with where its file is (null when a stored contract has since been withdrawn).
create or replace function public.hr_document_version_rows(_tenant uuid)
returns table (version_id uuid, body jsonb) language sql stable security definer set search_path = public as $$
  select v.id, jsonb_build_object(
    'version_id', v.id, 'document_id', d.id, 'kind', d.kind, 'title', d.title, 'employee_id', d.employee_id,
    'version_no', v.version_no, 'version_label', v.version_label, 'file_name', v.file_name, 'size_bytes', v.size_bytes,
    'acknowledge_by', v.acknowledge_by, 'review_on', v.review_on, 'issued_at', v.issued_at, 'issued_by_name', v.issued_by_name,
    'latest', not exists (select 1 from public.hr_document_versions n where n.document_id = d.id and n.version_no > v.version_no),
    'bucket', case when v.storage_path is not null then 'hr-documents' else 'employee-documents' end,
    'path', coalesce(v.storage_path, (select e.storage_path from public.employee_documents e where e.id = v.employee_document_id and e.voided_at is null)))
  from public.hr_document_versions v join public.hr_documents d on d.id = v.document_id
  where v.tenant_id = _tenant
$$;
revoke execute on function public.hr_document_version_rows(uuid) from public, anon, authenticated;

-- The HR register: Owner/Admins only.
create or replace function public.hr_document_register(_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.hr_admin(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can see the documents register' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'versions', coalesce((select jsonb_agg(r.body order by r.body->>'title', r.body->>'document_id', (r.body->>'version_no')::int desc) from public.hr_document_version_rows(_tenant) r), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'version_id', a.version_id, 'employee_id', a.employee_id, 'full_name', e.full_name,
        'active', e.active, 'linked', e.user_id is not null, 'assigned_at', a.assigned_at, 'acknowledged_at', a.acknowledged_at) order by e.full_name, a.id)
      from public.hr_document_assignments a join public.employees e on e.id = a.employee_id where a.tenant_id = _tenant), '[]'::jsonb));
end $$;

-- One person's issued documents: the person themselves (active and linked) or an Owner/Admin.
create or replace function public.employee_hr_documents(_tenant uuid, _employee uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or _employee is null or not (coalesce(public.hr_self(_tenant, _employee), false)
      or (coalesce(public.hr_admin(_tenant), false) and exists (select 1 from public.employees e where e.id = _employee and e.tenant_id = _tenant))) then
    raise exception 'NOT_AUTHORISED: these documents are private to the person and Owner/Admins' using errcode = 'P0001';
  end if;
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(r.body || jsonb_build_object('assignment_id', a.id, 'assigned_at', a.assigned_at, 'acknowledged_at', a.acknowledged_at)
      order by a.assigned_at desc, a.id)
    from public.hr_document_assignments a join public.hr_document_version_rows(_tenant) r on r.version_id = a.version_id
    where a.tenant_id = _tenant and a.employee_id = _employee), '[]'::jsonb));
end $$;

revoke execute on function public.issue_hr_document(uuid, uuid, uuid, uuid, text, text, text, text, uuid, date, date, uuid[], integer),
  public.add_hr_document_recipients(uuid, uuid, uuid[]), public.acknowledge_hr_document(uuid, uuid, uuid),
  public.hr_document_register(uuid), public.employee_hr_documents(uuid, uuid) from public, anon;
grant execute on function public.issue_hr_document(uuid, uuid, uuid, uuid, text, text, text, text, uuid, date, date, uuid[], integer),
  public.add_hr_document_recipients(uuid, uuid, uuid[]), public.acknowledge_hr_document(uuid, uuid, uuid),
  public.hr_document_register(uuid), public.employee_hr_documents(uuid, uuid) to authenticated;