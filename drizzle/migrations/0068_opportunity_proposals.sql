create or replace function public.proposal_revision_code(_n integer) returns text language plpgsql immutable set search_path = public as $$
declare n integer := _n; s text := '';
begin
  if n is null or n < 1 then return null; end if;
  while n > 0 loop n := n - 1; s := chr(65 + (n % 26)) || s; n := n / 26; end loop;
  return s;
end $$;

-- Checks and tidies a draft. Drafts may be incomplete, but never malformed: only known fields, typed and within limits.
create or replace function public.proposal_clean(_c jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare
  k text; mx text; d text; out jsonb := '{}'::jsonb; lines jsonb := '[]'::jsonb; l jsonb; item jsonb; f text;
  limits constant jsonb := '{"title":200,"attention":120,"client_address":500,"author_name":120,"author_role":120,"scope":6000,"deliverables":4000,"assumptions":4000,"exclusions":4000,"programme":1000,"vat_note":300,"terms":8000}';
  int_re constant text := '^[0-9]{1,12}$';
begin
  if _c is null or jsonb_typeof(_c) <> 'object' then raise exception 'PROPOSAL_INPUT: the draft is not valid' using errcode = 'P0001'; end if;
  if coalesce(_c->>'kind', '') not in ('proposal', 'quotation') then raise exception 'PROPOSAL_INPUT: choose proposal or quotation' using errcode = 'P0001'; end if;
  for k, mx in select key, value from jsonb_each_text(limits) loop
    if _c ? k and jsonb_typeof(_c->k) <> 'string' then raise exception 'PROPOSAL_INPUT: % is not text', k using errcode = 'P0001'; end if;
    d := btrim(coalesce(_c->>k, ''));
    if char_length(d) > mx::integer then raise exception 'PROPOSAL_TEXT: % is too long', k using errcode = 'P0001'; end if;
    out := out || jsonb_build_object(k, d);
  end loop;
  if out->>'title' = '' then raise exception 'PROPOSAL_TEXT: a title is needed' using errcode = 'P0001'; end if;
  if coalesce(_c->>'issue_date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'PROPOSAL_INPUT: the date of issue is not valid' using errcode = 'P0001'; end if;
  begin perform (_c->>'issue_date')::date; exception when others then raise exception 'PROPOSAL_INPUT: the date of issue is not valid' using errcode = 'P0001'; end;
  if jsonb_typeof(_c->'valid_days') is distinct from 'number' or (_c->>'valid_days') !~ '^[0-9]{1,3}$' or (_c->>'valid_days')::integer not between 1 and 365 then
    raise exception 'PROPOSAL_INPUT: validity is 1 to 365 days' using errcode = 'P0001';
  end if;
  if coalesce(_c->>'vat', '') not in ('add_20', 'excluded', 'none') then raise exception 'PROPOSAL_VAT: choose how VAT is treated' using errcode = 'P0001'; end if;
  if _c->>'vat' = 'none' and out->>'vat_note' = '' then raise exception 'PROPOSAL_VAT: say why no VAT is charged' using errcode = 'P0001'; end if;
  if jsonb_typeof(_c->'lines') is distinct from 'array' or jsonb_array_length(_c->'lines') > 40 then raise exception 'PROPOSAL_LINES: up to 40 fee lines' using errcode = 'P0001'; end if;
  for l in select e.value from jsonb_array_elements(_c->'lines') with ordinality as e(value, ord) order by e.ord loop
    if jsonb_typeof(l) <> 'object' or (l ? 'description' and jsonb_typeof(l->'description') <> 'string') or coalesce(l->>'kind', '') not in ('time', 'fixed') then
      raise exception 'PROPOSAL_LINES: a fee line is not valid' using errcode = 'P0001';
    end if;
    d := btrim(coalesce(l->>'description', ''));
    if char_length(d) > 300 then raise exception 'PROPOSAL_LINES: keep each description to 300 characters' using errcode = 'P0001'; end if;
    item := jsonb_build_object('description', d, 'kind', l->>'kind');
    foreach f in array (case when l->>'kind' = 'time' then array['qty', 'rate'] else array['amount'] end) loop
      if jsonb_typeof(l->f) is distinct from 'number' or (l->>f) !~ int_re then raise exception 'PROPOSAL_LINES: hours, rates and amounts must be whole pence or hundredths' using errcode = 'P0001'; end if;
      if (l->>f)::bigint > (case f when 'qty' then 10000000 when 'rate' then 100000000 else 100000000000 end) then raise exception 'PROPOSAL_LINES: a value is too large' using errcode = 'P0001'; end if;
      item := item || jsonb_build_object(f, (l->>f)::bigint);
    end loop;
    lines := lines || jsonb_build_array(item);
  end loop;
  return out || jsonb_build_object('kind', _c->>'kind', 'issue_date', _c->>'issue_date', 'valid_days', (_c->>'valid_days')::integer, 'vat', _c->>'vat', 'lines', lines);
end $$;

-- Money in whole pence. A time line is hours (in hundredths) times a rate in pence, rounded to the nearest penny; VAT at 20% is on the subtotal.
create or replace function public.proposal_totals(_c jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare sub bigint := 0; arr jsonb := '[]'::jsonb; l jsonb; p bigint; v_vat bigint;
begin
  for l in select e.value from jsonb_array_elements(coalesce(_c->'lines', '[]'::jsonb)) with ordinality as e(value, ord) order by e.ord loop
    if l->>'kind' = 'time' then p := round(((l->>'qty')::numeric * (l->>'rate')::numeric) / 100); else p := (l->>'amount')::bigint; end if;
    arr := arr || jsonb_build_array(p); sub := sub + p;
  end loop;
  v_vat := case when _c->>'vat' = 'add_20' then round(sub::numeric * 20 / 100) end;
  return jsonb_build_object('lines', arr, 'subtotal', sub, 'vat', v_vat, 'total', sub + coalesce(v_vat, 0));
end $$;

-- What still stops a draft being finalised. Empty means ready.
create or replace function public.proposal_problems(_c jsonb) returns text[] language plpgsql immutable set search_path = public as $$
declare out text[] := '{}'; t jsonb := public.proposal_totals(_c); l jsonb; i integer := 0;
begin
  if _c->>'scope' = '' then out := out || 'scope'; end if;
  if _c->>'author_name' = '' then out := out || 'author'; end if;
  if jsonb_array_length(_c->'lines') = 0 then out := out || 'lines'; end if;
  for l in select e.value from jsonb_array_elements(_c->'lines') with ordinality as e(value, ord) order by e.ord loop
    if l->>'description' = '' then out := out || 'line_description'; end if;
    if (t->'lines'->>i)::bigint <= 0 then out := out || 'line_amount'; end if;
    i := i + 1;
  end loop;
  return out;
end $$;

create table public.opportunity_proposals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  opportunity_id uuid not null,
  content jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (tenant_id, opportunity_id),
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id) on delete cascade
);
grant select on public.opportunity_proposals to authenticated;
grant all on public.opportunity_proposals to service_role;
alter table public.opportunity_proposals enable row level security;
create policy "Commercial users read proposal drafts" on public.opportunity_proposals for select to authenticated using ((select public.bd_access(tenant_id)));
create trigger opportunity_proposals_audit after insert or update on public.opportunity_proposals for each row execute function public.write_audit('commercial');

create table public.opportunity_proposal_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  opportunity_id uuid not null,
  revision_no integer not null check (revision_no >= 1),
  revision_code text not null,
  reference text,
  snapshot jsonb not null,
  basis jsonb not null,
  storage_path text not null unique,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes > 0),
  request_id uuid not null,
  finalised_at timestamptz not null default now(),
  finalised_by uuid,
  unique (tenant_id, opportunity_id, revision_no),
  unique (tenant_id, request_id),
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id) on delete cascade
);
grant select on public.opportunity_proposal_revisions to authenticated;
grant all on public.opportunity_proposal_revisions to service_role;
alter table public.opportunity_proposal_revisions enable row level security;
create policy "Commercial users read proposal revisions" on public.opportunity_proposal_revisions for select to authenticated using ((select public.bd_access(tenant_id)));

