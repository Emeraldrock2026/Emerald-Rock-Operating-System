-- One connected commission workflow (PW01, PW03, PW06, PW07, PW09, PW10, PW11): eight stages from enquiry to archive, with server-enforced gates,
-- mandatory checks, documented director exceptions, launch packs with acknowledgements, programme integrity reviews and close-out.
-- Additive only. Existing enquiry stages, signing, purchase order, project status and team rules are read, never changed.

create table public.commissions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
  opportunity_id uuid, project_id uuid, stage text not null check (public.workflow_stage_no(stage) is not null),
  on_hold boolean not null default false, hold_reason text not null default '' check (char_length(hold_reason) <= 500),
  action text not null default '' check (char_length(action) <= 300), action_owner_id uuid, action_due date, evidence text not null default '' check (char_length(evidence) <= 1000),
  onboarding_id uuid, created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid, version integer not null default 1,
  check (opportunity_id is not null or project_id is not null), unique (tenant_id, id),
  foreign key (tenant_id, opportunity_id) references public.opportunities(tenant_id, id) on delete restrict,
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete restrict,
  foreign key (tenant_id, action_owner_id) references public.employees(tenant_id, id) on delete restrict,
  foreign key (tenant_id, onboarding_id) references public.client_onboardings(tenant_id, id) on delete restrict
);
create unique index commissions_opportunity_key on public.commissions (opportunity_id) where opportunity_id is not null;
create unique index commissions_project_key on public.commissions (project_id) where project_id is not null;
create unique index commissions_onboarding_key on public.commissions (onboarding_id) where onboarding_id is not null;
create index commissions_tenant_idx on public.commissions (tenant_id);
create index commissions_owner_idx on public.commissions (tenant_id, action_owner_id);
create table public.commission_events (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, commission_id uuid not null, action text not null check (char_length(action) between 1 and 40),
  from_stage text, to_stage text, reason text not null default '' check (char_length(reason) <= 1000), detail jsonb not null default '{}'::jsonb, actor_id uuid, occurred_at timestamptz not null default now(),
  foreign key (tenant_id, commission_id) references public.commissions(tenant_id, id) on delete restrict
);
create index commission_events_commission_idx on public.commission_events (commission_id, occurred_at);
create table public.commission_checks (
  tenant_id uuid not null, commission_id uuid not null, stage text not null check (public.workflow_stage_no(stage) is not null), item_key text not null check (item_key ~ '^[a-z0-9_]{1,40}$'),
  done_by uuid, done_at timestamptz not null default now(), primary key (commission_id, stage, item_key),
  foreign key (tenant_id, commission_id) references public.commissions(tenant_id, id) on delete restrict
);
create table public.commission_launch_packs (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, project_id uuid not null, version_no integer not null check (version_no >= 1), content jsonb not null,
  issued_by uuid, issued_at timestamptz not null default now(), unique (project_id, version_no), unique (tenant_id, id),
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete restrict
);
create index commission_launch_packs_tenant_idx on public.commission_launch_packs (tenant_id, project_id);
create table public.commission_launch_acks (
  pack_id uuid not null, tenant_id uuid not null, project_id uuid not null, employee_id uuid not null, acknowledged_by uuid, acknowledged_at timestamptz not null default now(),
  primary key (pack_id, employee_id),
  foreign key (tenant_id, pack_id) references public.commission_launch_packs(tenant_id, id) on delete restrict,
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete restrict
);
create index commission_launch_acks_project_idx on public.commission_launch_acks (tenant_id, project_id);
create table public.programme_reviews (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, project_id uuid not null, record_id uuid not null, record_version integer not null,
  checklist jsonb not null, outcome text not null check (outcome in ('approved', 'returned')), note text not null default '' check (char_length(note) <= 1000),
  self_review boolean not null default false, reviewer_id uuid, reviewed_at timestamptz not null default now(),
  foreign key (tenant_id, record_id) references public.project_records(tenant_id, id) on delete restrict
);
create index programme_reviews_record_idx on public.programme_reviews (record_id, reviewed_at);
create index programme_reviews_project_idx on public.programme_reviews (tenant_id, project_id);
create table public.commission_closeouts (
  project_id uuid primary key, tenant_id uuid not null, handover jsonb not null default '[]'::jsonb, feedback_requested_on date, feedback_note text not null default '' check (char_length(feedback_note) <= 1000),
  testimonial text not null default 'not_asked' check (testimonial in ('not_asked', 'consented', 'declined')), testimonial_note text not null default '' check (char_length(testimonial_note) <= 1000),
  debrief jsonb not null default '{}'::jsonb, commercial_closed_at timestamptz, commercial_closed_by uuid, commercial_note text not null default '' check (char_length(commercial_note) <= 1000),
  benchmark jsonb, archived_at timestamptz, updated_at timestamptz not null default now(), updated_by uuid, version integer not null default 1,
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete restrict
);
create index commission_closeouts_tenant_idx on public.commission_closeouts (tenant_id);
create table public.commission_actions (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null, project_id uuid not null, text text not null check (char_length(btrim(text)) between 1 and 500),
  owner_employee_id uuid not null, due_on date, done_at timestamptz, done_by uuid, created_at timestamptz not null default now(), created_by uuid,
  foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete restrict,
  foreign key (tenant_id, owner_employee_id) references public.employees(tenant_id, id) on delete restrict
);
create index commission_actions_project_idx on public.commission_actions (tenant_id, project_id);
create index commission_actions_owner_idx on public.commission_actions (tenant_id, owner_employee_id);

grant select on public.commissions, public.commission_events, public.commission_checks, public.commission_launch_packs, public.commission_launch_acks, public.programme_reviews, public.commission_closeouts, public.commission_actions to authenticated;
grant all on public.commissions, public.commission_events, public.commission_checks, public.commission_launch_packs, public.commission_launch_acks, public.programme_reviews, public.commission_closeouts, public.commission_actions to service_role;
alter table public.commissions enable row level security;
alter table public.commission_events enable row level security;
alter table public.commission_checks enable row level security;
alter table public.commission_launch_packs enable row level security;
alter table public.commission_launch_acks enable row level security;
alter table public.programme_reviews enable row level security;
alter table public.commission_closeouts enable row level security;
alter table public.commission_actions enable row level security;
-- Reads only; every change goes through a checked function. Directors see every commission; everyone else only the commission of a project they are assigned to.
create policy "Directors and assigned team read commissions" on public.commissions for select to authenticated
  using (public.bd_access(tenant_id) or (project_id is not null and public.can_view_project(tenant_id, project_id)));
