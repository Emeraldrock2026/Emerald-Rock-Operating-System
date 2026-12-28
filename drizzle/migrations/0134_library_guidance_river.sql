-- Editable crib cards per business, and River's separate Library scope (default off for everyone, the owner included).
-- Additive only. Nothing here changes a Library document, a released revision or anyone's existing access.

-- ============ 1. Crib cards: a business's own wording for the lightbulb cards ============
create table public.crib_cards (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  card_key text not null check (card_key ~ '^[a-z][a-z_]{1,39}$'),
  content jsonb not null,
  version integer not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, card_key)
);
alter table public.crib_cards enable row level security;
revoke all on public.crib_cards from anon, authenticated;

create function public.crib_content_ok(_c jsonb) returns boolean language sql immutable as $$
  select coalesce(jsonb_typeof(_c) = 'object' and (_c - array['title', 'how', 'rules', 'documents']) = '{}'::jsonb
    and jsonb_typeof(_c->'title') = 'string' and length(btrim(_c->>'title')) between 2 and 80
    and jsonb_typeof(_c->'how') = 'array' and jsonb_array_length(_c->'how') between 1 and 8
    and jsonb_typeof(_c->'rules') = 'array' and jsonb_array_length(_c->'rules') <= 8
    and jsonb_typeof(_c->'documents') = 'array' and jsonb_array_length(_c->'documents') <= 6
    and not exists (select 1 from jsonb_array_elements((_c->'how') || (_c->'rules')) x where jsonb_typeof(x) <> 'string' or length(btrim(x #>> '{}')) not between 1 and 300)
    and not exists (select 1 from jsonb_array_elements(_c->'documents') x where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'), false)
$$;

-- Every active member reads the business's cards. A linked Library document appears only as its current issued revision,
-- and only to a person who may read that document; anything else is simply absent, with no title or reference.
create function public.crib_cards(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean;
begin
  if not coalesce(public.is_active_member(_tenant), false) then raise exception 'NOT_AUTHORISED: guidance is for active members of this business' using errcode = 'P0001'; end if;
  v_admin := coalesce(public.is_tenant_admin(_tenant), false);
  return jsonb_build_object('admin', v_admin, 'cards', coalesce((select jsonb_agg(jsonb_build_object('key', c.card_key, 'title', c.content->>'title', 'how', c.content->'how', 'rules', c.content->'rules', 'version', c.version,
      'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'reference', d.reference, 'title', d.title, 'rev_no', r.rev_no) order by x.ord)
        from jsonb_array_elements_text(c.content->'documents') with ordinality x(id, ord)
        join public.library_documents d on d.id = x.id::uuid and d.tenant_id = _tenant and d.state = 'active'
        join public.library_revisions r on r.id = d.current_revision_id and r.status = 'published'
        where public.library_can_read(d.id)), '[]'::jsonb),
      'selected', case when v_admin then c.content->'documents' end) order by c.card_key)
    from public.crib_cards c where c.tenant_id = _tenant), '[]'::jsonb));
end $$;

create function public.crib_card_save(_tenant uuid, _key text, _content jsonb, _version integer) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.crib_cards; v integer; clean jsonb;
begin
  if not (coalesce(public.is_active_member(_tenant), false) and coalesce(public.is_tenant_admin(_tenant), false)) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change guidance cards' using errcode = 'P0001'; end if;
  if _key is null or _key !~ '^[a-z][a-z_]{1,39}$' or not public.crib_content_ok(_content) then
    raise exception 'CRIB_INVALID: check the title, the lines and the linked documents' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements_text(_content->'documents') x where not exists (select 1 from public.library_documents d where d.id = x::uuid and d.tenant_id = _tenant)) then
    raise exception 'CRIB_INVALID: a linked document is not in this business''s Library' using errcode = 'P0001'; end if;
  clean := jsonb_build_object('title', btrim(_content->>'title'), 'how', _content->'how', 'rules', _content->'rules',
    'documents', coalesce((select jsonb_agg(distinct x) from jsonb_array_elements_text(_content->'documents') x), '[]'::jsonb));
  perform pg_advisory_xact_lock(hashtextextended('crib:' || _tenant::text || ':' || _key, 0));
  select * into c from public.crib_cards where tenant_id = _tenant and card_key = _key for update;
  if coalesce(c.version, 0) <> coalesce(_version, 0) then raise exception 'STALE_RECORD: this card was changed by someone else' using errcode = 'P0001'; end if;
  if c.tenant_id is null then insert into public.crib_cards (tenant_id, card_key, content, updated_by) values (_tenant, _key, clean, auth.uid()) returning version into v;
  else update public.crib_cards set content = clean, version = version + 1, updated_by = auth.uid(), updated_at = now() where tenant_id = _tenant and card_key = _key returning version into v; end if;
  insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
  values (_tenant, 'tenant', case when c.tenant_id is null then 'insert' else 'update' end, 'crib_cards', _key, auth.uid(),
    (select m.email from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = auth.uid() limit 1), c.content, clean);
  return jsonb_build_object('key', _key, 'version', v);
end $$;

create function public.crib_card_reset(_tenant uuid, _key text) returns void language plpgsql security definer set search_path = public as $$
declare c public.crib_cards;
begin
  if not (coalesce(public.is_active_member(_tenant), false) and coalesce(public.is_tenant_admin(_tenant), false)) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can change guidance cards' using errcode = 'P0001'; end if;
  delete from public.crib_cards where tenant_id = _tenant and card_key = _key returning * into c;
  if c.tenant_id is not null then
    insert into public.audit_log (tenant_id, category, action, record_table, record_id, actor_id, actor_email, old_values, new_values)
    values (_tenant, 'tenant', 'delete', 'crib_cards', _key, auth.uid(),
      (select m.email from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = auth.uid() limit 1), c.content, null);
  end if;
end $$;

-- ============ 2. River's Library scope: switched on per person by the verified owner, off for everyone until then ============
create table public.river_library_access (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null,
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
alter table public.river_library_access enable row level security;
revoke all on public.river_library_access from anon, authenticated;

-- The installed definition, with one addition: 'library' joins the scopes only for a person the owner switched it on for.
create or replace function public.river_access(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare own boolean; enabled boolean; scopes text[]; established boolean;
begin
 select t.owner_user_id is not null into established from public.tenants t where t.id=_tenant;
 if not coalesce(established,false) or not coalesce(public.is_active_member(_tenant),false) then
   return jsonb_build_object('ready',true,'owner',false,'allowed',false,'scopes','[]'::jsonb,'emergencyOff',false,'ownerEstablished',false);
 end if;
 own:=public.river_owner(_tenant);
 if not exists(select 1 from public.tenants t join public.tenant_memberships m on m.tenant_id=t.id and m.user_id=t.owner_user_id
    where t.id=_tenant and m.status='active' and m.role='owner_admin') then
   return jsonb_build_object('ready',true,'owner',false,'allowed',false,'scopes','[]'::jsonb,'emergencyOff',false,'ownerEstablished',false);
 end if;
 if own then scopes:=array['projects','integrity']::text[];
 else select g.scopes into scopes from public.river_grants g where g.tenant_id=_tenant and g.user_id=auth.uid(); end if;
 if exists(select 1 from public.river_library_access a where a.tenant_id=_tenant and a.user_id=auth.uid()) then scopes:=coalesce(scopes,'{}')||'library'::text; end if;
 enabled:=not coalesce((select s.emergency_off from public.river_settings s where s.tenant_id=_tenant),false);
 return jsonb_build_object('ready',true,'owner',own,'allowed',enabled and cardinality(coalesce(scopes,'{}'))>0 and public.module_enabled(_tenant,'clients_projects'),
  'scopes',to_jsonb(coalesce(scopes,'{}')),'emergencyOff',not enabled,'ownerEstablished',true);
end $function$;

create function public.river_library_on(_tenant uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((a->>'allowed')::boolean and (a->'scopes') ? 'library', false) from (select public.river_access(_tenant) a) x
$$;

create function public.river_set_library(_tenant uuid, _user uuid, _on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.river_owner(_tenant) then raise exception 'NOT_AUTHORISED: only the verified owner can change River''s Library access' using errcode = 'P0001'; end if;
  if _on is null or not exists (select 1 from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = _user and m.status = 'active') then
    raise exception 'RIVER_TARGET: choose an active member of this business' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('river-control:' || _tenant::text, 0));
  if _on then insert into public.river_library_access (tenant_id, user_id, granted_by) values (_tenant, _user, auth.uid()) on conflict do nothing;
  else delete from public.river_library_access where tenant_id = _tenant and user_id = _user; end if;
  insert into public.river_control_events (tenant_id, actor_id, target_user_id, action) values (_tenant, auth.uid(), _user, case when _on then 'grant' else 'revoke' end);
end $$;

create function public.river_library_people(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.river_owner(_tenant) then raise exception 'NOT_AUTHORISED: only the verified owner can see River''s Library access' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(a.user_id order by a.user_id) from public.river_library_access a where a.tenant_id = _tenant), '[]'::jsonb);
end $$;

-- Local retrieval: the sections of current issued revisions this person may read that best match their words. No drafts,
-- no superseded, withdrawn or archived documents, no files. `external_ok` is false for Confidential and Restricted documents,
-- whose text must never be passed to an AI provider.
create function public.river_library_search(_tenant uuid, _query text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare words text[];
begin
  if not public.river_library_on(_tenant) then raise exception 'NOT_AUTHORISED: River''s Library access is not switched on for you' using errcode = 'P0001'; end if;
  select array_agg(w) into words from (select distinct w from regexp_split_to_table(lower(left(coalesce(_query, ''), 400)), '[^a-z0-9]+') w
    where length(w) >= 3 and w not in ('the','and','for','are','how','what','who','when','where','which','with','does','can','our','you','your','this','that','from','about','have','has','should','would','please','tell','find','show','document','documents','library','say','says') limit 8) x;
  if words is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x.item order by x.score desc, x.reference, x.ord) from (
    select d.reference, s.ord, sc.score, jsonb_build_object('doc', d.id, 'reference', d.reference, 'title', d.title, 'rev_no', r.rev_no, 'issued_on', r.issued_on,
        'classification', d.classification, 'external_ok', d.classification in ('public', 'internal'), 'section', s.ord, 'heading', coalesce(s.el->>'heading', ''),
        'extract', substr(b.body, greatest(1, coalesce((select min(nullif(position(w in lower(b.body)), 0)) from unnest(words) w), 1) - 80), 700)) as item
    from public.library_documents d
    join public.library_revisions r on r.id = d.current_revision_id and r.status = 'published'
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.content) = 'array' and jsonb_array_length(r.content) > 0 then r.content else '[{"heading":"","body":""}]'::jsonb end) with ordinality s(el, ord)
    cross join lateral (select coalesce(s.el->>'body', '') as body) b
    cross join lateral (select (select count(*) from unnest(words) w where position(w in lower(coalesce(s.el->>'heading', '') || ' ' || b.body)) > 0) * 2
        + (select count(*) from unnest(words) w where position(w in lower(d.reference || ' ' || d.title || ' ' || d.tags::text)) > 0) as score) sc
    where d.tenant_id = _tenant and d.state = 'active' and public.library_can_read(d.id) and sc.score > 0
    order by sc.score desc, d.reference, s.ord limit 5) x), '[]'::jsonb);
end $$;

-- Which of these documents the person may still read, and at which revision. Anything not returned must be cleared from the screen.
create function public.river_library_current(_tenant uuid, _docs uuid[]) returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.river_library_on(_tenant) then coalesce((select jsonb_agg(jsonb_build_object('doc', d.id, 'rev_no', r.rev_no))
    from public.library_documents d join public.library_revisions r on r.id = d.current_revision_id and r.status = 'published'
    where d.tenant_id = _tenant and d.id = any(_docs[1:50]) and d.state = 'active' and public.library_can_read(d.id)), '[]'::jsonb) else '[]'::jsonb end
$$;

-- Whether this person may ask River for wording on this document's draft: the same people who may edit it, with the Library scope on.
create function public.river_library_draft(_tenant uuid, _doc uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d public.library_documents;
begin
  select * into d from public.library_documents where id = _doc and tenant_id = _tenant;
  if d.id is null or not public.river_library_on(_tenant) or not (public.is_tenant_admin(_tenant) or auth.uid() = d.owner_id or auth.uid() = d.author_id)
     or d.state <> 'active' or not exists (select 1 from public.library_revisions r where r.document_id = d.id and r.status = 'draft') then
    raise exception 'NOT_AUTHORISED: River can only help the author, owner or an Owner/Admin with an open draft' using errcode = 'P0001'; end if;
  return jsonb_build_object('type', (select t.name from public.library_types t where t.id = d.type_id), 'external_ok', d.classification in ('public', 'internal'));
end $$;

-- ============ 3. Who may call what ============
revoke execute on function public.crib_content_ok(jsonb), public.crib_cards(uuid), public.crib_card_save(uuid, text, jsonb, integer), public.crib_card_reset(uuid, text),
  public.river_library_on(uuid), public.river_set_library(uuid, uuid, boolean), public.river_library_people(uuid), public.river_library_search(uuid, text),
  public.river_library_current(uuid, uuid[]), public.river_library_draft(uuid, uuid) from public, anon, authenticated;
grant execute on function public.crib_cards(uuid), public.crib_card_save(uuid, text, jsonb, integer), public.crib_card_reset(uuid, text),
  public.river_set_library(uuid, uuid, boolean), public.river_library_people(uuid), public.river_library_search(uuid, text),
  public.river_library_current(uuid, uuid[]), public.river_library_draft(uuid, uuid) to authenticated, service_role;
