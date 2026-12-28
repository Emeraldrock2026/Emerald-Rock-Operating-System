-- Library: controlled documents for each business. Additive only: new tables, functions and storage rules.
-- Every table is function-only: signed-in people hold no direct table rights, so each read and change is decided here,
-- as the signed-in person, inside their own business. Nothing existing is altered and no row is created for any business
-- until one of its members first opens the Library (which only adds that business's settings and document types).

-- ============ 1. Tables ============
create table public.library_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  prefix text not null check (prefix ~ '^[A-Z]{2,4}$'),
  creators text not null default 'managers' check (creators in ('admins', 'managers', 'everyone')),
  allow_author_approval boolean not null default false,
  reminder_days integer not null default 30 check (reminder_days between 1 and 180),
  escalation_days integer not null default 14 check (escalation_days between 0 and 180),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table public.library_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null check (code ~ '^[A-Z]{2,3}$'),
  name text not null check (length(btrim(name)) between 2 and 80),
  sections jsonb not null default '[]'::jsonb,
  external boolean not null default false,
  review_months integer not null default 12 check (review_months between 1 and 120),
  retention_years integer not null default 7 check (retention_years between 1 and 100),
  active boolean not null default true,
  sort integer not null default 100,
  next_no integer not null default 1 check (next_no >= 1),
  version integer not null default 1,
  unique (tenant_id, code),
  unique (tenant_id, id)
);

create table public.library_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  type_id uuid not null,
  reference text not null,
  title text not null check (length(btrim(title)) between 3 and 200),
  classification text not null default 'internal' check (classification in ('public', 'internal', 'confidential', 'restricted')),
  owner_id uuid not null,
  author_id uuid not null,
  reviewer_id uuid,
  approver_id uuid,
  state text not null default 'active' check (state in ('active', 'withdrawn', 'archived')),
  state_note text not null default '',
  current_revision_id uuid,
  review_due date,
  retention_review_on date,
  tags jsonb not null default '[]'::jsonb,
  source jsonb not null default '{}'::jsonb,
  client_request_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (tenant_id, reference),
  unique (tenant_id, id),
  unique (tenant_id, client_request_id),
  foreign key (tenant_id, type_id) references public.library_types (tenant_id, id)
);
create index library_documents_type_idx on public.library_documents (tenant_id, type_id);

create table public.library_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  rev_no integer not null check (rev_no >= 1),
  status text not null default 'draft' check (status in ('draft', 'review', 'approval', 'approved', 'published', 'superseded')),
  title text not null check (length(btrim(title)) between 3 and 200),
  content jsonb not null default '[]'::jsonb,
  file_path text, file_name text, file_size bigint,
  change_description text not null default '',
  submitted_by uuid, submitted_at timestamptz,
  reviewed_by uuid, reviewed_at timestamptz,
  approved_by uuid, approved_at timestamptz,
  published_by uuid, published_at timestamptz,
  issued_on date,
  content_hash text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  unique (document_id, rev_no),
  unique (tenant_id, id),
  foreign key (tenant_id, document_id) references public.library_documents (tenant_id, id) on delete cascade
);
-- One revision in progress and one current released revision per document, whatever two people do at once.
create unique index library_revisions_one_working on public.library_revisions (document_id) where status in ('draft', 'review', 'approval', 'approved');
create unique index library_revisions_one_current on public.library_revisions (document_id) where status = 'published';

create table public.library_access (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  document_id uuid not null,
  user_id uuid,
  role public.tenant_role,
  check ((user_id is null) <> (role is null)),
  unique (document_id, user_id),
  unique (document_id, role),
  foreign key (tenant_id, document_id) references public.library_documents (tenant_id, id) on delete cascade
);
create index library_access_user_idx on public.library_access (user_id);

create table public.library_distribution (
  tenant_id uuid not null,
  document_id uuid not null,
  user_id uuid not null,
  primary key (document_id, user_id),
  foreign key (tenant_id, document_id) references public.library_documents (tenant_id, id) on delete cascade
);
create index library_distribution_user_idx on public.library_distribution (user_id);

create table public.library_acknowledgements (
  tenant_id uuid not null,
  revision_id uuid not null,
  user_id uuid not null,
  acknowledged_at timestamptz not null default now(),
  primary key (revision_id, user_id),
  foreign key (tenant_id, revision_id) references public.library_revisions (tenant_id, id) on delete cascade
);

create table public.library_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  document_id uuid,
  revision_id uuid,
  actor_id uuid,
  actor_name text not null default '',
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index library_events_document_idx on public.library_events (tenant_id, document_id, id);

alter table public.library_settings enable row level security;
alter table public.library_types enable row level security;
alter table public.library_documents enable row level security;
alter table public.library_revisions enable row level security;
alter table public.library_access enable row level security;
alter table public.library_distribution enable row level security;
alter table public.library_acknowledgements enable row level security;
alter table public.library_events enable row level security;
revoke all on public.library_settings, public.library_types, public.library_documents, public.library_revisions, public.library_access,
  public.library_distribution, public.library_acknowledgements, public.library_events from public, anon, authenticated;
grant all on public.library_settings, public.library_types, public.library_documents, public.library_revisions, public.library_access,
  public.library_distribution, public.library_acknowledgements, public.library_events to service_role;

-- ============ 2. Guards: released copies and the audit trail never change ============
create function public.guard_library_revision() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'LIBRARY_RELEASED_LOCKED: only a draft can be discarded' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.status = 'superseded' or (old.status = 'published' and not (new.status = 'superseded'
      and (to_jsonb(new) - 'status' - 'updated_at' - 'version') = (to_jsonb(old) - 'status' - 'updated_at' - 'version'))) then
    raise exception 'LIBRARY_RELEASED_LOCKED: a released revision cannot be changed' using errcode = 'P0001';
  end if;
  new.updated_at := now(); new.version := old.version + 1;
  return new;
end $$;
create trigger guard_library_revision before update or delete on public.library_revisions for each row execute function public.guard_library_revision();

create function public.guard_library_events() returns trigger language plpgsql as $$
begin raise exception 'LIBRARY_AUDIT_LOCKED: the document control audit trail cannot be changed' using errcode = 'P0001'; end $$;
create trigger guard_library_events before update or delete on public.library_events for each row execute function public.guard_library_events();

-- ============ 3. Internal helpers (never callable by signed-in people directly) ============
create function public.library_person(_tenant uuid, _user uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select e.full_name from public.employees e where e.tenant_id = _tenant and e.user_id = _user order by e.active desc limit 1),
                  (select m.email from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = _user limit 1), '')
$$;

create function public.library_member_ok(_tenant uuid, _user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select _user is not null and exists (select 1 from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = _user and m.status = 'active')
$$;

create function public.library_log(_tenant uuid, _doc uuid, _rev uuid, _action text, _detail jsonb) returns void language sql security definer set search_path = public as $$
  insert into public.library_events (tenant_id, document_id, revision_id, actor_id, actor_name, action, detail)
  values (_tenant, _doc, _rev, auth.uid(), public.library_person(_tenant, auth.uid()), _action, coalesce(_detail, '{}'::jsonb))
$$;

-- People working on a document (and Owner/Admins) see its drafts, history and audit trail.
create function public.library_insider(_doc uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.is_active_member(d.tenant_id) and (public.is_tenant_admin(d.tenant_id)
      or auth.uid() = d.owner_id or auth.uid() = d.author_id or coalesce(auth.uid() = d.reviewer_id, false) or coalesce(auth.uid() = d.approver_id, false))
    from public.library_documents d where d.id = _doc), false)