create policy "Commission history follows the commission" on public.commission_events for select to authenticated
  using (exists (select 1 from public.commissions c where c.id = commission_id and (public.bd_access(c.tenant_id) or (c.project_id is not null and public.workflow_stage_no(coalesce(to_stage, 'mobilisation')) >= 5 and public.can_view_project(c.tenant_id, c.project_id)))));
create policy "Commission checks follow the commission" on public.commission_checks for select to authenticated
  using (exists (select 1 from public.commissions c where c.id = commission_id and (public.bd_access(c.tenant_id) or (c.project_id is not null and public.workflow_stage_no(stage) >= 5 and public.can_view_project(c.tenant_id, c.project_id)))));
create policy "Assigned team reads launch packs" on public.commission_launch_packs for select to authenticated using (public.can_view_project(tenant_id, project_id));
create policy "Assigned team reads launch acknowledgements" on public.commission_launch_acks for select to authenticated using (public.can_view_project(tenant_id, project_id));
create policy "Assigned team reads programme reviews" on public.programme_reviews for select to authenticated
  using (public.can_view_project(tenant_id, project_id) and public.project_module_active(tenant_id, project_id, 'programmes'));
create policy "Project admins read close-out" on public.commission_closeouts for select to authenticated using (public.can_manage_project(tenant_id, project_id));
create policy "Assigned team reads debrief actions" on public.commission_actions for select to authenticated using (public.can_view_project(tenant_id, project_id));
create trigger guard_commission_events before update or delete on public.commission_events for each row execute function public.guard_append_only();
create trigger guard_commission_launch_packs before update or delete on public.commission_launch_packs for each row execute function public.guard_append_only();
create trigger guard_commission_launch_acks before update or delete on public.commission_launch_acks for each row execute function public.guard_append_only();
create trigger guard_programme_reviews before update or delete on public.programme_reviews for each row execute function public.guard_append_only();

-- ---- Facts the gates read. Internal: never callable from the browser. ----
create function public.commission_facts(_tenant uuid, _opportunity uuid, _project uuid, _onboarding uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o public.opportunities; s public.proposal_signings; v_rev record; v_status text; v_pack public.commission_launch_packs; v_team integer := 0; v_missing integer := 0; cl public.commission_closeouts;
begin
  if _opportunity is not null then select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity; end if;
  if _opportunity is not null then
    select r.id, r.revision_code into v_rev from public.opportunity_proposal_revisions r where r.tenant_id = _tenant and r.opportunity_id = _opportunity order by r.revision_no desc limit 1;
    if v_rev.id is not null then
      select * into s from public.proposal_signings x where x.tenant_id = _tenant and x.revision_id = v_rev.id and x.status not in ('withdrawn', 'superseded', 'declined', 'revise') order by x.created_at desc limit 1;
    end if;
  end if;
  if _project is not null then
    select p.status into v_status from public.projects p where p.tenant_id = _tenant and p.id = _project;
    select count(*) into v_team from public.project_team pt where pt.tenant_id = _tenant and pt.project_id = _project;
    select * into v_pack from public.commission_launch_packs lp where lp.tenant_id = _tenant and lp.project_id = _project order by lp.version_no desc limit 1;
    if v_pack.id is not null then
      select count(*) into v_missing from public.project_team pt where pt.tenant_id = _tenant and pt.project_id = _project
        and not exists (select 1 from public.commission_launch_acks a where a.pack_id = v_pack.id and a.employee_id = pt.employee_id);
    end if;
    select * into cl from public.commission_closeouts c where c.tenant_id = _tenant and c.project_id = _project;
  end if;
  return jsonb_build_object(
    'has_enquiry', o.id is not null, 'opp_stage', o.stage, 'opp_open', o.id is null or o.stage in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation', 'won'), 'close_reason', o.close_reason,
    'reference_ok', o.id is null or o.reference is not null or not exists (select 1 from public.project_numbering_settings n where n.tenant_id = _tenant),
    'registration', _onboarding is not null, 'revision', v_rev.revision_code, 'signing_status', s.status,
    'approved', coalesce(s.status in ('approved', 'issued', 'signed'), false), 'signed', coalesce(s.status = 'signed' and not s.demo, false), 'signed_demo', coalesce(s.status = 'signed' and s.demo, false),
    'po_state', s.po_state, 'po_number', coalesce(s.po_number, ''), 'project', _project is not null, 'project_status', v_status, 'team', v_team,
    'pack_version', v_pack.version_no, 'acks_missing', v_missing,
    'debrief', coalesce(cl.debrief->>'held_on', '') <> '', 'commercial_closed', cl.commercial_closed_at is not null);
end $$;
-- What still stops the stage being left, as keys. An enquiry-less (legacy) project has no pre-project gates.
create function public.commission_missing(_stage text, f jsonb) returns text[] language sql immutable set search_path = public as $$
  select array_remove(case _stage
    when 'enquiry' then array[case when not (f->>'reference_ok')::boolean then 'reference' end, case when not (f->>'opp_open')::boolean then 'closed' end]
    when 'onboarding' then array[case when not (f->>'registration')::boolean then 'registration' end, case when not (f->>'opp_open')::boolean then 'closed' end]
    when 'proposal' then array[case when f->>'revision' is null then 'final_copy' end, case when not (f->>'approved')::boolean then 'internal_approval' end, case when not (f->>'opp_open')::boolean then 'closed' end]
    when 'appointment' then array[case when not (f->>'signed')::boolean then 'signed' end, case when f->>'po_state' is distinct from 'received' or f->>'po_number' = '' then 'purchase_order' end, case when not (f->>'project')::boolean then 'project' end]
    when 'mobilisation' then array[case when (f->>'team')::integer = 0 then 'team' end, case when f->>'pack_version' is null then 'launch_pack' end,
      case when f->>'pack_version' is not null and (f->>'acks_missing')::integer > 0 then 'acknowledgements' end, case when f->>'project_status' is distinct from 'active' then 'project_active' end]
    when 'closeout' then array[case when not (f->>'debrief')::boolean then 'debrief' end, case when not (f->>'commercial_closed')::boolean then 'commercial_close' end]
    else array[]::text[] end, null)
$$;
create function public.commission_waivable(_key text) returns boolean language sql immutable set search_path = public as $$ select _key in ('registration', 'signed', 'purchase_order', 'acknowledgements') $$;
create function public.commission_derived_stage(f jsonb) returns text language sql immutable set search_path = public as $$
  select case when (f->>'project')::boolean then case f->>'project_status' when 'archived' then 'closeout' when 'completed' then 'closeout' when 'draft' then (case when (f->>'has_enquiry')::boolean then 'appointment' else 'mobilisation' end) else 'delivery' end
    when f->>'revision' is not null then 'proposal' else 'enquiry' end
$$;
-- Who may act: directors with commercial access up to appointment; from mobilisation on, an Owner/Admin or whoever manages that project.
create function public.commission_can(_tenant uuid, _stage text, _project uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case when public.workflow_stage_no(_stage) <= 4 or _project is null then public.bd_access(_tenant) else public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, _project) end, false)
$$;
create function public.commission_find(_tenant uuid, _opportunity uuid, _project uuid) returns public.commissions language plpgsql stable security definer set search_path = public as $$
declare c public.commissions; v_opp uuid := _opportunity; v_proj uuid := _project;
begin
  if v_opp is null and v_proj is null then raise exception 'COMMISSION_INPUT: name the enquiry or the project' using errcode = 'P0001'; end if;
  if v_opp is not null then
    select o.project_id into v_proj from public.opportunities o where o.tenant_id = _tenant and o.id = v_opp;
    if not found then raise exception 'COMMISSION_NOT_FOUND: that enquiry does not exist' using errcode = 'P0001'; end if;
  else
    if not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = v_proj) then raise exception 'COMMISSION_NOT_FOUND: that project does not exist' using errcode = 'P0001'; end if;
    select o.id into v_opp from public.opportunities o where o.tenant_id = _tenant and o.project_id = v_proj limit 1;
  end if;
  select * into c from public.commissions x where x.tenant_id = _tenant and ((v_opp is not null and x.opportunity_id = v_opp) or (v_proj is not null and x.project_id = v_proj)) order by x.created_at limit 1;
  if c.id is null then
    c.tenant_id := _tenant; c.opportunity_id := v_opp; c.project_id := v_proj; c.version := 0;
    select b.id into c.onboarding_id from public.client_onboardings b where b.tenant_id = _tenant and v_opp is not null and b.result_opportunity_id = v_opp and b.status = 'approved'
      and not exists (select 1 from public.commissions k where k.onboarding_id = b.id) order by b.approved_at desc limit 1;
    c.stage := public.commission_derived_stage(public.commission_facts(_tenant, v_opp, v_proj, c.onboarding_id));
  else
    c.opportunity_id := coalesce(c.opportunity_id, v_opp); c.project_id := coalesce(c.project_id, v_proj);
  end if;
  return c;
