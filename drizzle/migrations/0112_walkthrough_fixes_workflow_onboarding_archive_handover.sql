-- Walkthrough fixes PWR01-PWR09 (23/12/2026). Additive only: no issued proposal copy, stored agreement version, reference or number is changed.

-- PWR01: each stage has one default next action. Moving a commission replaces the action left over from the stage before.
create or replace function public.commission_default_action(_stage text) returns text language sql immutable set search_path to 'public' as $fn112$
  select case _stage
    when 'enquiry' then 'Qualify the enquiry and confirm its official reference'
    when 'onboarding' then 'Send the client onboarding form and approve it when it is returned'
    when 'proposal' then 'Prepare the proposal, make the final copy and approve it internally'
    when 'appointment' then 'Obtain the signed copy and the purchase order, then confirm the appointment'
    when 'mobilisation' then 'Allocate the team, issue the launch pack and make the project live'
    when 'delivery' then 'Deliver the agreed scope and keep programmes and variations up to date'
    when 'closeout' then 'Hand over, hold the Hot Debrief and close the commercial position'
    else '' end
$fn112$;

-- PWR03: an onboarding form sent from one enquiry remembers that enquiry.
alter table public.client_onboardings add column if not exists for_opportunity_id uuid;
alter table public.client_onboardings add constraint client_onboardings_tenant_id_for_opportunity_id_fkey foreign key (tenant_id, for_opportunity_id) references public.opportunities (tenant_id, id);
create index if not exists client_onboardings_for_opportunity_idx on public.client_onboardings (tenant_id, for_opportunity_id) where for_opportunity_id is not null;

CREATE OR REPLACE FUNCTION public.commission_advance(_tenant uuid, _opportunity uuid, _project uuid, _to text, _expected_version integer, _reason text, _exception text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn112$
declare c public.commissions; pre public.commissions; f jsonb; v_from integer; v_to integer := public.workflow_stage_no(_to); v_missing text[]; v_checks text[]; v_hard text[]; v_soft text[];
  v_owner uuid; v_reason text := left(btrim(coalesce(_reason, '')), 1000); v_exc text := left(btrim(coalesce(_exception, '')), 1000);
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
      if array_length(v_checks, 1) > 0 then raise exception 'COMMISSION_LOCKED: %', array_to_string(v_checks, ', ') using errcode = 'P0001'; end if;
    else
      if v_exc <> '' then raise exception 'COMMISSION_INPUT: no exception is needed here' using errcode = 'P0001'; end if;
      if array_length(v_checks, 1) > 0 then raise exception 'COMMISSION_LOCKED: %', array_to_string(v_checks, ', ') using errcode = 'P0001'; end if;
    end if;
    if _to = 'archive' then
      -- The archive shows at once on the project itself, so the register, its filters and the project page all agree.
      update public.projects p set status = 'archived' where p.tenant_id = _tenant and p.id = c.project_id and p.status <> 'archived';
      update public.commission_closeouts k set benchmark = public.commission_benchmark(_tenant, c.opportunity_id, c.project_id), archived_at = now(), version = k.version + 1 where k.tenant_id = _tenant and k.project_id = c.project_id;
    end if;
  end if;
  -- The action left over from the stage before is replaced by the new stage's own default, so a stale action never follows a commission around.
  -- What it replaced is kept in the history. From mobilisation on the project's manager owns it; before that the enquiry's responsible person.
  select case when v_to >= 5 then coalesce((select p.project_manager_id from public.projects p where p.tenant_id = _tenant and p.id = c.project_id), c.action_owner_id)
    else coalesce(c.action_owner_id, (select o.owner_employee_id from public.opportunities o where o.tenant_id = _tenant and o.id = c.opportunity_id)) end into v_owner;
  if v_owner is not null and not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = v_owner and e.active) then v_owner := null; end if;
  update public.commissions x set action = public.commission_default_action(_to), evidence = '', action_owner_id = case when _to = 'archive' then null else v_owner end,
    action_due = case when _to = 'archive' then null else public.tenant_today(_tenant) + 7 end,
    stage = _to, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.id = c.id;
  insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, detail, actor_id)
  values (_tenant, c.id, case when v_to < v_from then 'back' when v_exc <> '' then 'exception' else 'advance' end, c.stage, _to, case when v_exc <> '' then v_exc else v_reason end,
    case when v_exc <> '' then jsonb_build_object('waived', to_jsonb(v_soft || v_checks)) else '{}'::jsonb end
      || case when c.action <> '' then jsonb_build_object('replaced_action', c.action, 'replaced_owner', c.action_owner_id, 'replaced_due', c.action_due) else '{}'::jsonb end, auth.uid());
  return jsonb_build_object('stage', _to, 'version', c.version + 1);
end $fn112$;

