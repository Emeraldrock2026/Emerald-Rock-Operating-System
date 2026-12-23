-- Fee schedule as the only route for new proposal drafts and final copies, editable VAT rate, Schedule 1 dates, proposal stage gate,
-- review fixes (programme review bypass, pre-project commission information, exceptions never skip mandatory checks, closing commercial note),
-- programme document links, delivery change tracking and the cross-project benchmark. Additive; issued revisions are untouched.
create function pg_temp.patch_fn(_name text, _from text, _to text) returns void language plpgsql as $$
declare v_oid oid; v_def text; v_n int;
begin
  select count(*), min(p.oid) into v_n, v_oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = _name;
  if v_n <> 1 then raise exception 'patch %: expected one function, found %', _name, v_n; end if;
  v_def := pg_get_functiondef(v_oid);
  if length(v_def) - length(replace(v_def, _from, '')) <> length(_from) then raise exception 'patch %: expected exactly one match of %', _name, _from; end if;
  execute replace(v_def, _from, _to);
end $$;

-- ---- VAT rate (hundredths of a percent; 2000 = 20%) ----
select pg_temp.patch_fn('proposal_clean', $a$  if coalesce(_c->>'vat', '') not in ('add_20', 'excluded', 'none') then$a$,
$a$  if _c ? 'vat_rate' and (jsonb_typeof(_c->'vat_rate') <> 'number' or (_c->>'vat_rate') !~ '^[0-9]{1,5}$' or (_c->>'vat_rate')::integer > 10000) then
    raise exception 'PROPOSAL_VAT: the VAT rate is a percentage from 0 to 100 with up to two decimal places' using errcode = 'P0001';
  end if;
  if coalesce(_c->>'vat', '') not in ('add_20', 'excluded', 'none') then$a$);
select pg_temp.patch_fn('proposal_clean', $a$  if v_tender is not null then out := out || jsonb_build_object('tender', v_tender); end if;$a$,
$a$  if _c ? 'vat_rate' then out := out || jsonb_build_object('vat_rate', (_c->>'vat_rate')::integer); end if;
  if v_tender is not null then out := out || jsonb_build_object('tender', v_tender); end if;$a$);
select pg_temp.patch_fn('proposal_totals', $a$round(sub::numeric * 20 / 100)$a$, $a$round(sub::numeric * coalesce((_c->>'vat_rate')::numeric, 2000) / 10000)$a$);