end $$;
-- Creates the commission record the first time someone acts on it (reading never does), and keeps its enquiry and project links current.
create function public.commission_ensure(_tenant uuid, _opportunity uuid, _project uuid) returns public.commissions language plpgsql security definer set search_path = public as $$
declare c public.commissions; r public.commissions;
begin
  perform pg_advisory_xact_lock(hashtextextended('commission:' || coalesce(_opportunity, _project)::text, 0));
  c := public.commission_find(_tenant, _opportunity, _project);
  if c.id is null then
    insert into public.commissions (tenant_id, opportunity_id, project_id, stage, onboarding_id, created_by, updated_by) values (_tenant, c.opportunity_id, c.project_id, c.stage, c.onboarding_id, auth.uid(), auth.uid()) returning * into r;
    insert into public.commission_events (tenant_id, commission_id, action, to_stage, reason, actor_id) values (_tenant, r.id, 'opened', r.stage, 'Workflow record started from what was already recorded', auth.uid());
    return r;
  end if;
  update public.commissions x set opportunity_id = c.opportunity_id, project_id = c.project_id where x.id = c.id and (x.opportunity_id is distinct from c.opportunity_id or x.project_id is distinct from c.project_id);
  select * into r from public.commissions x where x.id = c.id for update;
  return r;