$$;
-- The document's owner and Owner/Admins control assignment, access, publication and withdrawal.
create function public.library_controller(_doc uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.is_active_member(d.tenant_id) and (public.is_tenant_admin(d.tenant_id) or auth.uid() = d.owner_id)
    from public.library_documents d where d.id = _doc), false)
$$;
-- Everyone else sees only the current released revision of an active document their classification allows.
create function public.library_can_read(_doc uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.library_insider(_doc) or coalesce((select public.is_active_member(d.tenant_id) and d.state = 'active' and d.current_revision_id is not null
      and (d.classification in ('public', 'internal')
        or exists (select 1 from public.library_access a where a.document_id = d.id and a.user_id = auth.uid())
        or (d.classification = 'confidential' and exists (select 1 from public.library_access a join public.tenant_memberships m
              on m.tenant_id = d.tenant_id and m.user_id = auth.uid() and m.status = 'active' and m.role = a.role where a.document_id = d.id)))
    from public.library_documents d where d.id = _doc), false)
$$;
create function public.library_can_read_revision(_rev uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.library_insider(d.id) or (d.current_revision_id = r.id and public.library_can_read(d.id))
    from public.library_revisions r join public.library_documents d on d.id = r.document_id where r.id = _rev), false)
$$;

create function public.library_content_ok(_content jsonb) returns boolean language sql immutable as $$
  select _content is not null and jsonb_typeof(_content) = 'array' and jsonb_array_length(_content) <= 60 and length(_content::text) <= 400000
    and not exists (select 1 from jsonb_array_elements(_content) s where jsonb_typeof(s) <> 'object'
      or jsonb_typeof(s -> 'heading') is distinct from 'string' or length(s ->> 'heading') not between 1 and 200
      or jsonb_typeof(coalesce(s -> 'body', '""'::jsonb)) <> 'string' or length(coalesce(s ->> 'body', '')) > 30000
      or jsonb_typeof(coalesce(s -> 'hint', '""'::jsonb)) <> 'string' or length(coalesce(s ->> 'hint', '')) > 600)
$$;

-- The thirteen starting document types with their section templates. Each business gets its own copy to edit.
create function public.library_default_types() returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name, 'sort', t.sort, 'external', t.code = 'EX', 'review_months', t.months,
    'sections', (select jsonb_agg(jsonb_build_object('heading', split_part(s, '|', 1), 'hint', split_part(s, '|', 2))) from unnest(t.sections) s)) order by t.sort)
  from (values
    ('PN', 'Policies', 10, 12, array['Purpose|Why this policy exists and what it commits the business to.', 'Scope|Who and what it applies to, and any exclusions.', 'Policy Statement|The commitments, stated plainly.', 'Responsibilities|Who does what to keep the commitments.', 'Arrangements|How the policy is put into practice and monitored.', 'Related Documents|Procedures, forms and standards this policy relies on.', 'Review|How often it is reviewed and by whom.']),
    ('OP', 'Standard Operating Procedures', 20, 12, array['Purpose|What the procedure achieves.', 'Scope|Where it applies and where it does not.', 'Definitions|Terms and abbreviations used.', 'Responsibilities|Roles and what each must do.', 'Procedure|The steps, in order, with decision points.', 'Records|What is kept, where, and for how long.', 'Related Documents|Policies, forms and guidance referred to.']),
    ('MT', 'Management Templates', 30, 24, array['Purpose Of This Template|When to use it and what it produces.', 'How To Complete|Guidance for the person filling it in.', 'Template Content|The headings and prompts to be completed.', 'Quality Checks|What to check before it is issued.', 'Related Documents|Procedures that call for this template.']),
    ('GN', 'Guidance Notes', 40, 24, array['Summary|The guidance in a few lines.', 'Background|Why the guidance is needed.', 'Guidance|The recommended approach and reasoning.', 'Worked Example|An example of applying it.', 'Common Pitfalls|What to avoid.', 'Further Reading|Standards and references.']),
    ('WI', 'Work Instructions', 50, 12, array['Task|The task this instruction covers.', 'Before You Start|Inputs, tools, access and checks.', 'Step-By-Step|Numbered steps, one action each.', 'Checks And Acceptance|How to confirm the task is complete and correct.', 'If Something Goes Wrong|What to do and who to tell.', 'Records|What to save and where.']),
    ('FM', 'Forms', 60, 24, array['Purpose|What the form records.', 'Who Completes It|Role and timing.', 'Form Fields|The fields to be completed.', 'Submission And Approval|Where it goes and who signs it off.', 'Retention|Where the completed form is kept. Completed forms stay in their source record, not in the Library.']),
    ('CL', 'Checklists', 70, 12, array['Purpose|What the checklist assures.', 'When To Use|The point in the process it applies to.', 'Checklist Items|Items to confirm, one per line.', 'Sign-Off|Who confirms completion.', 'Records|Where the completed checklist is kept.']),
    ('MP', 'Management Plans', 80, 12, array['Introduction|The plan and what it covers.', 'Objectives|What the plan must achieve and how success is measured.', 'Roles And Responsibilities|Who leads and who supports.', 'Arrangements|How the work is planned, controlled and resourced.', 'Risks And Opportunities|Key risks, opportunities and responses.', 'Monitoring And Review|Measures, reporting and review points.', 'Related Documents|Policies and procedures supporting the plan.']),
    ('MS', 'Management System Manuals', 90, 12, array['Introduction And Context|The organisation, interested parties and scope of the system.', 'Leadership And Policy|Commitment, policy and roles.', 'Planning|Risks, opportunities and objectives.', 'Support|Resources, competence, awareness, communication and documented information.', 'Operation|How work is planned and controlled.', 'Performance Evaluation|Monitoring, internal audit and management review.', 'Improvement|Nonconformity, corrective action and continual improvement.']),
    ('RG', 'Registers', 100, 12, array['Purpose|What the register tracks.', 'Register Fields|The columns and what each means.', 'How Entries Are Made|Who adds and updates entries, and when.', 'Review|How and when the register is reviewed.', 'Location Of The Live Register|Where the live register is kept. Live records stay in their source module.']),
    ('ST', 'Technical Standards', 110, 24, array['Purpose|What the standard governs.', 'Scope|Work it applies to.', 'Requirements|The requirements, numbered.', 'Acceptance Criteria|How compliance is judged.', 'Deviations|How a departure is requested and recorded.', 'References|External standards and sources.']),
    ('TR', 'Training Materials', 120, 24, array['Learning Outcomes|What people will be able to do afterwards.', 'Audience And Prerequisites|Who it is for and what they need first.', 'Content|The material, in teaching order.', 'Exercises|Practice activities.', 'Assessment|How understanding is confirmed.', 'Further Resources|Where to learn more.']),
    ('EX', 'External Documents', 130, 12, array['Source|Publisher or issuing body and where the document is obtained.', 'Edition|Edition, version or date of the copy relied on.', 'Why We Hold It|How the business uses this document.', 'Review|How its currency is checked and when it was last checked.', 'Licence And Use|Any limits on copying or sharing.'])
  ) as t(code, name, sort, months, sections)