create or replace function public.guard_proposal_revision() returns trigger language plpgsql set search_path = public as $$
begin
  -- Only the removal of the whole business or opportunity (a cascade) may take revisions with it.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'IMMUTABLE: a finalised proposal revision never changes' using errcode = 'P0001';
end $$;
create trigger opportunity_proposal_revisions_locked before update or delete on public.opportunity_proposal_revisions for each row execute function public.guard_proposal_revision();
create trigger opportunity_proposal_revisions_audit after insert on public.opportunity_proposal_revisions for each row execute function public.write_audit('commercial');

alter table public.opportunity_events drop constraint opportunity_events_action_check;
alter table public.opportunity_events add constraint opportunity_events_action_check check (action in ('created', 'stage', 'won', 'number', 'proposal'));

create or replace function public.save_proposal_draft(_tenant uuid, _opportunity uuid, _content jsonb, _expected_version integer default null)
returns integer language plpgsql security definer set search_path = public as $$
declare o public.opportunities; d public.opportunity_proposals; v jsonb;
begin
  perform public.bd_guard(_tenant);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'PROPOSAL_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  v := public.proposal_clean(_content);
  select * into d from public.opportunity_proposals p where p.tenant_id = _tenant and p.opportunity_id = _opportunity for update;
  if not found then
    if _expected_version is not null then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    insert into public.opportunity_proposals (tenant_id, opportunity_id, content, created_by, updated_by) values (_tenant, _opportunity, v, auth.uid(), auth.uid());
    return 1;
  end if;
  if _expected_version is null or d.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  update public.opportunity_proposals p set content = v, version = p.version + 1, updated_at = now(), updated_by = auth.uid() where p.id = d.id;
  return d.version + 1;