end $$;
create function public.commission_checks_missing(_tenant uuid, _commission uuid, _stage text) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg('check:' || (e.value->>'key') order by e.ord), array[]::text[])
  from jsonb_array_elements(public.workflow_guidance_for(_tenant, _stage) #> '{content,checklist}') with ordinality as e(value, ord)
  where (e.value->>'mandatory')::boolean and not exists (select 1 from public.commission_checks k where k.commission_id = _commission and k.stage = _stage and k.item_key = e.value->>'key')
$$;

-- Everything one screen needs, in one read. Reading never creates or changes anything.
create function public.commission_state(_tenant uuid, _opportunity uuid, _project uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c public.commissions; f jsonb; v_bd boolean := public.bd_access(_tenant); v_view boolean; v_missing text[]; v_checks text[];
begin
  if not v_bd and _project is null then raise exception 'NOT_AUTHORISED: enquiries are for Owner/Admins' using errcode = 'P0001'; end if;
  if not v_bd and not coalesce(public.can_view_project(_tenant, _project), false) then raise exception 'NOT_AUTHORISED: you are not assigned to that project' using errcode = 'P0001'; end if;
  c := public.commission_find(_tenant, case when v_bd then _opportunity end, case when v_bd and _opportunity is not null then null else _project end);
  f := public.commission_facts(_tenant, c.opportunity_id, c.project_id, c.onboarding_id);
  v_missing := public.commission_missing(c.stage, f);
  v_checks := case when c.id is null then (select coalesce(array_agg('check:' || (e.value->>'key') order by e.ord), array[]::text[]) from jsonb_array_elements(public.workflow_guidance_for(_tenant, c.stage) #> '{content,checklist}') with ordinality as e(value, ord) where (e.value->>'mandatory')::boolean)
    else public.commission_checks_missing(_tenant, c.id, c.stage) end;
  -- Someone who is not a director gets nothing from before the project: no enquiry, proposal, signing or purchase order facts.
  if not v_bd then
    f := f - 'opp_stage' - 'close_reason' - 'revision' - 'signing_status' - 'approved' - 'signed' - 'signed_demo' - 'po_state' - 'po_number' - 'registration' - 'reference_ok' - 'commercial_closed';
    if public.workflow_stage_no(c.stage) <= 4 then v_missing := array[]::text[]; v_checks := array[]::text[]; end if;
  end if;
  return jsonb_build_object(
    'id', c.id, 'version', c.version, 'stage', c.stage, 'opportunity_id', case when v_bd then c.opportunity_id end, 'project_id', c.project_id, 'onboarding_id', case when v_bd then c.onboarding_id end,
    'on_hold', coalesce(c.on_hold, false), 'hold_reason', coalesce(c.hold_reason, ''), 'action', coalesce(c.action, ''), 'action_owner_id', c.action_owner_id, 'action_due', c.action_due, 'evidence', coalesce(c.evidence, ''),
    'facts', f, 'missing', to_jsonb(v_missing), 'checks_missing', to_jsonb(v_checks),
    'ticked', coalesce((select jsonb_agg(jsonb_build_object('stage', k.stage, 'key', k.item_key, 'at', k.done_at) order by k.done_at) from public.commission_checks k where k.commission_id = c.id and (v_bd or public.workflow_stage_no(k.stage) >= 5)), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(x order by x->>'at' desc) from (select jsonb_build_object('action', e.action, 'from', e.from_stage, 'to', e.to_stage, 'reason', e.reason, 'detail', e.detail, 'at', e.occurred_at,
        'by', (select m.email from public.tenant_memberships m where m.tenant_id = _tenant and m.user_id = e.actor_id limit 1)) as x
      from public.commission_events e where e.commission_id = c.id and (v_bd or public.workflow_stage_no(coalesce(e.to_stage, 'mobilisation')) >= 5) order by e.occurred_at desc limit 60) q), '[]'::jsonb),
    'can_act', public.commission_can(_tenant, c.stage, c.project_id), 'director', coalesce(public.is_tenant_admin(_tenant), false), 'pipeline', v_bd);
end $$;

create function public.commission_guard(_tenant uuid, c public.commissions, _expected_version integer) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.commission_can(_tenant, c.stage, c.project_id) then raise exception 'NOT_AUTHORISED: this stage is managed by %', case when public.workflow_stage_no(c.stage) <= 4 then 'an Owner/Admin with commercial access' else 'an Owner/Admin or the project''s manager' end using errcode = 'P0001'; end if;
  if c.stage = 'archive' then raise exception 'COMMISSION_ARCHIVED: an archived commission is read-only' using errcode = 'P0001'; end if;
  if _expected_version is distinct from c.version and not (c.version = 1 and coalesce(_expected_version, 0) = 0) then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
end $$;
-- Current action, owner, due date and evidence.
create function public.commission_update(_tenant uuid, _opportunity uuid, _project uuid, _expected_version integer, _action text, _owner uuid, _due date, _evidence text) returns integer language plpgsql security definer set search_path = public as $$
declare c public.commissions; pre public.commissions;
begin
  pre := public.commission_find(_tenant, _opportunity, _project);
  if not public.commission_can(_tenant, pre.stage, pre.project_id) then raise exception 'NOT_AUTHORISED: you cannot change this commission' using errcode = 'P0001'; end if;
  c := public.commission_ensure(_tenant, _opportunity, _project);
  perform public.commission_guard(_tenant, c, _expected_version);
  if _owner is not null and not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _owner and e.active) then raise exception 'COMMISSION_INPUT: choose an active person as owner' using errcode = 'P0001'; end if;
  if btrim(coalesce(_action, '')) <> '' and (_owner is null or _due is null) then raise exception 'COMMISSION_ACTION: an action needs an owner and a due date' using errcode = 'P0001'; end if;
  update public.commissions x set action = left(btrim(coalesce(_action, '')), 300), action_owner_id = _owner, action_due = _due, evidence = left(btrim(coalesce(_evidence, '')), 1000), version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.id = c.id;
  insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, detail, actor_id)
  values (_tenant, c.id, 'action', c.stage, c.stage, left(btrim(coalesce(_action, '')), 300), jsonb_build_object('owner', _owner, 'due', _due, 'evidence', left(btrim(coalesce(_evidence, '')), 1000)), auth.uid());
  return c.version + 1;
end $$;
create function public.commission_tick(_tenant uuid, _opportunity uuid, _project uuid, _key text, _done boolean) returns void language plpgsql security definer set search_path = public as $$
declare c public.commissions; pre public.commissions;
begin
  pre := public.commission_find(_tenant, _opportunity, _project);
  if not public.commission_can(_tenant, pre.stage, pre.project_id) then raise exception 'NOT_AUTHORISED: you cannot change this commission' using errcode = 'P0001'; end if;
  c := public.commission_ensure(_tenant, _opportunity, _project);
  perform public.commission_guard(_tenant, c, c.version);
  if not exists (select 1 from jsonb_array_elements(public.workflow_guidance_for(_tenant, c.stage) #> '{content,checklist}') e where e.value->>'key' = _key) then
    raise exception 'COMMISSION_CHECK: that check is not on this stage''s list' using errcode = 'P0001';
  end if;
  if _done then insert into public.commission_checks (tenant_id, commission_id, stage, item_key, done_by) values (_tenant, c.id, c.stage, _key, auth.uid()) on conflict do nothing;
  else delete from public.commission_checks k where k.commission_id = c.id and k.stage = c.stage and k.item_key = _key; end if;
  insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, actor_id) values (_tenant, c.id, case when _done then 'check' else 'uncheck' end, c.stage, c.stage, _key, auth.uid());
end $$;
create function public.commission_hold(_tenant uuid, _opportunity uuid, _project uuid, _expected_version integer, _hold boolean, _reason text) returns integer language plpgsql security definer set search_path = public as $$
declare c public.commissions; pre public.commissions; v_reason text := left(btrim(coalesce(_reason, '')), 500);
begin
  pre := public.commission_find(_tenant, _opportunity, _project);
  if not public.commission_can(_tenant, pre.stage, pre.project_id) then raise exception 'NOT_AUTHORISED: you cannot change this commission' using errcode = 'P0001'; end if;
  c := public.commission_ensure(_tenant, _opportunity, _project);
  perform public.commission_guard(_tenant, c, _expected_version);
  if _hold and char_length(v_reason) < 5 then raise exception 'COMMISSION_REASON: say why this is on hold' using errcode = 'P0001'; end if;
  update public.commissions x set on_hold = coalesce(_hold, false), hold_reason = case when _hold then v_reason else '' end, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.id = c.id;
  insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, actor_id) values (_tenant, c.id, case when _hold then 'hold' else 'resume' end, c.stage, c.stage, v_reason, auth.uid());
  return c.version + 1;
end $$;
-- The approved onboarding form is linked once and reused; a form can only ever belong to one commission.
create function public.commission_link_onboarding(_tenant uuid, _opportunity uuid, _onboarding uuid, _expected_version integer) returns integer language plpgsql security definer set search_path = public as $$
declare c public.commissions; b public.client_onboardings; v_client uuid;
begin
  perform public.bd_guard(_tenant);
  c := public.commission_ensure(_tenant, _opportunity, null);
  perform public.commission_guard(_tenant, c, _expected_version);
  select o.client_id into v_client from public.opportunities o where o.tenant_id = _tenant and o.id = _opportunity;
  select * into b from public.client_onboardings x where x.tenant_id = _tenant and x.id = _onboarding;
  if not found or b.status <> 'approved' then raise exception 'COMMISSION_REGISTRATION: only an approved onboarding form can be linked' using errcode = 'P0001'; end if;
  if coalesce(b.result_client_id, b.client_id) is distinct from v_client then raise exception 'COMMISSION_REGISTRATION: that form belongs to a different client' using errcode = 'P0001'; end if;
  if b.result_opportunity_id is not null and b.result_opportunity_id <> _opportunity then raise exception 'COMMISSION_REGISTRATION: that form created a different enquiry' using errcode = 'P0001'; end if;
  if exists (select 1 from public.commissions k where k.onboarding_id = _onboarding and k.id <> c.id) then raise exception 'COMMISSION_REGISTRATION: that form is already linked to another commission' using errcode = 'P0001'; end if;
  if c.onboarding_id is not null and c.onboarding_id <> _onboarding then raise exception 'COMMISSION_REGISTRATION: a form is already linked; it is linked once' using errcode = 'P0001'; end if;
  update public.commissions x set onboarding_id = _onboarding, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.id = c.id;
  insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, detail, actor_id) values (_tenant, c.id, 'registration', c.stage, c.stage, 'Onboarding form linked', jsonb_build_object('onboarding_id', _onboarding), auth.uid());
  return c.version + 1;