$$;

-- First use in a business: its settings row and its own copy of the starting types. Never touches another business.
create function public.library_ensure(_tenant uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_prefix text;
begin
  if exists (select 1 from public.library_settings where tenant_id = _tenant) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('library:' || _tenant::text, 0));
  if exists (select 1 from public.library_settings where tenant_id = _tenant) then return; end if;
  select upper(left(regexp_replace(t.display_name, '[^A-Za-z]', '', 'g'), 2)) into v_prefix from public.tenants t where t.id = _tenant;
  -- Emerald Rock Consultancy's own prefix is ER; every other business starts from its name and can change it.
  if _tenant = '5ee27623-d3c2-4297-9129-01f24455bd09' then v_prefix := 'ER'; end if;
  insert into public.library_settings (tenant_id, prefix) values (_tenant, case when v_prefix ~ '^[A-Z]{2}$' then v_prefix else 'DC' end);
  insert into public.library_types (tenant_id, code, name, sections, external, review_months, sort)
  select _tenant, x ->> 'code', x ->> 'name', x -> 'sections', (x ->> 'external')::boolean, (x ->> 'review_months')::integer, (x ->> 'sort')::integer
  from jsonb_array_elements(public.library_default_types()) x on conflict do nothing;
end $$;

create function public.library_may_create(_tenant uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_member(_tenant) and (public.is_tenant_admin(_tenant) or coalesce((select s.creators = 'everyone' or (s.creators = 'managers' and public.is_tenant_manager(_tenant))
    from public.library_settings s where s.tenant_id = _tenant), false))
$$;

-- ============ 4. Reads ============
create function public.library_overview(_tenant uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_admin boolean; v_today date;
begin
  if not coalesce(public.is_active_member(_tenant), false) then raise exception 'NOT_AUTHORISED: the Library is for active members of this business' using errcode = 'P0001'; end if;
  perform public.library_ensure(_tenant);
  v_admin := public.is_tenant_admin(_tenant); v_today := public.tenant_today(_tenant);
  return jsonb_build_object('today', v_today, 'admin', v_admin, 'me', auth.uid(), 'can_create', public.library_may_create(_tenant),
    'settings', (select jsonb_build_object('prefix', s.prefix, 'creators', s.creators, 'allow_author_approval', s.allow_author_approval, 'reminder_days', s.reminder_days, 'escalation_days', s.escalation_days, 'version', s.version) from public.library_settings s where s.tenant_id = _tenant),
    'types', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name, 'sections', t.sections, 'external', t.external, 'review_months', t.review_months, 'retention_years', t.retention_years, 'active', t.active, 'version', t.version,
        'used', exists (select 1 from public.library_documents d where d.type_id = t.id)) order by t.sort, t.code) from public.library_types t where t.tenant_id = _tenant and (t.active or v_admin)), '[]'::jsonb),
    -- Colleagues' names for assignment go only to the people who may already see everyone in the business.
    'members', case when public.is_tenant_manager(_tenant) then coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', public.library_person(_tenant, m.user_id), 'role', m.role) order by public.library_person(_tenant, m.user_id))
        from public.tenant_memberships m where m.tenant_id = _tenant and m.status = 'active' and m.user_id is not null), '[]'::jsonb) else '[]'::jsonb end,
    'documents', coalesce((select jsonb_agg(x.item order by x.reference) from (
      select d.reference, jsonb_build_object('id', d.id, 'reference', d.reference, 'title', d.title, 'type_id', d.type_id, 'type_code', t.code, 'type_name', t.name, 'classification', d.classification,
        'state', d.state, 'review_due', d.review_due, 'retention_review_on', case when i.insider then d.retention_review_on end, 'tags', d.tags, 'version', d.version,
        'owner', public.library_person(_tenant, d.owner_id), 'approver', public.library_person(_tenant, d.approver_id),
        'roles', (select coalesce(jsonb_agg(r), '[]'::jsonb) from unnest(array[case when auth.uid() = d.owner_id then 'owner' end, case when auth.uid() = d.author_id then 'author' end,
          case when auth.uid() = d.reviewer_id then 'reviewer' end, case when auth.uid() = d.approver_id then 'approver' end]) r where r is not null),
        'insider', i.insider, 'controller', public.library_controller(d.id),
        'current', (select jsonb_build_object('id', c.id, 'rev_no', c.rev_no, 'issued_on', c.issued_on) from public.library_revisions c where c.id = d.current_revision_id),
        'working', case when i.insider then (select jsonb_build_object('id', w.id, 'rev_no', w.rev_no, 'status', w.status) from public.library_revisions w where w.document_id = d.id and w.status in ('draft', 'review', 'approval', 'approved')) end,
        'must_acknowledge', d.state = 'active' and d.current_revision_id is not null and exists (select 1 from public.library_distribution x where x.document_id = d.id and x.user_id = auth.uid())
          and not exists (select 1 from public.library_acknowledgements a where a.revision_id = d.current_revision_id and a.user_id = auth.uid())) as item
      from public.library_documents d join public.library_types t on t.id = d.type_id
      cross join lateral (select public.library_insider(d.id) as insider) i
      where d.tenant_id = _tenant and public.library_can_read(d.id)) x), '[]'::jsonb));
end $$;