-- ---- Schedule 1 dates inside the fee schedule ----
create function public.pc_dates(_d jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare k text; v text; out jsonb := '{}'::jsonb;
begin
  if _d is null or jsonb_typeof(_d) = 'null' then return jsonb_build_object('commencement', '', 'completion', ''); end if;
  if jsonb_typeof(_d) <> 'object' then raise exception 'PROPOSAL_INPUT: the schedule dates are not valid' using errcode = 'P0001'; end if;
  foreach k in array array['commencement', 'completion'] loop
    if _d ? k and jsonb_typeof(_d->k) not in ('string', 'null') then raise exception 'PROPOSAL_INPUT: the schedule dates are not valid' using errcode = 'P0001'; end if;
    v := coalesce(_d->>k, '');
    if v <> '' then
      if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'PROPOSAL_INPUT: a schedule date is not valid' using errcode = 'P0001'; end if;
      begin perform v::date; exception when others then raise exception 'PROPOSAL_INPUT: a schedule date is not valid' using errcode = 'P0001'; end;
    end if;
    out := out || jsonb_build_object(k, v);
  end loop;
  return out;
end $$;
select pg_temp.patch_fn('proposal_commission_clean', $a$'show_rate_card', (_m->>'show_rate_card')::boolean,$a$, $a$'dates', public.pc_dates(_m->'dates'), 'show_rate_card', (_m->>'show_rate_card')::boolean,$a$);
select pg_temp.patch_fn('proposal_commission_problems', $a$  if coalesce(_c->'lines', '[]'::jsonb) <> public.proposal_commission_lines(m) then$a$,
$a$  if coalesce(m #>> '{dates,commencement}', '') = '' or coalesce(m #>> '{dates,completion}', '') = '' then out := array_append(out, 'commission_dates'::text);
  elsif (m #>> '{dates,completion}')::date < (m #>> '{dates,commencement}')::date then out := array_append(out, 'commission_dates_order'::text); end if;
  if (m->>'total_qty')::bigint > 200 and not exists (select 1 from jsonb_array_elements(m->'stages') e where e.value->>'title' <> '' and e.value->>'scope' <> '') then out := array_append(out, 'commission_scope'::text); end if;
  if coalesce(_c->'lines', '[]'::jsonb) <> public.proposal_commission_lines(m) then$a$);

-- ---- Every new draft and final copy uses the fee schedule, and only once the commission has reached the Proposal stage ----
create function public.proposal_stage_guard(_tenant uuid, _opportunity uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare c public.commissions := public.commission_find(_tenant, _opportunity, null);
begin
  if public.workflow_stage_no(c.stage) < 3 then raise exception 'PROPOSAL_STAGE: the proposal opens when the commission reaches the Proposal stage' using errcode = 'P0001'; end if;
  if coalesce(c.on_hold, false) then raise exception 'PROPOSAL_HOLD: the commission is on hold' using errcode = 'P0001'; end if;
end $$;
revoke all on function public.proposal_stage_guard(uuid, uuid) from public, anon, authenticated;
select pg_temp.patch_fn('save_proposal_draft', $a$  v := public.proposal_clean(_content);
$a$, $a$  perform public.proposal_stage_guard(_tenant, _opportunity);
  v := public.proposal_clean(_content);
  if not (v ? 'commission') then raise exception 'PROPOSAL_SCHEDULE: every proposal uses the fee schedule, with Stage 0 set-up charged once' using errcode = 'P0001'; end if;
$a$);
select pg_temp.patch_fn('finalise_proposal', $a$  v_problems := public.proposal_problems(d.content);$a$,
$a$  perform public.proposal_stage_guard(_tenant, _opportunity);
  if d.content->'commission' is null then raise exception 'PROPOSAL_SCHEDULE: this draft was written before the fee schedule; open it, check the schedule it is converted to and save it first' using errcode = 'P0001'; end if;
  v_problems := public.proposal_problems(d.content);$a$);

-- ---- Review: a typed programme cannot reach issue without a review of exactly what is issued; document links name real versions on this project ----
create or replace function public.guard_programme_revision() returns trigger language plpgsql security definer set search_path = public as $$
declare r public.programme_reviews; k text; v text;
begin
  if new.module_id <> 'programmes' then return new; end if;
  if coalesce(new.fields->>'kind', '') not in ('', 'working', 'submission', 'accepted', 'target', 'impact', 'compensation_event') then raise exception 'PROGRAMME_KIND: choose a programme type from the list' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' and coalesce(new.fields->>'kind', '') <> '' and new.status <> 'draft' and auth.uid() is not null then
    raise exception 'PROGRAMME_REVIEW: register the programme as a draft; it is issued after its integrity checklist is approved' using errcode = 'P0001';
  end if;
  -- A type is only given while the record is a draft, so an issued programme never gains one without review.
  if tg_op = 'UPDATE' and coalesce(old.fields->>'kind', '') = '' and coalesce(new.fields->>'kind', '') <> '' and (old.status <> 'draft' or new.status <> 'draft') then
    raise exception 'PROGRAMME_REVIEW: a programme type is chosen while the record is a draft; register a new revision instead' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' and coalesce(old.fields->>'kind', '') <> ''
     and ((new.fields->>'kind') is distinct from (old.fields->>'kind') or (new.fields->>'programme_id') is distinct from (old.fields->>'programme_id') or (new.fields->>'revision') is distinct from (old.fields->>'revision')) then
    raise exception 'PROGRAMME_IDENTITY: a submitted programme keeps its type, ID and revision; register a new revision instead' using errcode = 'P0001';
  end if;
  -- A typed programme leaves draft only after its integrity checklist was approved for exactly what is being issued.
  if tg_op = 'UPDATE' and coalesce(new.fields->>'kind', '') <> '' and new.status in ('submitted', 'current') and old.status = 'draft' then
    if new.fields is distinct from old.fields or new.title is distinct from old.title or new.description is distinct from old.description then
      raise exception 'PROGRAMME_REVIEW: save the changes and have them reviewed before the programme is issued' using errcode = 'P0001';
    end if;
    select * into r from public.programme_reviews x where x.record_id = new.id order by x.reviewed_at desc limit 1;
    if r.id is null or r.outcome <> 'approved' or r.record_version <> old.version then raise exception 'PROGRAMME_REVIEW: the integrity checklist must be approved for this version before the programme is issued' using errcode = 'P0001'; end if;
  end if;
  -- PDF, narrative and correspondence links name one stored version of a file on this project.
  foreach k in array array['pdf_doc', 'narrative_doc', 'correspondence_doc'] loop
    v := coalesce(new.fields->>k, '');
    if v <> '' and (tg_op = 'INSERT' or v is distinct from coalesce(old.fields->>k, '')) then
      if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9]{1,6}$' or not exists (select 1 from public.project_file_versions fv join public.project_files pf on pf.id = fv.file_id
          where pf.tenant_id = new.tenant_id and pf.project_id = new.project_id and pf.id = split_part(v, ':', 1)::uuid and fv.version_no = split_part(v, ':', 2)::integer) then
        raise exception 'PROGRAMME_DOCUMENT: choose a document version stored on this project' using errcode = 'P0001';
      end if;
    end if;
  end loop;
  return new;
end $$;

-- ---- Review: nothing from before the project reaches the assigned team ----
select pg_temp.patch_fn('commission_state', $a$'on_hold', coalesce(c.on_hold, false), 'hold_reason', coalesce(c.hold_reason, ''), 'action', coalesce(c.action, ''), 'action_owner_id', c.action_owner_id, 'action_due', c.action_due, 'evidence', coalesce(c.evidence, ''),$a$,
$a$'on_hold', coalesce(c.on_hold, false), 'hold_reason', case when v_bd or public.workflow_stage_no(c.stage) >= 5 then coalesce(c.hold_reason, '') else '' end,
    'action', case when v_bd or public.workflow_stage_no(c.stage) >= 5 then coalesce(c.action, '') else '' end, 'action_owner_id', case when v_bd or public.workflow_stage_no(c.stage) >= 5 then c.action_owner_id end,
    'action_due', case when v_bd or public.workflow_stage_no(c.stage) >= 5 then c.action_due end, 'evidence', case when v_bd or public.workflow_stage_no(c.stage) >= 5 then coalesce(c.evidence, '') else '' end,$a$);
select pg_temp.patch_fn('commission_state', $a$public.workflow_stage_no(coalesce(e.to_stage, 'mobilisation')) >= 5)$a$, $a$public.workflow_stage_no(coalesce(e.from_stage, e.to_stage, 'mobilisation')) >= 5)$a$);
-- The action and evidence recorded before the project do not carry into mobilisation; an exception stands in only for what it names, never for a mandatory check.
select pg_temp.patch_fn('commission_advance', $a$  update public.commissions x set stage = _to, version = x.version + 1,$a$,
$a$  update public.commissions x set action = case when _to = 'mobilisation' and v_to > v_from then '' else x.action end, evidence = case when _to = 'mobilisation' and v_to > v_from then '' else x.evidence end,
    action_owner_id = case when _to = 'mobilisation' and v_to > v_from then null else x.action_owner_id end, action_due = case when _to = 'mobilisation' and v_to > v_from then null else x.action_due end,
    stage = _to, version = x.version + 1,$a$);