end $$;

create function public.commission_benchmark(_tenant uuid, _opportunity uuid, _project uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'estimated_hours', coalesce((select o.final_budget_hours from public.opportunities o where o.tenant_id = _tenant and o.id = _opportunity), (select pc.budget_hours from public.project_commercials pc where pc.tenant_id = _tenant and pc.project_id = _project)),
    'estimated_fee', coalesce((select o.final_fee from public.opportunities o where o.tenant_id = _tenant and o.id = _opportunity), (select pc.agreed_fee from public.project_commercials pc where pc.tenant_id = _tenant and pc.project_id = _project)),
    'actual_hours', (select coalesce(sum(l.actual_hours), 0) from public.timesheet_lines l join public.timesheets ts on ts.id = l.timesheet_id where l.tenant_id = _tenant and l.project_id = _project and ts.status = 'approved'),
    'invoiced_net', (select sum(fi.net) from public.final_invoices fi where fi.tenant_id = _tenant and fi.cancelled_at is null and fi.issued_at is not null and exists (select 1 from public.invoice_drafts d where d.id = fi.draft_id and d.project_id = _project)),
    'approved_variation_hours', (select sum(fv.approved_hours) from public.fee_variations fv where fv.tenant_id = _tenant and fv.project_id = _project and fv.status = 'approved'),
    'outcome', (select o.stage from public.opportunities o where o.tenant_id = _tenant and o.id = _opportunity), 'frozen_on', (now() at time zone 'Europe/London')::date)
$$;
-- Moves the commission. Forward is one stage at a time and only when the facts and mandatory checks are met, or a director records an exception for the
-- few things an exception may cover. Back is allowed with a reason. Nothing else about the enquiry or the project is changed.
create function public.commission_advance(_tenant uuid, _opportunity uuid, _project uuid, _to text, _expected_version integer, _reason text, _exception text) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.commissions; pre public.commissions; f jsonb; v_from integer; v_to integer := public.workflow_stage_no(_to); v_missing text[]; v_checks text[]; v_hard text[]; v_soft text[];
  v_reason text := left(btrim(coalesce(_reason, '')), 1000); v_exc text := left(btrim(coalesce(_exception, '')), 1000);
begin
  if v_to is null then raise exception 'COMMISSION_INPUT: that stage does not exist' using errcode = 'P0001'; end if;
  pre := public.commission_find(_tenant, _opportunity, _project);
  if not public.commission_can(_tenant, pre.stage, pre.project_id) then raise exception 'NOT_AUTHORISED: you cannot move this commission' using errcode = 'P0001'; end if;
  c := public.commission_ensure(_tenant, _opportunity, _project);
  perform public.commission_guard(_tenant, c, _expected_version);
  v_from := public.workflow_stage_no(c.stage);
  if v_to = v_from then raise exception 'COMMISSION_INPUT: the commission is already at that stage' using errcode = 'P0001'; end if;
  if v_to < v_from then
    if char_length(v_reason) < 5 then raise exception 'COMMISSION_REASON: say why the commission is going back' using errcode = 'P0001'; end if;
    if not public.commission_can(_tenant, _to, c.project_id) then raise exception 'NOT_AUTHORISED: going back to that stage needs an Owner/Admin with commercial access' using errcode = 'P0001'; end if;
    delete from public.commission_checks k where k.commission_id = c.id and public.workflow_stage_no(k.stage) >= v_to;
  else
    if v_to <> v_from + 1 then raise exception 'COMMISSION_LOCKED: stages are completed in order; the next stage is %', (array['enquiry', 'onboarding', 'proposal', 'appointment', 'mobilisation', 'delivery', 'closeout', 'archive'])[v_from + 1] using errcode = 'P0001'; end if;
    if c.on_hold then raise exception 'COMMISSION_ON_HOLD: take the commission off hold first' using errcode = 'P0001'; end if;
    f := public.commission_facts(_tenant, c.opportunity_id, c.project_id, c.onboarding_id);
    v_missing := public.commission_missing(c.stage, f);
    v_checks := public.commission_checks_missing(_tenant, c.id, c.stage);
    select coalesce(array_agg(k) filter (where not public.commission_waivable(k)), array[]::text[]), coalesce(array_agg(k) filter (where public.commission_waivable(k)), array[]::text[]) into v_hard, v_soft from unnest(v_missing) k;
    if array_length(v_hard, 1) > 0 then raise exception 'COMMISSION_LOCKED: %', array_to_string(v_hard, ', ') using errcode = 'P0001'; end if;
    if array_length(v_soft, 1) > 0 then
      -- A documented director exception, kept in the history with exactly what it stood in for.
      if v_exc = '' then raise exception 'COMMISSION_LOCKED: %', array_to_string(v_soft || v_checks, ', ') using errcode = 'P0001'; end if;
      if not coalesce(public.is_tenant_admin(_tenant), false) then raise exception 'NOT_AUTHORISED: only an Owner/Admin can record an exception' using errcode = 'P0001'; end if;
      if char_length(v_exc) < 20 then raise exception 'COMMISSION_REASON: explain the exception in a sentence or more' using errcode = 'P0001'; end if;
    else
      if v_exc <> '' then raise exception 'COMMISSION_INPUT: no exception is needed here' using errcode = 'P0001'; end if;
      if array_length(v_checks, 1) > 0 then raise exception 'COMMISSION_LOCKED: %', array_to_string(v_checks, ', ') using errcode = 'P0001'; end if;
    end if;
    if _to = 'archive' then
      update public.commission_closeouts k set benchmark = public.commission_benchmark(_tenant, c.opportunity_id, c.project_id), archived_at = now(), version = k.version + 1 where k.tenant_id = _tenant and k.project_id = c.project_id;
    end if;
  end if;
  update public.commissions x set stage = _to, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.id = c.id;
  insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, detail, actor_id)
  values (_tenant, c.id, case when v_to < v_from then 'back' when v_exc <> '' then 'exception' else 'advance' end, c.stage, _to, case when v_exc <> '' then v_exc else v_reason end,
    case when v_exc <> '' then jsonb_build_object('waived', to_jsonb(v_soft || v_checks)) else '{}'::jsonb end, auth.uid());
  return jsonb_build_object('stage', _to, 'version', c.version + 1);