create function public.library_document(_tenant uuid, _doc uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d public.library_documents; v_in boolean; v_ctl boolean;
  rev_json text := $j$ jsonb_build_object('id', r.id, 'rev_no', r.rev_no, 'status', r.status, 'title', r.title, 'content', r.content, 'file_path', r.file_path, 'file_name', r.file_name, 'file_size', r.file_size,
    'change_description', r.change_description, 'issued_on', r.issued_on, 'version', r.version, 'content_hash', r.content_hash,
    'author', public.library_person(r.tenant_id, r.created_by), 'reviewed_by', public.library_person(r.tenant_id, r.reviewed_by), 'approved_by', public.library_person(r.tenant_id, r.approved_by),
    'approved_at', r.approved_at, 'published_at', r.published_at) $j$;
  v_current jsonb; v_working jsonb;
begin
  select * into d from public.library_documents where id = _doc and tenant_id = _tenant;
  if d.id is null or not public.library_can_read(_doc) then raise exception 'LIBRARY_NOT_FOUND: that document is not available to you' using errcode = 'P0001'; end if;
  v_in := public.library_insider(_doc); v_ctl := public.library_controller(_doc);
  execute 'select ' || rev_json || ' from public.library_revisions r where r.id = $1' into v_current using d.current_revision_id;
  if v_in then execute 'select ' || rev_json || $q$ from public.library_revisions r where r.document_id = $1 and r.status in ('draft', 'review', 'approval', 'approved')$q$ into v_working using _doc; end if;
  return jsonb_build_object('id', d.id, 'reference', d.reference, 'title', d.title, 'type_id', d.type_id, 'classification', d.classification, 'state', d.state, 'state_note', d.state_note,
    'review_due', d.review_due, 'retention_review_on', case when v_in then d.retention_review_on end, 'tags', d.tags, 'source', d.source, 'version', d.version, 'insider', v_in, 'controller', v_ctl,
    'admin', public.is_tenant_admin(_tenant), 'me', auth.uid(),
    'people', jsonb_build_object('owner_id', d.owner_id, 'author_id', d.author_id, 'reviewer_id', d.reviewer_id, 'approver_id', d.approver_id,
      'owner', public.library_person(_tenant, d.owner_id), 'author', public.library_person(_tenant, d.author_id), 'reviewer', public.library_person(_tenant, d.reviewer_id), 'approver', public.library_person(_tenant, d.approver_id)),
    'current', v_current, 'working', v_working,
    'acknowledged', exists (select 1 from public.library_acknowledgements a where a.revision_id = d.current_revision_id and a.user_id = auth.uid()),
    'must_acknowledge', exists (select 1 from public.library_distribution x where x.document_id = d.id and x.user_id = auth.uid()),
    'revisions', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'rev_no', r.rev_no, 'status', r.status, 'change_description', r.change_description, 'issued_on', r.issued_on,
        'approved_by', public.library_person(_tenant, r.approved_by), 'published_at', r.published_at, 'has_file', r.file_path is not null) order by r.rev_no desc)
      from public.library_revisions r where r.document_id = _doc and (v_in or r.id = d.current_revision_id)), '[]'::jsonb),
    'events', case when v_in then coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'actor', e.actor_name, 'action', e.action, 'detail', e.detail) order by e.id desc)
      from (select * from public.library_events e where e.tenant_id = _tenant and e.document_id = _doc order by e.id desc limit 300) e), '[]'::jsonb) else '[]'::jsonb end,
    'access', case when v_ctl then coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'role', a.role, 'name', public.library_person(_tenant, a.user_id))) from public.library_access a where a.document_id = _doc), '[]'::jsonb) else '[]'::jsonb end,
    'distribution', case when v_ctl then coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', public.library_person(_tenant, x.user_id),
        'acknowledged_at', (select a.acknowledged_at from public.library_acknowledgements a where a.revision_id = d.current_revision_id and a.user_id = x.user_id)) order by public.library_person(_tenant, x.user_id))
      from public.library_distribution x where x.document_id = _doc), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- A superseded revision, for the people allowed the history.
create function public.library_revision(_tenant uuid, _rev uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.library_revisions;
begin
  select * into r from public.library_revisions where id = _rev and tenant_id = _tenant;
  if r.id is null or not public.library_can_read_revision(_rev) then raise exception 'LIBRARY_NOT_FOUND: that revision is not available to you' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', r.id, 'rev_no', r.rev_no, 'status', r.status, 'title', r.title, 'content', r.content, 'file_path', r.file_path, 'file_name', r.file_name, 'file_size', r.file_size,
    'change_description', r.change_description, 'issued_on', r.issued_on, 'version', r.version, 'content_hash', r.content_hash, 'author', public.library_person(_tenant, r.created_by),
    'reviewed_by', public.library_person(_tenant, r.reviewed_by), 'approved_by', public.library_person(_tenant, r.approved_by), 'approved_at', r.approved_at, 'published_at', r.published_at);
end $$;