end $$;

-- Freezes the saved draft as the next revision. It never issues or reserves a project number: a business on the numbering
-- standard must already have reserved one for the opportunity.
create or replace function public.finalise_proposal(_tenant uuid, _opportunity uuid, _expected_version integer, _expected jsonb, _path text, _sha256 text, _size integer, _request_id uuid, _confirmed boolean)
returns text language plpgsql security definer set search_path = public as $$
declare
  o public.opportunities; d public.opportunity_proposals; r public.opportunity_proposal_revisions;
  v_no integer; v_code text; v_snapshot jsonb; v_basis jsonb; v_problems text[];
  uuid_re constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
begin
  perform public.bd_guard(_tenant);
  if _request_id is null then raise exception 'PROPOSAL_INPUT: that could not be saved' using errcode = 'P0001'; end if;
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  select * into r from public.opportunity_proposal_revisions x where x.tenant_id = _tenant and x.request_id = _request_id;
  if found then
    if r.opportunity_id <> _opportunity then raise exception 'PROPOSAL_INPUT: that could not be saved' using errcode = 'P0001'; end if;
    return r.revision_code;
  end if;
  if _confirmed is not true then raise exception 'PROPOSAL_CONFIRM: confirm you have checked the preview' using errcode = 'P0001'; end if;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'PROPOSAL_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  select * into d from public.opportunity_proposals p where p.tenant_id = _tenant and p.opportunity_id = _opportunity for update;
  if not found then raise exception 'PROPOSAL_NOT_FOUND: save the draft first' using errcode = 'P0001'; end if;
  if _expected_version is null or d.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if o.reference is null and exists (select 1 from public.project_numbering_settings s where s.tenant_id = _tenant) then
    raise exception 'PROPOSAL_NEEDS_REFERENCE: reserve the project number for this opportunity first' using errcode = 'P0001';
  end if;
  v_problems := public.proposal_problems(d.content);
  if array_length(v_problems, 1) > 0 then raise exception 'PROPOSAL_INCOMPLETE: %', array_to_string(v_problems, ', ') using errcode = 'P0001'; end if;
  select coalesce(max(x.revision_no), 0) + 1 into v_no from public.opportunity_proposal_revisions x where x.tenant_id = _tenant and x.opportunity_id = _opportunity;
  v_code := public.proposal_revision_code(v_no);
  v_snapshot := jsonb_build_object('reference', o.reference, 'revision', v_code,
    'client_name', (select c.name from public.clients c where c.tenant_id = _tenant and c.id = o.client_id),
    'consultancy', (select t.business_name from public.tenants t where t.id = _tenant),
    'content', d.content, 'totals', public.proposal_totals(d.content),
    'valid_until', ((d.content->>'issue_date')::date + (d.content->>'valid_days')::integer)::text);
  -- The PDF was built in the browser from what the person saw; refuse it unless that is exactly what is being frozen.
  if _expected is null or _expected <> v_snapshot then raise exception 'STALE_RECORD: the document changed while it was being finalised' using errcode = 'P0001'; end if;
  v_basis := v_snapshot - 'revision';
  if exists (select 1 from public.opportunity_proposal_revisions x where x.tenant_id = _tenant and x.opportunity_id = _opportunity and x.revision_no = v_no - 1 and x.basis = v_basis) then
    raise exception 'PROPOSAL_UNCHANGED: nothing has changed since the last revision' using errcode = 'P0001';
  end if;
  if _path is null or _path !~ ('^' || _tenant::text || '/' || _opportunity::text || '/' || uuid_re || '\.pdf$')
     or not exists (select 1 from storage.objects s where s.bucket_id = 'proposals' and s.name = _path)
     or exists (select 1 from public.opportunity_proposal_revisions x where x.storage_path = _path) then
    raise exception 'PROPOSAL_FILE: the PDF was not stored' using errcode = 'P0001';
  end if;
  if coalesce(_sha256, '') !~ '^[0-9a-f]{64}$' or coalesce(_size, 0) <= 0 then raise exception 'PROPOSAL_FILE: the PDF was not stored' using errcode = 'P0001'; end if;
  insert into public.opportunity_proposal_revisions (tenant_id, opportunity_id, revision_no, revision_code, reference, snapshot, basis, storage_path, sha256, size_bytes, request_id, finalised_by)
  values (_tenant, _opportunity, v_no, v_code, o.reference, v_snapshot, v_basis, _path, _sha256, _size, _request_id, auth.uid());
  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, reason, changed_by)
  values (_tenant, _opportunity, 'proposal', o.stage, o.stage, 'Rev ' || v_code, auth.uid());
  return v_code;