end $$;

-- ---- Launch pack (mobilisation) ----
create function public.issue_launch_pack(_tenant uuid, _project uuid, _content jsonb, _expected_version_no integer) returns integer language plpgsql security definer set search_path = public as $$
declare n integer; v jsonb; k text;
begin
  if not coalesce(public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, _project), false) then raise exception 'NOT_AUTHORISED: only an Owner/Admin or the project''s manager issues the launch pack' using errcode = 'P0001'; end if;
  if exists (select 1 from public.commissions c where c.tenant_id = _tenant and c.project_id = _project and c.stage = 'archive') then raise exception 'COMMISSION_ARCHIVED: an archived commission is read-only' using errcode = 'P0001'; end if;
  if jsonb_typeof(_content) is distinct from 'object' then raise exception 'COMMISSION_INPUT: the launch pack is not valid' using errcode = 'P0001'; end if;
  v := jsonb_build_object('scope', public.pc_text(_content, 'scope', 6000, true), 'deliverables', public.pc_text(_content, 'deliverables', 4000, true), 'risks', public.pc_text(_content, 'risks', 4000), 'standards', public.pc_text(_content, 'standards', 4000),
    'budget_qty', case when jsonb_typeof(_content->'budget_qty') = 'number' then public.pc_int(_content, 'budget_qty', 0, 100000000) end);
  foreach k in array array['start', 'finish'] loop
    if coalesce(_content->>k, '') <> '' and (_content->>k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'COMMISSION_INPUT: a date is not valid' using errcode = 'P0001'; end if;
    v := v || jsonb_build_object(k, coalesce(_content->>k, ''));
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('launch_pack:' || _project::text, 0));
  select coalesce(max(lp.version_no), 0) into n from public.commission_launch_packs lp where lp.tenant_id = _tenant and lp.project_id = _project;
  if coalesce(_expected_version_no, 0) <> n then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  insert into public.commission_launch_packs (tenant_id, project_id, version_no, content, issued_by) values (_tenant, _project, n + 1, v, auth.uid());
  return n + 1;
end $$;
-- Each person acknowledges for themselves, and only while they are on the project team.
create function public.acknowledge_launch_pack(_tenant uuid, _pack uuid) returns void language plpgsql security definer set search_path = public as $$
declare lp public.commission_launch_packs; v_emp uuid := public.current_employee_id(_tenant);
begin
  select * into lp from public.commission_launch_packs x where x.tenant_id = _tenant and x.id = _pack;
  if not found or not coalesce(public.can_view_project(_tenant, lp.project_id), false) then raise exception 'NOT_AUTHORISED: you are not assigned to that project' using errcode = 'P0001'; end if;
  if v_emp is null or not exists (select 1 from public.project_team pt where pt.tenant_id = _tenant and pt.project_id = lp.project_id and pt.employee_id = v_emp) then
    raise exception 'LAUNCH_PACK_TEAM: only people on the project team acknowledge its launch pack' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.commission_launch_packs y where y.project_id = lp.project_id and y.version_no > lp.version_no) then raise exception 'STALE_RECORD: a newer launch pack has been issued' using errcode = 'P0001'; end if;
  insert into public.commission_launch_acks (pack_id, tenant_id, project_id, employee_id, acknowledged_by) values (_pack, _tenant, lp.project_id, v_emp, auth.uid()) on conflict do nothing;
end $$;

-- ---- Programme register: independent programme types and integrity review (PW08, PW09) ----
create function public.programme_integrity_items() returns text[] language sql immutable set search_path = public as $$
  select array['logic_complete', 'constraints_justified', 'calendars_checked', 'critical_path', 'progress_to_data_date', 'key_dates_match', 'narrative_agrees', 'files_match']
$$;
-- Only a programme of the same type is superseded, so a target, impact or compensation event programme never replaces the accepted one. Records without a type behave as before.
create or replace function public.supersede_programmes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.module_id = 'programmes' and new.status = 'current' and (tg_op = 'INSERT' or old.status is distinct from 'current') then
    update public.project_records set status = 'superseded'
    where project_id = new.project_id and module_id = 'programmes' and status = 'current' and id <> new.id
      and coalesce(fields->>'kind', '') = coalesce(new.fields->>'kind', '');
  end if;
  return null;
end $$;
create function public.guard_programme_revision() returns trigger language plpgsql security definer set search_path = public as $$
declare r public.programme_reviews;
begin
  if new.module_id <> 'programmes' then return new; end if;
  if coalesce(new.fields->>'kind', '') not in ('', 'working', 'submission', 'accepted', 'target', 'impact', 'compensation_event') then raise exception 'PROGRAMME_KIND: choose a programme type from the list' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' and coalesce(old.fields->>'kind', '') <> ''
     and ((new.fields->>'kind') is distinct from (old.fields->>'kind') or (new.fields->>'programme_id') is distinct from (old.fields->>'programme_id') or (new.fields->>'revision') is distinct from (old.fields->>'revision')) then
    raise exception 'PROGRAMME_IDENTITY: a submitted programme keeps its type, ID and revision; register a new revision instead' using errcode = 'P0001';
  end if;
  -- A typed programme leaves draft only after its integrity checklist was approved for exactly what is being issued.
  if tg_op = 'UPDATE' and coalesce(new.fields->>'kind', '') <> '' and new.status in ('submitted', 'current') and old.status = 'draft' then
    select * into r from public.programme_reviews x where x.record_id = new.id order by x.reviewed_at desc limit 1;
    if r.id is null or r.outcome <> 'approved' or r.record_version <> old.version then raise exception 'PROGRAMME_REVIEW: the integrity checklist must be approved for this version before the programme is issued' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger guard_programme_revision before update or insert on public.project_records for each row execute function public.guard_programme_revision();