select pg_temp.patch_fn('commission_advance', $a$      if char_length(v_exc) < 20 then raise exception 'COMMISSION_REASON: explain the exception in a sentence or more' using errcode = 'P0001'; end if;$a$,
$a$      if char_length(v_exc) < 20 then raise exception 'COMMISSION_REASON: explain the exception in a sentence or more' using errcode = 'P0001'; end if;
      if array_length(v_checks, 1) > 0 then raise exception 'COMMISSION_LOCKED: %', array_to_string(v_checks, ', ') using errcode = 'P0001'; end if;$a$);
alter policy "Directors and assigned team read commissions" on public.commissions using (public.bd_access(tenant_id));
alter policy "Commission history follows the commission" on public.commission_events using (exists (select 1 from public.commissions c where c.id = commission_id and public.bd_access(c.tenant_id)));
alter policy "Commission checks follow the commission" on public.commission_checks using (exists (select 1 from public.commissions c where c.id = commission_id and public.bd_access(c.tenant_id)));
-- The closing commercial note may hold fee figures: it is read only through the director's benchmark.
revoke select on public.commission_closeouts from authenticated;
grant select (project_id, tenant_id, handover, feedback_requested_on, feedback_note, testimonial, testimonial_note, debrief, commercial_closed_at, archived_at, updated_at, version) on public.commission_closeouts to authenticated;
select pg_temp.patch_fn('commission_benchmark_read', $a$  return jsonb_build_object('frozen', k.benchmark,$a$, $a$  return jsonb_build_object('commercial_note', coalesce(k.commercial_note, ''), 'frozen', k.benchmark,$a$);

-- ---- Delivery changes: approved fee and hours against actual hours, with the reason for each variation ----
create function public.commission_delivery(_tenant uuid, _project uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.bd_guard(_tenant);
  if not exists (select 1 from public.projects p where p.tenant_id = _tenant and p.id = _project) then raise exception 'COMMISSION_NOT_FOUND: that project does not exist' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'original_hours', (select coalesce(fa.original_hours, (select o.final_budget_hours from public.opportunities o where o.tenant_id = _tenant and o.project_id = _project limit 1)) from (select 1) x left join public.project_fee_agreements fa on fa.tenant_id = _tenant and fa.project_id = _project),
    'original_fee', (select coalesce(fa.original_fee, (select o.final_fee from public.opportunities o where o.tenant_id = _tenant and o.project_id = _project limit 1)) from (select 1) x left join public.project_fee_agreements fa on fa.tenant_id = _tenant and fa.project_id = _project),
    'actual_hours', (select coalesce(sum(l.actual_hours), 0) from public.timesheet_lines l join public.timesheets ts on ts.id = l.timesheet_id where l.tenant_id = _tenant and l.project_id = _project and ts.status = 'approved'),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'reference', v.reference, 'title', v.title, 'reason', v.request_details, 'requested_by', v.requested_by, 'requested_on', v.requested_on, 'status', v.status,
        'price', v.price, 'hours', v.extra_hours, 'approved_price', v.approved_price, 'approved_hours', v.approved_hours, 'decided_on', v.decided_on, 'decision_note', v.decision_note, 'programme_days', v.programme_days)
        order by v.created_at, v.id) from public.fee_variations v where v.tenant_id = _tenant and v.project_id = _project), '[]'::jsonb));
end $$;
-- ---- Archived commissions side by side: the benchmark frozen at archive, for directors only ----
create function public.commission_benchmarks(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.bd_guard(_tenant);
  return coalesce((select jsonb_agg(x.j order by x.archived_at desc, x.project_id) from (
    select k.archived_at, k.project_id, jsonb_build_object('project_id', p.id, 'reference', p.reference, 'name', p.name, 'sector', p.sector_code, 'service', p.service_code,
      'client', (select c.name from public.clients c where c.tenant_id = _tenant and c.id = p.client_id), 'archived_at', k.archived_at, 'benchmark', k.benchmark) as j
    from public.commission_closeouts k join public.projects p on p.tenant_id = k.tenant_id and p.id = k.project_id
    where k.tenant_id = _tenant and k.archived_at is not null and k.benchmark is not null order by k.archived_at desc, k.project_id limit 500) x), '[]'::jsonb);
end $$;
revoke all on function public.commission_delivery(uuid, uuid), public.commission_benchmarks(uuid) from public, anon;
grant execute on function public.commission_delivery(uuid, uuid), public.commission_benchmarks(uuid) to authenticated, service_role;