end $$;

-- Stored PDFs live at <business>/<opportunity>/<file>.pdf; access follows the opportunities permission.
create or replace function public.proposal_object_ok(_name text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(coalesce(_name, ''), '/');
  u constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) is distinct from 3 or parts[1] !~ u or parts[2] !~ u or parts[3] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' then return false; end if;
  return coalesce(public.bd_access(parts[1]::uuid) and exists (select 1 from public.opportunities o where o.tenant_id = parts[1]::uuid and o.id = parts[2]::uuid), false);
end $$;
create policy "Commercial users read proposal PDFs" on storage.objects for select to authenticated using (bucket_id = 'proposals' and public.proposal_object_ok(name));
create policy "Commercial users store proposal PDFs" on storage.objects for insert to authenticated with check (bucket_id = 'proposals' and public.proposal_object_ok(name));

revoke execute on function public.proposal_revision_code(integer), public.proposal_clean(jsonb), public.proposal_totals(jsonb), public.proposal_problems(jsonb),
  public.save_proposal_draft(uuid, uuid, jsonb, integer), public.finalise_proposal(uuid, uuid, integer, jsonb, text, text, integer, uuid, boolean), public.proposal_object_ok(text), public.guard_proposal_revision() from public, anon;
grant execute on function public.proposal_revision_code(integer), public.proposal_clean(jsonb), public.proposal_totals(jsonb), public.proposal_problems(jsonb),
  public.save_proposal_draft(uuid, uuid, jsonb, integer), public.finalise_proposal(uuid, uuid, integer, jsonb, text, text, integer, uuid, boolean), public.proposal_object_ok(text) to authenticated, service_role;