create function public.review_programme(_tenant uuid, _record uuid, _expected_version integer, _checklist jsonb, _approve boolean, _note text) returns uuid language plpgsql security definer set search_path = public as $$
declare rec public.project_records; v jsonb := '{}'::jsonb; k text; v_id uuid; v_self boolean;
begin
  select * into rec from public.project_records x where x.tenant_id = _tenant and x.id = _record and x.module_id = 'programmes' for update;
  if not found or not coalesce(public.can_view_project(_tenant, rec.project_id), false) then raise exception 'NOT_AUTHORISED: you are not assigned to that project' using errcode = 'P0001'; end if;
  if not coalesce(public.project_module_active(_tenant, rec.project_id, 'programmes'), false) then raise exception 'MODULE_OFF: Programmes is switched off for this project' using errcode = 'P0001'; end if;
  if not coalesce(public.can_manage_project(_tenant, rec.project_id), false) then raise exception 'NOT_AUTHORISED: a programme is reviewed by an Owner/Admin or the project''s manager' using errcode = 'P0001'; end if;
  if rec.version is distinct from _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if rec.status <> 'draft' then raise exception 'PROGRAMME_REVIEW: only a draft programme is reviewed; issued programmes keep their review' using errcode = 'P0001'; end if;
  v_self := rec.created_by is not distinct from auth.uid();
  -- Someone other than the author reviews. An Owner/Admin may review their own, and it is recorded as such.
  if v_self and not coalesce(public.is_tenant_admin(_tenant), false) then raise exception 'PROGRAMME_REVIEW: a programme is reviewed by someone other than the person who registered it' using errcode = 'P0001'; end if;
  foreach k in array public.programme_integrity_items() loop
    if jsonb_typeof(_checklist->k) is distinct from 'boolean' then raise exception 'PROGRAMME_REVIEW: answer every item on the integrity checklist' using errcode = 'P0001'; end if;
    v := v || jsonb_build_object(k, (_checklist->>k)::boolean);
  end loop;
  if _approve and exists (select 1 from jsonb_each(v) e where e.value = 'false'::jsonb) then raise exception 'PROGRAMME_REVIEW: every item must be met before the programme is approved' using errcode = 'P0001'; end if;
  if not coalesce(_approve, false) and char_length(btrim(coalesce(_note, ''))) < 5 then raise exception 'PROGRAMME_REVIEW: say what needs to change' using errcode = 'P0001'; end if;
  insert into public.programme_reviews (tenant_id, project_id, record_id, record_version, checklist, outcome, note, self_review, reviewer_id)
  values (_tenant, rec.project_id, rec.id, rec.version, v, case when _approve then 'approved' else 'returned' end, left(btrim(coalesce(_note, '')), 1000), v_self, auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- ---- Close-out (PW11) ----
create function public.closeout_guard(_tenant uuid, _project uuid, _expected_version integer) returns public.commission_closeouts language plpgsql security definer set search_path = public as $$
declare k public.commission_closeouts;
begin
  if not coalesce(public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, _project), false) then raise exception 'NOT_AUTHORISED: close-out is managed by an Owner/Admin or the project''s manager' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project) then raise exception 'COMMISSION_NOT_FOUND: that project does not exist' using errcode = 'P0001'; end if;
  insert into public.commission_closeouts (project_id, tenant_id, updated_by) values (_project, _tenant, auth.uid()) on conflict (project_id) do nothing;
  select * into k from public.commission_closeouts x where x.project_id = _project for update;
  if k.archived_at is not null then raise exception 'COMMISSION_ARCHIVED: an archived commission is read-only' using errcode = 'P0001'; end if;
  if coalesce(_expected_version, 1) <> k.version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  return k;