-- What is waiting on this person, for the bell. Reads only; never sets anything up.
create function public.library_summary(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_today date; v_remind integer; v_escalate integer; v_admin boolean;
begin
  if not coalesce(public.is_active_member(_tenant), false) then return jsonb_build_object('approvals', 0, 'acknowledgements', 0, 'reviews', 0); end if;
  v_today := public.tenant_today(_tenant); v_admin := public.is_tenant_admin(_tenant);
  select reminder_days, escalation_days into v_remind, v_escalate from public.library_settings where tenant_id = _tenant;
  return jsonb_build_object(
    'approvals', (select count(*) from public.library_revisions r join public.library_documents d on d.id = r.document_id where d.tenant_id = _tenant and d.state = 'active'
      and ((r.status = 'review' and d.reviewer_id = auth.uid()) or (r.status = 'approval' and d.approver_id = auth.uid()) or (r.status = 'approved' and d.owner_id = auth.uid()))),
    'acknowledgements', (select count(*) from public.library_distribution x join public.library_documents d on d.id = x.document_id where d.tenant_id = _tenant and x.user_id = auth.uid() and d.state = 'active'
      and d.current_revision_id is not null and public.library_can_read(d.id) and not exists (select 1 from public.library_acknowledgements a where a.revision_id = d.current_revision_id and a.user_id = auth.uid())),
    -- The owner is reminded before the review date; Owner/Admins are told once it is overdue past the escalation period.
    'reviews', (select count(*) from public.library_documents d where d.tenant_id = _tenant and d.state = 'active' and d.review_due is not null
      and ((d.owner_id = auth.uid() and d.review_due <= v_today + coalesce(v_remind, 30)) or (v_admin and d.owner_id <> auth.uid() and d.review_due < v_today - coalesce(v_escalate, 14)))));
end $$;

-- ============ 5. Changes ============
create function public.library_create(_tenant uuid, _type uuid, _title text, _classification text, _content jsonb, _request uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.library_types; v_prefix text; v_ref text; v_doc uuid; v_rev uuid; v_content jsonb; v_existing public.library_documents;
begin
  if not coalesce(public.library_may_create(_tenant), false) then raise exception 'NOT_AUTHORISED: you cannot create Library documents in this business' using errcode = 'P0001'; end if;
  if _request is not null then
    select * into v_existing from public.library_documents where tenant_id = _tenant and client_request_id = _request;
    if v_existing.id is not null then
      if v_existing.created_by <> auth.uid() then raise exception 'LIBRARY_INVALID: that request was already used' using errcode = 'P0001'; end if;
      return jsonb_build_object('id', v_existing.id, 'reference', v_existing.reference);
    end if;
  end if;
  if length(btrim(coalesce(_title, ''))) not between 3 and 200 or coalesce(_classification, '') not in ('public', 'internal', 'confidential', 'restricted') then
    raise exception 'LIBRARY_INVALID: give the document a title and a classification' using errcode = 'P0001';
  end if;
  -- Locking the type row makes the next number safe when two people create at once.
  select * into t from public.library_types where id = _type and tenant_id = _tenant and active for update;
  if t.id is null then raise exception 'LIBRARY_INVALID: choose a document type that is in use' using errcode = 'P0001'; end if;
  if _content is not null and not public.library_content_ok(_content) then raise exception 'LIBRARY_INVALID: the document content is not in the expected form' using errcode = 'P0001'; end if;
  select prefix into v_prefix from public.library_settings where tenant_id = _tenant;
  v_ref := v_prefix || t.code || '-' || lpad(t.next_no::text, greatest(4, length(t.next_no::text)), '0');
  update public.library_types set next_no = next_no + 1 where id = t.id;
  v_content := coalesce(_content, (select coalesce(jsonb_agg(jsonb_build_object('heading', s ->> 'heading', 'hint', coalesce(s ->> 'hint', ''), 'body', '')), '[]'::jsonb) from jsonb_array_elements(t.sections) s));
  insert into public.library_documents (tenant_id, type_id, reference, title, classification, owner_id, author_id, created_by, client_request_id)
  values (_tenant, t.id, v_ref, btrim(_title), _classification, auth.uid(), auth.uid(), auth.uid(), _request) returning id into v_doc;
  insert into public.library_revisions (tenant_id, document_id, rev_no, title, content, created_by) values (_tenant, v_doc, 1, btrim(_title), v_content, auth.uid()) returning id into v_rev;
  perform public.library_log(_tenant, v_doc, v_rev, 'created', jsonb_build_object('reference', v_ref, 'classification', _classification));
  return jsonb_build_object('id', v_doc, 'reference', v_ref);
end $$;

-- Loads the working revision for a change and checks the caller may edit it while it is a draft.
create function public.library_draft_for(_tenant uuid, _rev uuid, _version integer) returns public.library_revisions language plpgsql security definer set search_path = public as $$
declare r public.library_revisions; d public.library_documents;
begin
  select * into r from public.library_revisions where id = _rev and tenant_id = _tenant for update;
  select * into d from public.library_documents where id = r.document_id;
  if r.id is null or not coalesce(public.is_active_member(_tenant), false) or not (public.is_tenant_admin(_tenant) or auth.uid() = d.owner_id or auth.uid() = d.author_id) then
    raise exception 'NOT_AUTHORISED: only the author, the owner or an Owner/Admin can edit this draft' using errcode = 'P0001';
  end if;
  if r.status <> 'draft' or d.state <> 'active' then raise exception 'LIBRARY_NOT_DRAFT: only a draft of an active document can be edited' using errcode = 'P0001'; end if;
  if r.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the draft has changed since you opened it' using errcode = 'P0001'; end if;
  return r;
end $$;

create function public.library_save_draft(_tenant uuid, _rev uuid, _version integer, _title text, _content jsonb, _change text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.library_revisions; v integer;
begin
  r := public.library_draft_for(_tenant, _rev, _version);
  if length(btrim(coalesce(_title, ''))) not between 3 and 200 or not public.library_content_ok(_content) or length(coalesce(_change, '')) > 2000 then
    raise exception 'LIBRARY_INVALID: check the title, sections and change description' using errcode = 'P0001';
  end if;
  update public.library_revisions set title = btrim(_title), content = _content, change_description = btrim(coalesce(_change, '')) where id = r.id returning version into v;
  -- Until a document has a released revision, its register title follows the draft.
  update public.library_documents set title = btrim(_title), updated_at = now() where id = r.document_id and current_revision_id is null;
  return jsonb_build_object('id', r.id, 'version', v);
end $$;

create function public.library_set_file(_tenant uuid, _rev uuid, _version integer, _path text, _name text, _size bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.library_revisions; v integer;
begin
  r := public.library_draft_for(_tenant, _rev, _version);
  if _path is null then
    update public.library_revisions set file_path = null, file_name = null, file_size = null where id = r.id returning version into v;
    perform public.library_log(_tenant, r.document_id, r.id, 'file_removed', jsonb_build_object('name', r.file_name));
  else
    if _path not like _tenant::text || '/' || r.document_id::text || '/' || r.id::text || '/%' or not public.library_object_ok(_path, true)
       or _size is null or _size not between 1 and 26214400 or length(btrim(coalesce(_name, ''))) not between 1 and 200
       or not exists (select 1 from storage.objects o where o.bucket_id = 'library-files' and o.name = _path) then
      raise exception 'LIBRARY_FILE_INVALID: upload a file of up to 25 MB first' using errcode = 'P0001';
    end if;
    update public.library_revisions set file_path = _path, file_name = btrim(_name), file_size = _size where id = r.id returning version into v;
    perform public.library_log(_tenant, r.document_id, r.id, 'file_attached', jsonb_build_object('name', btrim(_name), 'size', _size));
  end if;
  return jsonb_build_object('id', r.id, 'version', v);
end $$;

-- People, classification, access, distribution and tags, set together by the owner or an Owner/Admin.
create function public.library_assign(_tenant uuid, _doc uuid, _version integer, _patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.library_documents; v_owner uuid; v_author uuid; v_reviewer uuid; v_approver uuid; v_class text; v_tags jsonb; v_source jsonb; v_access jsonb; v_dist jsonb; v integer;
begin
  select * into d from public.library_documents where id = _doc and tenant_id = _tenant for update;
  if d.id is null or not public.library_controller(_doc) then raise exception 'NOT_AUTHORISED: only the document owner or an Owner/Admin can change this' using errcode = 'P0001'; end if;
  if d.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the document has changed since you opened it' using errcode = 'P0001'; end if;
  v_owner := coalesce(nullif(_patch ->> 'owner_id', '')::uuid, d.owner_id); v_author := coalesce(nullif(_patch ->> 'author_id', '')::uuid, d.author_id);
  v_reviewer := nullif(_patch ->> 'reviewer_id', '')::uuid; v_approver := nullif(_patch ->> 'approver_id', '')::uuid;
  v_class := coalesce(_patch ->> 'classification', d.classification); v_tags := coalesce(_patch -> 'tags', '[]'::jsonb); v_source := coalesce(_patch -> 'source', '{}'::jsonb);
  v_access := coalesce(_patch -> 'access', '[]'::jsonb); v_dist := coalesce(_patch -> 'distribution', '[]'::jsonb);
  if v_owner <> d.owner_id and not public.is_tenant_admin(_tenant) then raise exception 'NOT_AUTHORISED: only an Owner/Admin can change the document owner' using errcode = 'P0001'; end if;
  if v_class not in ('public', 'internal', 'confidential', 'restricted') or jsonb_typeof(v_tags) <> 'array' or jsonb_array_length(v_tags) > 40 or jsonb_typeof(v_source) <> 'object' or length(v_source::text) > 2000
     or jsonb_typeof(v_access) <> 'array' or jsonb_array_length(v_access) > 200 or jsonb_typeof(v_dist) <> 'array' or jsonb_array_length(v_dist) > 500
     or exists (select 1 from jsonb_array_elements(v_tags) x where jsonb_typeof(x) <> 'object' or length(coalesce(x ->> 'standard', '')) not between 1 and 80 or length(coalesce(x ->> 'clause', '')) > 40) then
    raise exception 'LIBRARY_INVALID: check the classification, tags and lists' using errcode = 'P0001';
  end if;
  -- Everyone named must be an active member of this business; a person from elsewhere is never accepted.
  if not public.library_member_ok(_tenant, v_owner) or not public.library_member_ok(_tenant, v_author) or (v_reviewer is not null and not public.library_member_ok(_tenant, v_reviewer))
     or (v_approver is not null and not public.library_member_ok(_tenant, v_approver))
     or exists (select 1 from jsonb_array_elements(v_access) x where (x ->> 'user_id') is not null and not public.library_member_ok(_tenant, (x ->> 'user_id')::uuid))
     or exists (select 1 from jsonb_array_elements_text(v_dist) x where not public.library_member_ok(_tenant, x::uuid)) then
    raise exception 'LIBRARY_PERSON_INVALID: choose active members of this business' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_access) x where ((x ->> 'user_id') is null) = ((x ->> 'role') is null) or ((x ->> 'role') is not null and (x ->> 'role') not in ('owner_admin', 'resource_manager', 'employee'))) then
    raise exception 'LIBRARY_INVALID: each access entry names one person or one role' using errcode = 'P0001';
  end if;
  if v_class = 'restricted' and exists (select 1 from jsonb_array_elements(v_access) x where (x ->> 'role') is not null) then
    raise exception 'LIBRARY_RESTRICTED_PEOPLE_ONLY: a Restricted document is shared with named individuals only' using errcode = 'P0001';
  end if;
  update public.library_documents set owner_id = v_owner, author_id = v_author, reviewer_id = v_reviewer, approver_id = v_approver, classification = v_class, tags = v_tags, source = v_source,
    updated_at = now(), version = version + 1 where id = _doc returning version into v;
  delete from public.library_access where document_id = _doc;
  if v_class in ('confidential', 'restricted') then
    insert into public.library_access (tenant_id, document_id, user_id, role)
    select distinct _tenant, _doc, (x ->> 'user_id')::uuid, (x ->> 'role')::public.tenant_role from jsonb_array_elements(v_access) x;
  end if;
  delete from public.library_distribution where document_id = _doc;
  insert into public.library_distribution (tenant_id, document_id, user_id) select distinct _tenant, _doc, x::uuid from jsonb_array_elements_text(v_dist) x;
  perform public.library_log(_tenant, _doc, null, 'assigned', jsonb_build_object('classification', jsonb_build_array(d.classification, v_class),
    'owner', jsonb_build_array(public.library_person(_tenant, d.owner_id), public.library_person(_tenant, v_owner)), 'author', jsonb_build_array(public.library_person(_tenant, d.author_id), public.library_person(_tenant, v_author)),
    'reviewer', jsonb_build_array(public.library_person(_tenant, d.reviewer_id), public.library_person(_tenant, v_reviewer)), 'approver', jsonb_build_array(public.library_person(_tenant, d.approver_id), public.library_person(_tenant, v_approver)),
    'access', jsonb_array_length(v_access), 'distribution', jsonb_array_length(v_dist)));
  return jsonb_build_object('id', _doc, 'version', v);
end $$;

-- Draft > Review > Approval > Publish, with return for changes at each check.
create function public.library_transition(_tenant uuid, _rev uuid, _version integer, _action text, _note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.library_revisions; d public.library_documents; t public.library_types; v_admin boolean; v_note text := btrim(coalesce(_note, '')); v_today date; v_new text; v_allow boolean;
begin
  if not coalesce(public.is_active_member(_tenant), false) then raise exception 'NOT_AUTHORISED: the Library is for active members of this business' using errcode = 'P0001'; end if;
  select * into d from public.library_documents where tenant_id = _tenant and id = (select document_id from public.library_revisions where id = _rev and tenant_id = _tenant) for update;
  select * into r from public.library_revisions where id = _rev and tenant_id = _tenant for update;
  if r.id is null or not public.library_insider(d.id) then raise exception 'LIBRARY_NOT_FOUND: that revision is not available to you' using errcode = 'P0001'; end if;
  if r.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the revision has changed since you opened it' using errcode = 'P0001'; end if;
  if d.state <> 'active' then raise exception 'LIBRARY_NOT_ACTIVE: the document is withdrawn or archived' using errcode = 'P0001'; end if;
  v_admin := public.is_tenant_admin(_tenant); v_today := public.tenant_today(_tenant);
  if _action = 'submit' then
    if r.status <> 'draft' or not (v_admin or auth.uid() in (d.owner_id, d.author_id)) then raise exception 'LIBRARY_STEP_REFUSED: only the author, the owner or an Owner/Admin can submit a draft' using errcode = 'P0001'; end if;
    if length(r.change_description) < 5 then raise exception 'LIBRARY_CHANGE_NEEDED: describe what has changed before submitting' using errcode = 'P0001'; end if;
    if d.reviewer_id is null or d.approver_id is null then raise exception 'LIBRARY_PEOPLE_NEEDED: a reviewer and an approver must be assigned first' using errcode = 'P0001'; end if;
    if r.file_path is null and not exists (select 1 from jsonb_array_elements(r.content) s where length(btrim(coalesce(s ->> 'body', ''))) > 0) then
      raise exception 'LIBRARY_EMPTY: write at least one section or attach a file before submitting' using errcode = 'P0001';
    end if;
    update public.library_revisions set status = 'review', submitted_by = auth.uid(), submitted_at = now(), reviewed_by = null, reviewed_at = null, approved_by = null, approved_at = null where id = r.id; v_new := 'review';
  elsif _action = 'review_ok' then
    if r.status <> 'review' or auth.uid() is distinct from d.reviewer_id then raise exception 'LIBRARY_STEP_REFUSED: only the assigned reviewer can complete the review' using errcode = 'P0001'; end if;
    update public.library_revisions set status = 'approval', reviewed_by = auth.uid(), reviewed_at = now() where id = r.id; v_new := 'approval';
  elsif _action = 'approve' then
    if r.status <> 'approval' or auth.uid() is distinct from d.approver_id then raise exception 'LIBRARY_STEP_REFUSED: only the assigned approver can approve' using errcode = 'P0001'; end if;
    select allow_author_approval into v_allow from public.library_settings where tenant_id = _tenant;
    if not coalesce(v_allow, false) and auth.uid() in (d.author_id, r.created_by, r.submitted_by) then
      raise exception 'LIBRARY_SELF_APPROVAL: the author cannot approve their own document' using errcode = 'P0001';
    end if;
    update public.library_revisions set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = r.id; v_new := 'approved';
  elsif _action = 'return' then
    if not ((r.status = 'review' and auth.uid() is not distinct from d.reviewer_id) or (r.status in ('approval', 'approved') and auth.uid() is not distinct from d.approver_id)
        or (r.status = 'approved' and (v_admin or auth.uid() = d.owner_id))) then
      raise exception 'LIBRARY_STEP_REFUSED: only the person checking this step can return it' using errcode = 'P0001';
    end if;
    if length(v_note) < 5 then raise exception 'LIBRARY_NOTE_NEEDED: say what needs to change' using errcode = 'P0001'; end if;
    update public.library_revisions set status = 'draft', reviewed_by = null, reviewed_at = null, approved_by = null, approved_at = null where id = r.id; v_new := 'draft';
  elsif _action = 'publish' then
    if r.status <> 'approved' or not (v_admin or auth.uid() = d.owner_id) then raise exception 'LIBRARY_STEP_REFUSED: only the owner or an Owner/Admin can publish an approved revision' using errcode = 'P0001'; end if;
    select * into t from public.library_types where id = d.type_id;
    -- The previous released revision stays current right up to this moment, then becomes part of the history.
    update public.library_revisions set status = 'superseded' where document_id = d.id and status = 'published';
    update public.library_revisions set status = 'published', published_by = auth.uid(), published_at = now(), issued_on = v_today,
      content_hash = encode(sha256(convert_to(r.title || '|' || r.content::text || '|' || coalesce(r.file_path, ''), 'UTF8')), 'hex') where id = r.id;
    update public.library_documents set current_revision_id = r.id, title = r.title, review_due = (v_today + make_interval(months => t.review_months))::date, updated_at = now(), version = version + 1 where id = d.id;
    v_new := 'published';
  else
    raise exception 'LIBRARY_INVALID: unknown step' using errcode = 'P0001';
  end if;
  perform public.library_log(_tenant, d.id, r.id, _action, jsonb_build_object('rev_no', r.rev_no, 'from', r.status, 'to', v_new, 'note', v_note, 'change', r.change_description));
  return jsonb_build_object('id', r.id, 'status', v_new);
end $$;

-- New revision, periodic review, withdrawal, archive, reinstatement and the retention review. Nothing is ever deleted except an unreleased draft.
create function public.library_document_action(_tenant uuid, _doc uuid, _version integer, _action text, _note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.library_documents; t public.library_types; c public.library_revisions; w public.library_revisions; v_admin boolean; v_ctl boolean; v_note text := btrim(coalesce(_note, '')); v_today date; v_rev uuid;
begin
  select * into d from public.library_documents where id = _doc and tenant_id = _tenant for update;
  if d.id is null or not public.library_insider(_doc) then raise exception 'LIBRARY_NOT_FOUND: that document is not available to you' using errcode = 'P0001'; end if;
  if d.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the document has changed since you opened it' using errcode = 'P0001'; end if;
  v_admin := public.is_tenant_admin(_tenant); v_ctl := public.library_controller(_doc); v_today := public.tenant_today(_tenant);
  select * into t from public.library_types where id = d.type_id;
  select * into c from public.library_revisions where id = d.current_revision_id;
  select * into w from public.library_revisions where document_id = _doc and status in ('draft', 'review', 'approval', 'approved');
  if _action = 'new_revision' then
    if not (v_ctl or auth.uid() = d.author_id) or d.state <> 'active' or c.id is null or w.id is not null then
      raise exception 'LIBRARY_STEP_REFUSED: a new revision needs a released document with no revision already in progress' using errcode = 'P0001';
    end if;
    insert into public.library_revisions (tenant_id, document_id, rev_no, title, content, created_by) values (_tenant, _doc, c.rev_no + 1, c.title, c.content, auth.uid()) returning id into v_rev;
  elsif _action = 'discard_draft' then
    if not (v_ctl or auth.uid() = d.author_id) or w.id is null or w.status <> 'draft' or c.id is null then
      raise exception 'LIBRARY_STEP_REFUSED: only an unreleased draft of a released document can be discarded' using errcode = 'P0001';
    end if;
    if length(v_note) < 5 then raise exception 'LIBRARY_NOTE_NEEDED: give a reason' using errcode = 'P0001'; end if;
    delete from public.library_revisions where id = w.id;
  elsif _action in ('review_confirm', 'withdraw', 'archive', 'reinstate', 'disposal_review') then
    if not v_ctl or (_action in ('archive', 'reinstate', 'disposal_review') and not v_admin) then raise exception 'NOT_AUTHORISED: you cannot do that to this document' using errcode = 'P0001'; end if;
    if length(v_note) < 5 then raise exception 'LIBRARY_NOTE_NEEDED: give a reason or the outcome' using errcode = 'P0001'; end if;
    if _action = 'review_confirm' then
      if d.state <> 'active' or c.id is null then raise exception 'LIBRARY_STEP_REFUSED: only a released, active document can be reviewed' using errcode = 'P0001'; end if;
      update public.library_documents set review_due = (v_today + make_interval(months => t.review_months))::date where id = _doc;
    elsif _action = 'withdraw' then
      if d.state <> 'active' then raise exception 'LIBRARY_STEP_REFUSED: the document is not active' using errcode = 'P0001'; end if;
      update public.library_documents set state = 'withdrawn', state_note = v_note, retention_review_on = (v_today + make_interval(years => t.retention_years))::date where id = _doc;
    elsif _action = 'archive' then
      if d.state = 'archived' then raise exception 'LIBRARY_STEP_REFUSED: the document is already archived' using errcode = 'P0001'; end if;
      update public.library_documents set state = 'archived', state_note = v_note, retention_review_on = coalesce(retention_review_on, (v_today + make_interval(years => t.retention_years))::date) where id = _doc;
    elsif _action = 'reinstate' then
      if d.state = 'active' then raise exception 'LIBRARY_STEP_REFUSED: the document is already active' using errcode = 'P0001'; end if;
      update public.library_documents set state = 'active', state_note = v_note, retention_review_on = null where id = _doc;
    else
      -- A retention review records the decision and the next review date. The Library never deletes a record itself.
      if d.state = 'active' then raise exception 'LIBRARY_STEP_REFUSED: retention is reviewed once a document is withdrawn or archived' using errcode = 'P0001'; end if;
      update public.library_documents set retention_review_on = (v_today + make_interval(years => 1))::date where id = _doc;
    end if;
  else
    raise exception 'LIBRARY_INVALID: unknown action' using errcode = 'P0001';
  end if;
  update public.library_documents set updated_at = now(), version = version + 1 where id = _doc;
  perform public.library_log(_tenant, _doc, coalesce(v_rev, case when _action = 'discard_draft' then null else c.id end), _action, jsonb_build_object('note', v_note, 'rev_no', coalesce(w.rev_no, c.rev_no)));
  return jsonb_build_object('id', _doc, 'revision_id', v_rev);
end $$;

create function public.library_acknowledge(_tenant uuid, _rev uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.library_documents;
begin
  select d2.* into d from public.library_documents d2 where d2.tenant_id = _tenant and d2.current_revision_id = _rev and d2.state = 'active';
  if d.id is null or not public.library_can_read(d.id) then raise exception 'LIBRARY_NOT_FOUND: that document is not available to you' using errcode = 'P0001'; end if;
  insert into public.library_acknowledgements (tenant_id, revision_id, user_id) values (_tenant, _rev, auth.uid()) on conflict do nothing;
  return jsonb_build_object('revision_id', _rev);
end $$;

create function public.library_settings_save(_tenant uuid, _version integer, _prefix text, _creators text, _allow boolean, _reminder integer, _escalation integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.library_settings; v integer;
begin
  if not coalesce(public.is_tenant_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: only an Owner/Admin can change Library settings' using errcode = 'P0001'; end if;
  select * into s from public.library_settings where tenant_id = _tenant for update;
  if s.tenant_id is null or s.version <> coalesce(_version, 0) then raise exception 'STALE_RECORD: the settings have changed' using errcode = 'P0001'; end if;
  if coalesce(_prefix, '') !~ '^[A-Z]{2,4}$' or coalesce(_creators, '') not in ('admins', 'managers', 'everyone') or _allow is null or coalesce(_reminder, 0) not between 1 and 180 or coalesce(_escalation, -1) not between 0 and 180 then
    raise exception 'LIBRARY_INVALID: check the prefix (2 to 4 capital letters) and the reminder periods' using errcode = 'P0001';
  end if;
  update public.library_settings set prefix = _prefix, creators = _creators, allow_author_approval = _allow, reminder_days = _reminder, escalation_days = _escalation, version = version + 1, updated_at = now()
    where tenant_id = _tenant returning version into v;
  perform public.library_log(_tenant, null, null, 'settings_changed', jsonb_build_object('prefix', jsonb_build_array(s.prefix, _prefix), 'creators', jsonb_build_array(s.creators, _creators), 'allow_author_approval', jsonb_build_array(s.allow_author_approval, _allow)));
  return jsonb_build_object('version', v);
end $$;

-- Adds a type or edits one. A code that already has documents keeps that code, so references stay stable.
create function public.library_type_save(_tenant uuid, _id uuid, _code text, _name text, _sections jsonb, _review_months integer, _retention_years integer, _active boolean, _external boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.library_types; v_id uuid;
begin
  if not coalesce(public.is_tenant_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: only an Owner/Admin can change document types' using errcode = 'P0001'; end if;
  if coalesce(_code, '') !~ '^[A-Z]{2,3}$' or length(btrim(coalesce(_name, ''))) not between 2 and 80 or coalesce(_review_months, 0) not between 1 and 120 or coalesce(_retention_years, 0) not between 1 and 100
     or _sections is null or jsonb_typeof(_sections) <> 'array' or jsonb_array_length(_sections) > 40
     or exists (select 1 from jsonb_array_elements(_sections) s where length(coalesce(s ->> 'heading', '')) not between 1 and 200 or length(coalesce(s ->> 'hint', '')) > 600) then
    raise exception 'LIBRARY_INVALID: check the code (2 or 3 capital letters), name, sections and periods' using errcode = 'P0001';
  end if;
  if _id is null then
    if exists (select 1 from public.library_types where tenant_id = _tenant and code = _code) then raise exception 'LIBRARY_TYPE_EXISTS: that code is already in use' using errcode = 'P0001'; end if;
    insert into public.library_types (tenant_id, code, name, sections, review_months, retention_years, active, external, sort)
    values (_tenant, _code, btrim(_name), _sections, _review_months, _retention_years, coalesce(_active, true), coalesce(_external, false), 500) returning id into v_id;
  else
    select * into t from public.library_types where id = _id and tenant_id = _tenant for update;
    if t.id is null then raise exception 'LIBRARY_INVALID: that type does not exist' using errcode = 'P0001'; end if;
    if t.code <> _code and (exists (select 1 from public.library_documents d where d.type_id = t.id) or exists (select 1 from public.library_types x where x.tenant_id = _tenant and x.code = _code)) then
      raise exception 'LIBRARY_TYPE_EXISTS: the code cannot change once documents use it, or it is already in use' using errcode = 'P0001';
    end if;
    update public.library_types set code = _code, name = btrim(_name), sections = _sections, review_months = _review_months, retention_years = _retention_years, active = coalesce(_active, true),
      external = coalesce(_external, false), version = version + 1 where id = t.id;
    v_id := t.id;
  end if;
  perform public.library_log(_tenant, null, null, 'type_saved', jsonb_build_object('code', _code, 'name', btrim(_name), 'active', coalesce(_active, true)));
  return jsonb_build_object('id', v_id);
end $$;

-- ============ 6. Private files ============
-- Path: <business>/<document>/<revision>/<file id>.<ext>. Reading follows the revision; writing needs an editable draft.
create function public.library_object_ok(_name text, _write boolean) returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_rev uuid; r public.library_revisions; d public.library_documents;
begin
  if auth.uid() is null or _name is null or _name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$' then return false; end if;
  v_rev := split_part(_name, '/', 3)::uuid;
  select * into r from public.library_revisions where id = v_rev;
  if r.id is null or r.tenant_id::text <> split_part(_name, '/', 1) or r.document_id::text <> split_part(_name, '/', 2) then return false; end if;
  select * into d from public.library_documents where id = r.document_id;
  if not coalesce(public.is_active_member(r.tenant_id), false) then return false; end if;
  if _write then return r.status = 'draft' and d.state = 'active' and (public.is_tenant_admin(r.tenant_id) or auth.uid() = d.owner_id or auth.uid() = d.author_id); end if;
  return (r.file_path = _name and public.library_can_read_revision(r.id))
    or (r.status = 'draft' and (public.is_tenant_admin(r.tenant_id) or auth.uid() = d.owner_id or auth.uid() = d.author_id));
end $$;

create policy "Library files: authorised people read" on storage.objects for select to authenticated
  using (bucket_id = 'library-files' and public.library_object_ok(name, false));
create policy "Library files: draft editors upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'library-files' and public.library_object_ok(name, true));
-- A file can be removed only while it is not the registered file of any revision.
create function public.library_object_removable(_name text) returns boolean language sql stable security definer set search_path = public as $$
  select public.library_object_ok(_name, true) and not exists (select 1 from public.library_revisions r where r.file_path = _name)
$$;
create policy "Library files: draft editors remove unused files" on storage.objects for delete to authenticated
  using (bucket_id = 'library-files' and public.library_object_removable(name));

-- ============ 7. Who may call what ============
revoke execute on function public.guard_library_revision(), public.guard_library_events(), public.library_person(uuid, uuid), public.library_member_ok(uuid, uuid),
  public.library_log(uuid, uuid, uuid, text, jsonb), public.library_insider(uuid), public.library_controller(uuid), public.library_can_read(uuid), public.library_can_read_revision(uuid),
  public.library_content_ok(jsonb), public.library_default_types(), public.library_ensure(uuid), public.library_may_create(uuid), public.library_draft_for(uuid, uuid, integer),
  public.library_overview(uuid), public.library_document(uuid, uuid), public.library_revision(uuid, uuid), public.library_summary(uuid),
  public.library_create(uuid, uuid, text, text, jsonb, uuid), public.library_save_draft(uuid, uuid, integer, text, jsonb, text), public.library_set_file(uuid, uuid, integer, text, text, bigint),
  public.library_assign(uuid, uuid, integer, jsonb), public.library_transition(uuid, uuid, integer, text, text), public.library_document_action(uuid, uuid, integer, text, text),
  public.library_acknowledge(uuid, uuid), public.library_settings_save(uuid, integer, text, text, boolean, integer, integer),
  public.library_type_save(uuid, uuid, text, text, jsonb, integer, integer, boolean, boolean), public.library_object_ok(text, boolean), public.library_object_removable(text) from public, anon, authenticated;
grant execute on function public.library_overview(uuid), public.library_document(uuid, uuid), public.library_revision(uuid, uuid), public.library_summary(uuid),
  public.library_create(uuid, uuid, text, text, jsonb, uuid), public.library_save_draft(uuid, uuid, integer, text, jsonb, text), public.library_set_file(uuid, uuid, integer, text, text, bigint),
  public.library_assign(uuid, uuid, integer, jsonb), public.library_transition(uuid, uuid, integer, text, text), public.library_document_action(uuid, uuid, integer, text, text),
  public.library_acknowledge(uuid, uuid), public.library_settings_save(uuid, integer, text, text, boolean, integer, integer),
  public.library_type_save(uuid, uuid, text, text, jsonb, integer, integer, boolean, boolean), public.library_object_ok(text, boolean), public.library_object_removable(text) to authenticated, service_role;