CREATE OR REPLACE FUNCTION public.approve_client_onboarding(_tenant uuid, _onboarding uuid, _expected_version integer, _decision jsonb, _confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn112$
declare r public.client_onboardings; s jsonb; e jsonb; p jsonb; k jsonb; d jsonb := coalesce(_decision, '{}'::jsonb);
  v_client uuid; v_created boolean := false; v_name text; v_profile jsonb := '{}'::jsonb; v_key text; v_val text; v_fields text[] := '{}'; v_applied text[] := '{}';
  v_primary jsonb; v_contact uuid; v_primary_contact uuid; v_added integer := 0; v_existing integer := 0; v_roles text[]; v_position text; v_email text;
  v_opp uuid; v_title text; v_scope text; v_ds date; v_de date; v_verified boolean; v_active boolean; v_trading text; v_number uuid; v_ref text; v_link uuid; cm public.commissions;
begin
  perform public.bd_guard(_tenant);
  if _confirmed is not true then raise exception 'ONBOARD_CONFIRM: confirm that you have reviewed this form' using errcode = 'P0001'; end if;
  if jsonb_typeof(d) <> 'object' then raise exception 'ONBOARD_INPUT: the approval details are missing' using errcode = 'P0001'; end if;
  select * into r from public.client_onboardings o where o.tenant_id = _tenant and o.id = _onboarding for update;
  if not found then raise exception 'ONBOARD_NOT_FOUND: that onboarding no longer exists' using errcode = 'P0001'; end if;
  if r.status = 'approved' then raise exception 'ONBOARD_DONE: this form has already been approved' using errcode = 'P0001'; end if;
  if _expected_version is null or r.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if r.status <> 'submitted' or r.submission is null then raise exception 'ONBOARD_STATE: only a submitted form can be approved' using errcode = 'P0001'; end if;
  if public.onboarding_problem(r.kind, r.submission) is not null then raise exception 'ONBOARD_INPUT: the submitted form is incomplete; send it back for correction' using errcode = 'P0001'; end if;
  s := r.submission; e := s->'entity'; p := coalesce(s->'project', '{}'::jsonb);
  perform pg_advisory_xact_lock(hashtextextended('onboarding:' || _tenant::text, 0));
  select x into v_primary from jsonb_array_elements(s->'contacts') x where x->'roles' ? 'primary' limit 1;
  v_trading := case when (e->'trading_same') = 'true'::jsonb then btrim(coalesce(e->>'registered_address', '')) else btrim(coalesce(e->>'trading_address', '')) end;
  for v_key, v_val in select * from (values ('legal_name', btrim(coalesce(e->>'invoiced_name', ''))), ('registration_number', btrim(coalesce(e->>'company_number', ''))),
      ('registered_address', btrim(coalesce(e->>'registered_address', ''))), ('correspondence_address', v_trading), ('website', btrim(coalesce(e->>'website', ''))),
      ('vat_number', btrim(coalesce(e->>'vat_number', '')))) as t(a, b) loop
    if v_val <> '' then v_profile := v_profile || jsonb_build_object(v_key, v_val); end if;
  end loop;
  begin
    v_client := coalesce(r.client_id, nullif(d->>'client_id', '')::uuid);
  exception when data_exception then raise exception 'ONBOARD_INPUT: that client selection is not valid' using errcode = 'P0001';
  end;
  if v_client is null then
    v_name := btrim(coalesce(nullif(btrim(coalesce(d->>'client_name', '')), ''), e->>'invoiced_name'));
    if char_length(v_name) not between 1 and 200 then raise exception 'ONBOARD_INPUT: the client name must be 1 to 200 characters' using errcode = 'P0001'; end if;
    if exists (select 1 from public.clients c where c.tenant_id = _tenant and lower(c.name) = lower(v_name)) then
      raise exception 'ONBOARD_DUPLICATE_NAME: a client with this name already exists; link this form to that client instead' using errcode = 'P0001';
    end if;
    if (d->'accept_duplicates') is distinct from 'true'::jsonb and jsonb_array_length(public.client_onboarding_matches(_tenant, _onboarding)) > 0 then
      raise exception 'ONBOARD_DUPLICATE: an existing client looks like this company; link to it, or confirm that this is a different company' using errcode = 'P0001';
    end if;
    insert into public.clients (tenant_id, name, contact_name, contact_email, active, profile)
    values (_tenant, v_name, btrim(v_primary->>'name'), lower(btrim(v_primary->>'email')), true, v_profile || jsonb_build_object('relationship_status', 'prospect'))
    returning id into v_client;
    v_created := true;
  else
    select c.verified_at is not null, c.active into v_verified, v_active from public.clients c where c.tenant_id = _tenant and c.id = v_client for update;
    if not found then raise exception 'ONBOARD_CLIENT: choose a client of this business' using errcode = 'P0001'; end if;
    if jsonb_typeof(d->'apply_fields') = 'array' then
      select coalesce(array_agg(x), '{}') into v_fields from jsonb_array_elements_text(d->'apply_fields') x;
    end if;
    foreach v_key in array v_fields loop
      if not (v_profile ? v_key) then raise exception 'ONBOARD_INPUT: that detail was not on the submitted form' using errcode = 'P0001'; end if;
      v_applied := v_applied || v_key;
    end loop;
    if cardinality(v_applied) > 0 then
      if v_verified then raise exception 'ONBOARD_VERIFIED: this client''s details are verified and only change through a reviewed change on the client''s profile' using errcode = 'P0001'; end if;
      update public.clients c set profile = c.profile || (select jsonb_object_agg(q.key, q.value) from jsonb_each(v_profile) q where q.key = any (v_applied))
      where c.tenant_id = _tenant and c.id = v_client;
    end if;
  end if;
  for k in select * from jsonb_array_elements(s->'contacts') loop
    v_email := lower(btrim(k->>'email'));
    select c.id into v_contact from public.client_contacts c where c.tenant_id = _tenant and c.client_id = v_client and lower(c.email) = v_email order by c.active desc, c.created_at limit 1;
    if found then
      v_existing := v_existing + 1;
    else
      select coalesce(array_agg(distinct m.r), '{}') into v_roles from (
        select case x when 'primary' then 'project' when 'commercial' then 'commercial' when 'timesheet_approver' then 'timesheet_approver' when 'invoice_approver' then 'invoice_approver'
          when 'accounts' then 'accounts_payable' when 'payment_escalation' then 'payment_escalation' end as r from jsonb_array_elements_text(k->'roles') x) m where m.r is not null;
      v_position := left(btrim(coalesce(k->>'role', '')) || case when k->'roles' ? 'signer' then case when btrim(coalesce(k->>'role', '')) = '' then 'Authorised signatory' else ' (authorised signatory)' end else '' end, 200);
      insert into public.client_contacts (tenant_id, client_id, name, position, email, telephone, division, roles, active)
      values (_tenant, v_client, btrim(k->>'name'), v_position, v_email, left(btrim(coalesce(k->>'phone', '')), 60), '', v_roles, true) returning id into v_contact;
      v_added := v_added + 1;
    end if;
    if v_primary_contact is null and k->'roles' ? 'primary' then v_primary_contact := v_contact; end if;
  end loop;
  -- A form sent from one enquiry belongs to that enquiry: it is linked back to it and never creates a second enquiry or reference.
  begin
    v_link := coalesce(r.for_opportunity_id, nullif(d->>'link_opportunity_id', '')::uuid);
  exception when data_exception then raise exception 'ONBOARD_INPUT: that enquiry selection is not valid' using errcode = 'P0001';
  end;
  if v_link is not null then
    if not exists (select 1 from public.opportunities x where x.tenant_id = _tenant and x.id = v_link and x.client_id = v_client) then
      raise exception 'ONBOARD_ENQUIRY: that enquiry belongs to a different client; link the form to the client it was sent for' using errcode = 'P0001';
    end if;
    cm := public.commission_ensure(_tenant, v_link, null);
    if cm.stage = 'archive' then raise exception 'COMMISSION_ARCHIVED: an archived commission is read-only' using errcode = 'P0001'; end if;
    if cm.onboarding_id is not null and cm.onboarding_id <> _onboarding then raise exception 'ONBOARD_ENQUIRY: that enquiry already has an approved onboarding form' using errcode = 'P0001'; end if;
    v_opp := v_link;
  end if;
  if v_link is null and r.kind <> 'update' and (d->'create_opportunity') = 'true'::jsonb then
    if not v_created and not v_active then raise exception 'OPP_CLIENT: choose an active client of this business' using errcode = 'P0001'; end if;
    v_title := btrim(coalesce(nullif(btrim(coalesce(d->>'opportunity_title', '')), ''), p->>'name'));
    if char_length(v_title) not between 1 and 200 then raise exception 'OPP_TEXT: a title is needed (up to 200 characters)' using errcode = 'P0001'; end if;
    -- A client that already has an open enquiry gets a second one only when the person says this is new work.
    if (d->'accept_duplicate_enquiry') is distinct from 'true'::jsonb and exists (select 1 from public.opportunities x where x.tenant_id = _tenant and x.client_id = v_client
        and x.stage in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation')) then
      raise exception 'ONBOARD_ENQUIRY_EXISTS: this client already has an open enquiry; link the form to it, or confirm that this is new work' using errcode = 'P0001';
    end if;
    v_scope := left(concat_ws(E'\n\n', nullif(btrim(coalesce(p->>'scope_request', '')), ''), nullif(btrim(coalesce(p->>'description', '')), ''),
      'Deliverables: ' || nullif(btrim(coalesce(p->>'deliverables', '')), ''), 'Location: ' || nullif(btrim(concat_ws(' ', p->>'location', p->>'postcode')), '')), 2000);
    v_ds := case when (p->'start_tbc') = 'true'::jsonb then null else public.onboarding_date(p->>'start_date') end;
    v_de := case when (p->'finish_tbc') = 'true'::jsonb then null else public.onboarding_date(p->>'finish_date') end;
    if v_ds is not null and v_de is not null and v_de < v_ds then v_de := null; end if;
    insert into public.opportunities (tenant_id, request_id, client_id, contact_id, title, scope, stage, submission_deadline, delivery_start, delivery_end, created_by, updated_by)
    values (_tenant, r.id, v_client, v_primary_contact, v_title, coalesce(v_scope, ''), 'enquiry', public.onboarding_date(p->>'tender_deadline'), v_ds, v_de, auth.uid(), auth.uid())
    returning id into v_opp;
    insert into public.opportunity_events (tenant_id, opportunity_id, action, to_stage, changed_by) values (_tenant, v_opp, 'created', 'enquiry', auth.uid());
    if exists (select 1 from public.project_numbering_settings x where x.tenant_id = _tenant) then
      begin
        v_number := nullif(d->>'number_id', '')::uuid;
      exception when data_exception then raise exception 'ONBOARD_INPUT: that reference selection is not valid' using errcode = 'P0001';
      end;
      v_ref := public.reserve_opportunity_number(_tenant, v_opp, nullif(d->>'sector', ''), nullif(d->>'service', ''), 1, v_number);
    end if;
  end if;
  update public.client_onboardings o set status = 'approved', token_hash = null, result_client_id = v_client, result_opportunity_id = v_opp, approved_at = now(), approved_by = auth.uid(),
    result = jsonb_build_object('client_created', v_created, 'contacts_added', v_added, 'contacts_existing', v_existing, 'fields_applied', to_jsonb(v_applied), 'submission_no', r.submission_no),
    version = o.version + 1, updated_at = now() where o.tenant_id = _tenant and o.id = _onboarding;
  if v_link is not null then
    update public.commissions x set onboarding_id = _onboarding, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.id = cm.id and x.onboarding_id is null;
    if found then
      insert into public.commission_events (tenant_id, commission_id, action, from_stage, to_stage, reason, detail, actor_id)
      values (_tenant, cm.id, 'registration', cm.stage, cm.stage, 'Onboarding form linked when it was approved', jsonb_build_object('onboarding_id', _onboarding), auth.uid());
    end if;
  end if;
  insert into public.client_onboarding_events (tenant_id, onboarding_id, action, detail, actor_id)
  values (_tenant, _onboarding, 'approved', jsonb_build_object('client_id', v_client, 'client_created', v_created, 'opportunity_id', v_opp, 'contacts_added', v_added,
    'contacts_existing', v_existing, 'fields_applied', to_jsonb(v_applied), 'submission_no', r.submission_no), auth.uid());
  return jsonb_build_object('linked', v_link is not null, 'client_id', v_client, 'client_created', v_created, 'opportunity_id', v_opp, 'reference', v_ref, 'contacts_added', v_added, 'contacts_existing', v_existing, 'fields_applied', to_jsonb(v_applied));
end $fn112$;

-- PWR05: once a commission is archived its project and set-up are read-only on every path. History and downloads only read, so they are unaffected.
create or replace function public.refuse_archived_commission() returns trigger language plpgsql security definer set search_path to 'public' as $fn112$
declare j jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end; v_project uuid;
begin
  v_project := (case when tg_table_name = 'projects' then j->>'id' else j->>'project_id' end)::uuid;
  if v_project is not null and exists (select 1 from public.commissions c where c.project_id = v_project and c.stage = 'archive')
     and exists (select 1 from public.projects p where p.id = v_project) then
    raise exception 'COMMISSION_ARCHIVED: this commission is archived and read-only' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $fn112$;
create trigger zz_archived_commission before update on public.projects for each row execute function public.refuse_archived_commission();
create trigger zz_archived_commission before insert or update or delete on public.project_key_dates for each row execute function public.refuse_archived_commission();
create trigger zz_archived_commission before insert or update or delete on public.project_team for each row execute function public.refuse_archived_commission();
create trigger zz_archived_commission before insert or update or delete on public.project_organisations for each row execute function public.refuse_archived_commission();
create trigger zz_archived_commission before insert or update or delete on public.project_modules for each row execute function public.refuse_archived_commission();
create trigger zz_archived_commission before insert or update on public.project_records for each row execute function public.refuse_archived_commission();
create trigger zz_archived_commission before insert or update on public.project_files for each row execute function public.refuse_archived_commission();

-- PWR01: one read of every workflow the person may see, for the register, its filters and each person's own actions.
-- People who are not directors get only projects they are assigned to, and nothing from before the project existed.
create or replace function public.commission_overview(_tenant uuid) returns jsonb language sql stable security definer set search_path to 'public' as $fn112$
  select coalesce(jsonb_agg(jsonb_build_object('opportunity_id', case when b.bd then c.opportunity_id end, 'project_id', c.project_id, 'stage', c.stage, 'on_hold', c.on_hold,
      'action', case when b.bd or public.workflow_stage_no(c.stage) >= 5 then c.action else '' end,
      'owner_id', case when b.bd or public.workflow_stage_no(c.stage) >= 5 then c.action_owner_id end,
      'due', case when b.bd or public.workflow_stage_no(c.stage) >= 5 then c.action_due end) order by c.created_at, c.id), '[]'::jsonb)
  from public.commissions c cross join (select coalesce(public.bd_access(_tenant), false) as bd) b
  where c.tenant_id = _tenant and (b.bd or (c.project_id is not null and coalesce(public.can_view_project(_tenant, c.project_id), false)))
$fn112$;

-- PWR03: start onboarding from one enquiry. The form is tied to that enquiry and its client; a second live form for the same enquiry is refused.
create or replace function public.create_enquiry_onboarding(_tenant uuid, _opportunity uuid, _name text, _company text, _email text, _days integer) returns jsonb
language plpgsql security definer set search_path to 'public' as $fn112$
declare o public.opportunities; cm public.commissions; v jsonb;
begin
  perform public.bd_guard(_tenant);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that enquiry no longer exists' using errcode = 'P0001'; end if;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'ONBOARD_ENQUIRY: this enquiry is closed' using errcode = 'P0001'; end if;
  cm := public.commission_find(_tenant, _opportunity, null);
  if cm.onboarding_id is not null then raise exception 'ONBOARD_ENQUIRY: this enquiry already has an approved onboarding form' using errcode = 'P0001'; end if;
  if exists (select 1 from public.client_onboardings b where b.tenant_id = _tenant and b.for_opportunity_id = _opportunity and b.status in ('invited', 'submitted', 'corrections')) then
    raise exception 'ONBOARD_ENQUIRY_OPEN: an onboarding form is already out for this enquiry; make a new link for that one instead' using errcode = 'P0001';
  end if;
  v := public.create_client_onboarding(_tenant, 'commission', o.client_id, _name, _company, _email, _days);
  update public.client_onboardings b set for_opportunity_id = _opportunity where b.tenant_id = _tenant and b.id = (v->>'id')::uuid;
  return v;
end $fn112$;

-- PWR04: everything finalise_proposal checks before it needs the stored PDF, so a refusal is known before any file is made or stored.
create or replace function public.proposal_final_check(_tenant uuid, _opportunity uuid, _expected_version integer) returns boolean
language plpgsql stable security definer set search_path to 'public' as $fn112$
declare o public.opportunities; d public.opportunity_proposals; v_problems text[];
begin
  perform public.bd_guard(_tenant);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'PROPOSAL_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  select * into d from public.opportunity_proposals p where p.tenant_id = _tenant and p.opportunity_id = _opportunity;
  if not found then raise exception 'PROPOSAL_NOT_FOUND: save the draft first' using errcode = 'P0001'; end if;
  if _expected_version is null or d.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if o.reference is null and exists (select 1 from public.project_numbering_settings s where s.tenant_id = _tenant) then
    raise exception 'PROPOSAL_NEEDS_REFERENCE: reserve the project number for this opportunity first' using errcode = 'P0001';
  end if;
  perform public.proposal_stage_guard(_tenant, _opportunity);
  if d.content->'commission' is null then raise exception 'PROPOSAL_SCHEDULE: this draft was written before the fee schedule; open it, check the schedule it is converted to and save it first' using errcode = 'P0001'; end if;
  v_problems := public.proposal_problems(d.content);
  if array_length(v_problems, 1) > 0 then raise exception 'PROPOSAL_INCOMPLETE: %', array_to_string(v_problems, ', ') using errcode = 'P0001'; end if;
  if d.content #> '{commission,agreement}' is not null and not exists (select 1 from public.commission_terms ct where ct.tenant_id = _tenant
      and ct.version = (d.content #>> '{commission,agreement,version}')::integer and ct.clauses = d.content #> '{commission,agreement,clauses}' and ct.numbering_reviewed_at is not null) then
    raise exception 'PROPOSAL_TERMS_REVIEW: a director has not yet confirmed the clause numbering of this agreement text' using errcode = 'P0001';
  end if;
  if d.content #> '{commission,agreement}' is not null and (d.content #>> '{commission,agreement,version}')::integer
      <> (select max(ct.version) from public.commission_terms ct where ct.tenant_id = _tenant) then
    raise exception 'PROPOSAL_TERMS_SUPERSEDED: a newer version of the agreement text has been saved; take it into this draft first' using errcode = 'P0001';
  end if;
  return true;
end $fn112$;

-- PWR04: a PDF that was stored but never became a final copy can be removed by the person who stored it. A registered final copy can never be removed.
create policy "Commercial users remove their own unregistered proposal PDFs" on storage.objects for delete to authenticated
  using (bucket_id = 'proposals' and public.proposal_object_ok(name) and owner_id = (auth.uid())::text
    and not exists (select 1 from public.opportunity_proposal_revisions r where r.storage_path = name));

-- PWR06: the accepted scope, deliverables, hours and dates for the launch pack, from the signed (or, failing that, issued or approved) final copy. Never a fee or a rate.
create or replace function public.commission_launch_prefill(_tenant uuid, _project uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $fn112$
declare v_opp uuid; s jsonb; m jsonb;
begin
  if not coalesce(public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, _project), false) then raise exception 'NOT_AUTHORISED: the launch pack is prepared by an Owner/Admin or the project''s manager' using errcode = 'P0001'; end if;
  select o.id into v_opp from public.opportunities o where o.tenant_id = _tenant and o.project_id = _project order by o.created_at limit 1;
  if v_opp is null then return '{}'::jsonb; end if;
  select r.snapshot into s from public.proposal_signings g join public.opportunity_proposal_revisions r on r.tenant_id = g.tenant_id and r.id = g.revision_id
  where g.tenant_id = _tenant and g.opportunity_id = v_opp and g.status in ('signed', 'issued', 'approved') and not coalesce(g.demo, false)
  order by case g.status when 'signed' then 0 when 'issued' then 1 else 2 end, g.created_at desc limit 1;
  m := s #> '{content,commission}';
  if m is null then return '{}'::jsonb; end if;
  return jsonb_build_object('revision', s->>'revision',
    'scope', left(concat_ws(E'\n\n', nullif(btrim(coalesce(s #>> '{content,scope}', '')), ''),
      (select string_agg(concat_ws(': ', nullif(btrim(concat_ws(' – ', nullif(x.value->>'label', ''), nullif(x.value->>'title', ''))), ''), btrim(x.value->>'scope')), E'\n' order by x.ord)
        from jsonb_array_elements(coalesce(m->'stages', '[]'::jsonb)) with ordinality as x(value, ord) where btrim(coalesce(x.value->>'scope', '')) <> '')), 6000),
    'deliverables', left(coalesce((select string_agg(concat_ws(': ', nullif(x.value->>'label', ''), btrim(x.value->>'deliverable')), E'\n' order by x.ord)
        from jsonb_array_elements(coalesce(m->'stages', '[]'::jsonb)) with ordinality as x(value, ord) where btrim(coalesce(x.value->>'deliverable', '')) <> ''), ''), 4000),
    'budget_qty', (m->>'total_qty')::integer, 'start', coalesce(m #>> '{dates,commencement}', ''), 'finish', coalesce(m #>> '{dates,completion}', ''));
end $fn112$;

-- PWR08: one programme, type and revision is registered once, so a new revision can never take the place of an earlier one.
create or replace function public.guard_programme_duplicate() returns trigger language plpgsql security definer set search_path to 'public' as $fn112$
begin
  if new.module_id <> 'programmes' or coalesce(new.fields->>'kind', '') = '' or btrim(coalesce(new.fields->>'programme_id', '')) = '' or btrim(coalesce(new.fields->>'revision', '')) = '' then return new; end if;
  if tg_op = 'UPDATE' and (new.fields->>'kind') is not distinct from (old.fields->>'kind') and (new.fields->>'programme_id') is not distinct from (old.fields->>'programme_id')
     and (new.fields->>'revision') is not distinct from (old.fields->>'revision') then return new; end if;
  if exists (select 1 from public.project_records x where x.tenant_id = new.tenant_id and x.project_id = new.project_id and x.module_id = 'programmes' and x.id <> new.id
      and x.fields->>'kind' = new.fields->>'kind' and lower(btrim(coalesce(x.fields->>'programme_id', ''))) = lower(btrim(new.fields->>'programme_id'))
      and lower(btrim(coalesce(x.fields->>'revision', ''))) = lower(btrim(new.fields->>'revision'))) then
    raise exception 'PROGRAMME_DUPLICATE: this programme already has that revision; give the new revision its own letter' using errcode = 'P0001';
  end if;
  return new;
end $fn112$;
create trigger guard_programme_duplicate before insert or update on public.project_records for each row execute function public.guard_programme_duplicate();

-- PWR09: a client handover link. A person makes it from the close-out; it lists only the exact file versions ticked for handover, expires, can be withdrawn,
-- and takes the client's feedback and testimonial consent once. Nothing is sent by the system and only the fingerprint of the link is kept.
create table public.commission_handovers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  project_id uuid not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  files jsonb not null,
  recipient_name text not null,
  ask_feedback boolean not null default true,
  status text not null default 'open' check (status in ('open', 'revoked')),
  opened_at timestamptz,
  downloads integer not null default 0,
  feedback jsonb,
  answered_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id) on delete cascade
);
create index commission_handovers_project_idx on public.commission_handovers (tenant_id, project_id, created_at desc);
alter table public.commission_handovers enable row level security;
revoke all on public.commission_handovers from anon, authenticated;
grant select (id, tenant_id, project_id, expires_at, files, recipient_name, ask_feedback, status, opened_at, downloads, feedback, answered_at, revoked_at, revoke_reason, created_at, created_by) on public.commission_handovers to authenticated;
grant all on public.commission_handovers to service_role;
create policy "Owner/Admins and project managers read handover links" on public.commission_handovers for select to authenticated
  using (coalesce(public.is_tenant_admin(tenant_id) or public.can_manage_project(tenant_id, project_id), false));

create or replace function public.create_commission_handover(_tenant uuid, _project uuid, _name text, _days integer, _ask_feedback boolean, _confirmed boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $fn112$
declare k public.commission_closeouts; v_files jsonb; v_id uuid := gen_random_uuid(); v_token text; v_expires timestamptz; v_name text := btrim(coalesce(_name, ''));
begin
  if not coalesce(public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, _project), false) then raise exception 'NOT_AUTHORISED: handover is managed by an Owner/Admin or the project''s manager' using errcode = 'P0001'; end if;
  if _confirmed is not true then raise exception 'HANDOVER_CONFIRM: confirm that these are the files the client should receive' using errcode = 'P0001'; end if;
  if _days is null or _days < 1 or _days > 30 then raise exception 'HANDOVER_DAYS: a handover link lasts between 1 and 30 days' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 2 and 120 then raise exception 'HANDOVER_NAME: enter who the link is for' using errcode = 'P0001'; end if;
  select * into k from public.commission_closeouts x where x.tenant_id = _tenant and x.project_id = _project for update;
  if not found or jsonb_array_length(coalesce(k.handover, '[]'::jsonb)) = 0 then raise exception 'HANDOVER_EMPTY: tick the handover files and save the close-out first' using errcode = 'P0001'; end if;
  -- Exactly the saved selection, by version. A file that is no longer stored on this project stops the link being made.
  select jsonb_agg(jsonb_build_object('file_id', pf.id, 'version_no', fv.version_no, 'title', pf.title, 'file_name', fv.file_name) order by h.ord)
    into v_files from jsonb_array_elements(k.handover) with ordinality as h(value, ord)
    left join public.project_files pf on pf.tenant_id = _tenant and pf.project_id = _project and pf.id::text = h.value->>'file_id'
    left join public.project_file_versions fv on fv.file_id = pf.id and fv.version_no::text = h.value->>'version_no';
  if v_files is null or exists (select 1 from jsonb_array_elements(v_files) e where e->>'file_id' is null or e->>'version_no' is null) then
    raise exception 'CLOSEOUT_FILE: a selected file is not stored on this project' using errcode = 'P0001';
  end if;
  update public.commission_handovers h set status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'Replaced by a newer link'
    where h.tenant_id = _tenant and h.project_id = _project and h.status = 'open';
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => _days);
  insert into public.commission_handovers (id, tenant_id, project_id, token_hash, expires_at, files, recipient_name, ask_feedback, created_by)
  values (v_id, _tenant, _project, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_expires, v_files, v_name, coalesce(_ask_feedback, true), auth.uid());
  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end $fn112$;

create or replace function public.revoke_commission_handover(_tenant uuid, _handover uuid, _reason text) returns void language plpgsql security definer set search_path to 'public' as $fn112$
declare h public.commission_handovers; v_reason text := left(btrim(coalesce(_reason, '')), 500);
begin
  select * into h from public.commission_handovers x where x.tenant_id = _tenant and x.id = _handover for update;
  if not found then raise exception 'HANDOVER_NOT_FOUND: that link no longer exists' using errcode = 'P0001'; end if;
  if not coalesce(public.is_tenant_admin(_tenant) or public.can_manage_project(_tenant, h.project_id), false) then raise exception 'NOT_AUTHORISED: handover is managed by an Owner/Admin or the project''s manager' using errcode = 'P0001'; end if;
  if char_length(v_reason) < 3 then raise exception 'HANDOVER_REASON: say why the link is being withdrawn' using errcode = 'P0001'; end if;
  if h.status = 'revoked' then return; end if;
  update public.commission_handovers x set status = 'revoked', revoked_at = now(), revoked_by = auth.uid(), revoke_reason = v_reason where x.tenant_id = _tenant and x.id = _handover;
end $fn112$;

-- The client's side. Called only by the server with the link's token; never says why a link does not work.
create or replace function public.commission_handover_open(_token text) returns jsonb language plpgsql security definer set search_path to 'public' as $fn112$
declare h public.commission_handovers; v_ref text; v_name text; v_business text;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('state', 'unavailable'); end if;
  select * into h from public.commission_handovers x where x.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex');
  if not found or h.status <> 'open' or h.expires_at <= now() then return jsonb_build_object('state', 'unavailable'); end if;
  update public.commission_handovers x set opened_at = coalesce(x.opened_at, now()) where x.id = h.id;
  select p.reference, p.name into v_ref, v_name from public.projects p where p.tenant_id = h.tenant_id and p.id = h.project_id;
  select coalesce(nullif(t.display_name, ''), t.business_name) into v_business from public.tenants t where t.id = h.tenant_id;
  return jsonb_build_object('state', 'open', 'business', v_business, 'project_reference', v_ref, 'project_name', v_name, 'recipient', h.recipient_name, 'expires_at', h.expires_at,
    'ask_feedback', h.ask_feedback, 'answered', h.answered_at is not null,
    'files', (select coalesce(jsonb_agg(jsonb_build_object('title', e.value->>'title', 'file_name', e.value->>'file_name', 'version_no', (e.value->>'version_no')::integer) order by e.ord), '[]'::jsonb) from jsonb_array_elements(h.files) with ordinality as e(value, ord)));
end $fn112$;

create or replace function public.commission_handover_file(_token text, _index integer) returns jsonb language plpgsql security definer set search_path to 'public' as $fn112$
declare h public.commission_handovers; e jsonb; v_path text;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' or _index is null or _index < 0 then return null; end if;
  select * into h from public.commission_handovers x where x.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex');
  if not found or h.status <> 'open' or h.expires_at <= now() then return null; end if;
  e := h.files -> _index;
  if e is null then return null; end if;
  select fv.storage_path into v_path from public.project_file_versions fv join public.project_files pf on pf.id = fv.file_id
  where pf.tenant_id = h.tenant_id and pf.project_id = h.project_id and pf.id::text = e->>'file_id' and fv.version_no::text = e->>'version_no';
  if v_path is null then return null; end if;
  update public.commission_handovers x set downloads = x.downloads + 1 where x.id = h.id;
  return jsonb_build_object('path', v_path, 'file_name', e->>'file_name');
end $fn112$;

create or replace function public.commission_handover_answer(_token text, _data jsonb) returns text language plpgsql security definer set search_path to 'public' as $fn112$
declare h public.commission_handovers; v_name text := left(btrim(coalesce(_data->>'name', '')), 120); v_comments text := left(btrim(coalesce(_data->>'comments', '')), 3000);
  v_rating integer; v_consent text := coalesce(_data->>'testimonial', 'not_answered');
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' or jsonb_typeof(_data) is distinct from 'object' then return 'unavailable'; end if;
  select * into h from public.commission_handovers x where x.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') for update;
  if not found or h.status <> 'open' or h.expires_at <= now() or not h.ask_feedback then return 'unavailable'; end if;
  if h.answered_at is not null then return 'answered'; end if;
  if coalesce(_data->>'rating', '') ~ '^[1-5]$' then v_rating := (_data->>'rating')::integer; end if;
  if char_length(v_name) < 2 or v_consent not in ('yes', 'no', 'not_answered') or (v_rating is null and v_comments = '') then return 'check'; end if;
  update public.commission_handovers x set answered_at = now(),
    feedback = jsonb_build_object('name', v_name, 'rating', v_rating, 'comments', v_comments, 'testimonial', v_consent, 'testimonial_text', left(btrim(coalesce(_data->>'testimonial_text', '')), 1000)) where x.id = h.id;
  return 'submitted';
end $fn112$;

revoke all on function public.commission_default_action(text), public.commission_overview(uuid), public.create_enquiry_onboarding(uuid, uuid, text, text, text, integer), public.proposal_final_check(uuid, uuid, integer),
  public.commission_launch_prefill(uuid, uuid), public.create_commission_handover(uuid, uuid, text, integer, boolean, boolean), public.revoke_commission_handover(uuid, uuid, text),
  public.commission_handover_open(text), public.commission_handover_file(text, integer), public.commission_handover_answer(text, jsonb), public.refuse_archived_commission(), public.guard_programme_duplicate() from public, anon, authenticated;
grant execute on function public.commission_default_action(text), public.commission_overview(uuid), public.create_enquiry_onboarding(uuid, uuid, text, text, text, integer), public.proposal_final_check(uuid, uuid, integer),
  public.commission_launch_prefill(uuid, uuid), public.create_commission_handover(uuid, uuid, text, integer, boolean, boolean), public.revoke_commission_handover(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.commission_handover_open(text), public.commission_handover_file(text, integer), public.commission_handover_answer(text, jsonb) to service_role;