end $$;
create function public.save_closeout(_tenant uuid, _project uuid, _expected_version integer, _data jsonb) returns integer language plpgsql security definer set search_path = public as $$
declare k public.commission_closeouts; h jsonb := '[]'::jsonb; e jsonb; d jsonb; v_date text;
begin
  k := public.closeout_guard(_tenant, _project, _expected_version);
  if jsonb_typeof(_data) is distinct from 'object' or jsonb_typeof(coalesce(_data->'handover', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(_data->'handover', '[]'::jsonb)) > 200 then raise exception 'COMMISSION_INPUT: the close-out is not valid' using errcode = 'P0001'; end if;
  -- Handover is a selection of files already stored on this project, by exact version. Nothing is uploaded or sent from here.
  for e in select x.value from jsonb_array_elements(coalesce(_data->'handover', '[]'::jsonb)) with ordinality as x(value, ord) order by x.ord loop
    if not exists (select 1 from public.project_file_versions fv join public.project_files pf on pf.id = fv.file_id where pf.tenant_id = _tenant and pf.project_id = _project and pf.id::text = e->>'file_id' and fv.version_no::text = e->>'version_no') then
      raise exception 'CLOSEOUT_FILE: a selected file is not stored on this project' using errcode = 'P0001';
    end if;
    h := h || jsonb_build_array(jsonb_build_object('file_id', e->>'file_id', 'version_no', (e->>'version_no')::integer));
  end loop;
  if coalesce(_data->>'testimonial', 'not_asked') not in ('not_asked', 'consented', 'declined') then raise exception 'COMMISSION_INPUT: choose a testimonial answer' using errcode = 'P0001'; end if;
  foreach v_date in array array[coalesce(_data->>'feedback_requested_on', ''), coalesce(_data #>> '{debrief,held_on}', '')] loop
    if v_date <> '' and v_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'COMMISSION_INPUT: a date is not valid' using errcode = 'P0001'; end if;
  end loop;
  d := coalesce(_data->'debrief', '{}'::jsonb);
  if jsonb_typeof(d) <> 'object' then raise exception 'COMMISSION_INPUT: the debrief is not valid' using errcode = 'P0001'; end if;
  d := jsonb_build_object('held_on', coalesce(d->>'held_on', ''), 'went_well', public.pc_text(d, 'went_well', 3000), 'improve', public.pc_text(d, 'improve', 3000), 'lessons', public.pc_text(d, 'lessons', 3000));
  if d->>'held_on' <> '' and d->>'went_well' = '' and d->>'improve' = '' and d->>'lessons' = '' then raise exception 'CLOSEOUT_DEBRIEF: record what the Hot Debrief found' using errcode = 'P0001'; end if;
  update public.commission_closeouts x set handover = h, feedback_requested_on = nullif(_data->>'feedback_requested_on', '')::date, feedback_note = public.pc_text(_data, 'feedback_note', 1000),
    testimonial = coalesce(_data->>'testimonial', 'not_asked'), testimonial_note = public.pc_text(_data, 'testimonial_note', 1000), debrief = d, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.project_id = _project;
  return k.version + 1;
end $$;
-- Closing the commercial position is a director's commercial decision.
create function public.close_commercial(_tenant uuid, _project uuid, _expected_version integer, _note text, _confirmed boolean) returns integer language plpgsql security definer set search_path = public as $$
declare k public.commission_closeouts;
begin
  perform public.bd_guard(_tenant);
  if _confirmed is not true then raise exception 'COMMISSION_CONFIRM: confirm the final hours, fee and invoicing position have been checked' using errcode = 'P0001'; end if;
  k := public.closeout_guard(_tenant, _project, _expected_version);
  if char_length(btrim(coalesce(_note, ''))) < 5 then raise exception 'COMMISSION_REASON: summarise the closing commercial position' using errcode = 'P0001'; end if;
  update public.commission_closeouts x set commercial_closed_at = now(), commercial_closed_by = auth.uid(), commercial_note = left(btrim(_note), 1000), version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.project_id = _project;
  return k.version + 1;
end $$;
create function public.save_closeout_action(_tenant uuid, _project uuid, _text text, _owner uuid, _due date) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.closeout_guard(_tenant, _project, (select coalesce((select x.version from public.commission_closeouts x where x.project_id = _project), 1)));
  if not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _owner and e.active) then raise exception 'COMMISSION_INPUT: every action needs an active person as owner' using errcode = 'P0001'; end if;
  insert into public.commission_actions (tenant_id, project_id, text, owner_employee_id, due_on, created_by) values (_tenant, _project, btrim(coalesce(_text, '')), _owner, _due, auth.uid()) returning id into v_id;
  return v_id;
end $$;
-- The owner, an Owner/Admin or the project's manager marks an action done.
create function public.set_closeout_action_done(_tenant uuid, _action uuid, _done boolean) returns void language plpgsql security definer set search_path = public as $$
declare a public.commission_actions;
begin
  select * into a from public.commission_actions x where x.tenant_id = _tenant and x.id = _action for update;
  if not found or not coalesce(public.can_view_project(_tenant, a.project_id), false) then raise exception 'NOT_AUTHORISED: you are not assigned to that project' using errcode = 'P0001'; end if;
  if not coalesce(public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, a.project_id) or a.owner_employee_id = public.current_employee_id(_tenant), false) then
    raise exception 'NOT_AUTHORISED: only its owner or the project''s manager closes an action' using errcode = 'P0001';
  end if;
  update public.commission_actions x set done_at = case when _done then now() end, done_by = case when _done then auth.uid() end where x.id = _action;
end $$;
-- The frozen benchmark holds fee figures, so it is read through this and only by directors with commercial access.
create function public.commission_benchmark_read(_tenant uuid, _project uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k public.commission_closeouts;
begin
  perform public.bd_guard(_tenant);
  select * into k from public.commission_closeouts x where x.tenant_id = _tenant and x.project_id = _project;
  return jsonb_build_object('frozen', k.benchmark, 'live', public.commission_benchmark(_tenant, (select o.id from public.opportunities o where o.tenant_id = _tenant and o.project_id = _project limit 1), _project));
end $$;
-- The frozen benchmark is not a column non-directors may read.
revoke select on public.commission_closeouts from authenticated;
grant select (project_id, tenant_id, handover, feedback_requested_on, feedback_note, testimonial, testimonial_note, debrief, commercial_closed_at, commercial_note, archived_at, updated_at, version) on public.commission_closeouts to authenticated;

revoke all on function public.commission_facts(uuid, uuid, uuid, uuid), public.commission_find(uuid, uuid, uuid), public.commission_ensure(uuid, uuid, uuid), public.commission_checks_missing(uuid, uuid, text),
  public.commission_guard(uuid, public.commissions, integer), public.commission_benchmark(uuid, uuid, uuid), public.closeout_guard(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.commission_state(uuid, uuid, uuid), public.commission_update(uuid, uuid, uuid, integer, text, uuid, date, text), public.commission_tick(uuid, uuid, uuid, text, boolean),
  public.commission_hold(uuid, uuid, uuid, integer, boolean, text), public.commission_link_onboarding(uuid, uuid, uuid, integer), public.commission_advance(uuid, uuid, uuid, text, integer, text, text),
  public.issue_launch_pack(uuid, uuid, jsonb, integer), public.acknowledge_launch_pack(uuid, uuid), public.review_programme(uuid, uuid, integer, jsonb, boolean, text), public.save_closeout(uuid, uuid, integer, jsonb),
  public.close_commercial(uuid, uuid, integer, text, boolean), public.save_closeout_action(uuid, uuid, text, uuid, date), public.set_closeout_action_done(uuid, uuid, boolean), public.commission_benchmark_read(uuid, uuid) from public, anon;
grant execute on function public.commission_state(uuid, uuid, uuid), public.commission_update(uuid, uuid, uuid, integer, text, uuid, date, text), public.commission_tick(uuid, uuid, uuid, text, boolean),
  public.commission_hold(uuid, uuid, uuid, integer, boolean, text), public.commission_link_onboarding(uuid, uuid, uuid, integer), public.commission_advance(uuid, uuid, uuid, text, integer, text, text),
  public.issue_launch_pack(uuid, uuid, jsonb, integer), public.acknowledge_launch_pack(uuid, uuid), public.review_programme(uuid, uuid, integer, jsonb, boolean, text), public.save_closeout(uuid, uuid, integer, jsonb),
  public.close_commercial(uuid, uuid, integer, text, boolean), public.save_closeout_action(uuid, uuid, text, uuid, date), public.set_closeout_action_done(uuid, uuid, boolean), public.commission_benchmark_read(uuid, uuid) to authenticated, service_role;
