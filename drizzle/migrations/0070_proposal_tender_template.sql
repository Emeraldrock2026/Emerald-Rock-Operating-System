create table public.tenant_proposal_templates (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  template text not null check (template in ('erc_tender')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, template)
);
revoke all on public.tenant_proposal_templates from anon, authenticated;
grant select on public.tenant_proposal_templates to authenticated;
grant all on public.tenant_proposal_templates to service_role;
alter table public.tenant_proposal_templates enable row level security;
create policy "Commercial users read proposal templates" on public.tenant_proposal_templates for select to authenticated using ((select public.bd_access(tenant_id)));

-- Emerald Rock Consultancy only; skipped where that business does not exist.
insert into public.tenant_proposal_templates (tenant_id, template)
select t.id, 'erc_tender' from public.tenants t where t.id = '9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7'
on conflict do nothing;

alter table public.opportunity_proposals add column resume_step smallint not null default 0 check (resume_step between 0 and 5);

create or replace function public.proposal_tender_clean(_t jsonb) returns jsonb language plpgsql immutable set search_path to 'public' as $fn$
declare
  k text; mx text; d text; out jsonb := '{}'::jsonb; arr jsonb; s jsonb; item jsonb; f text; n integer;
  limits constant jsonb := '{"timesheet_contact":200,"invoice_contact":200,"hours_of_work":1500,"disbursements":1500,"payment_terms":1500,"facilities":1500,"insurance":1500,"introduction":3000,"project_summary":3000,"procurement_route":200,"form_of_contract":200,"end_client":200,"key_reviews":2000,"fee_note":1500,"timeline":2000,"agreement":12000}';
  stage_limits constant jsonb := '{"label":20,"title":120,"objective":500,"actions":3000,"deliverables":2000,"resource":80}';
begin
  if _t is null or jsonb_typeof(_t) <> 'object' then raise exception 'PROPOSAL_TEMPLATE: the template content is not valid' using errcode = 'P0001'; end if;
  for k, mx in select key, value from jsonb_each_text(limits) loop
    if _t ? k and jsonb_typeof(_t->k) <> 'string' then raise exception 'PROPOSAL_TEMPLATE: % is not text', k using errcode = 'P0001'; end if;
    d := btrim(coalesce(_t->>k, ''));
    if char_length(d) > mx::integer then raise exception 'PROPOSAL_TEXT: % is too long', k using errcode = 'P0001'; end if;
    out := out || jsonb_build_object(k, d);
  end loop;
  foreach k in array array['commencement', 'completion', 'return_date'] loop
    if _t ? k and jsonb_typeof(_t->k) <> 'string' then raise exception 'PROPOSAL_TEMPLATE: % is not a date', k using errcode = 'P0001'; end if;
    d := coalesce(_t->>k, '');
    if d <> '' then
      if d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'PROPOSAL_TEMPLATE: % is not a date', k using errcode = 'P0001'; end if;
      begin perform d::date; exception when others then raise exception 'PROPOSAL_TEMPLATE: % is not a date', k using errcode = 'P0001'; end;
    end if;
    out := out || jsonb_build_object(k, d);
  end loop;
  if _t ? 'return_time' and jsonb_typeof(_t->'return_time') <> 'string' then raise exception 'PROPOSAL_TEMPLATE: the return time is not valid' using errcode = 'P0001'; end if;
  d := coalesce(_t->>'return_time', '');
  if d <> '' and d !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'PROPOSAL_TEMPLATE: the return time is not valid' using errcode = 'P0001'; end if;
  out := out || jsonb_build_object('return_time', d);
  if coalesce(_t->>'fee_basis', '') not in ('estimate', 'fixed') then raise exception 'PROPOSAL_TEMPLATE: choose an estimated allowance or a fixed fee' using errcode = 'P0001'; end if;
  out := out || jsonb_build_object('fee_basis', _t->>'fee_basis');

  if jsonb_typeof(_t->'stages') is distinct from 'array' or jsonb_array_length(_t->'stages') not between 1 and 8 then raise exception 'PROPOSAL_TEMPLATE: the stages are not valid' using errcode = 'P0001'; end if;
  arr := '[]'::jsonb;
  for s in select e.value from jsonb_array_elements(_t->'stages') with ordinality as e(value, ord) order by e.ord loop
    if jsonb_typeof(s) <> 'object' or jsonb_typeof(s->'included') is distinct from 'boolean' then raise exception 'PROPOSAL_TEMPLATE: a stage is not valid' using errcode = 'P0001'; end if;
    item := jsonb_build_object('included', s->'included');
    for k, mx in select key, value from jsonb_each_text(stage_limits) loop
      if s ? k and jsonb_typeof(s->k) <> 'string' then raise exception 'PROPOSAL_TEMPLATE: a stage is not valid' using errcode = 'P0001'; end if;
      d := btrim(coalesce(s->>k, ''));
      if char_length(d) > mx::integer then raise exception 'PROPOSAL_TEXT: a stage % is too long', k using errcode = 'P0001'; end if;
      item := item || jsonb_build_object(k, d);
    end loop;
    if item->>'label' = '' then raise exception 'PROPOSAL_TEMPLATE: a stage is not valid' using errcode = 'P0001'; end if;
    foreach f in array array['qty', 'rate'] loop
      if jsonb_typeof(s->f) is distinct from 'number' or (s->>f) !~ '^[0-9]{1,12}$' then raise exception 'PROPOSAL_LINES: hours and rates must be whole pence or hundredths' using errcode = 'P0001'; end if;
      if (s->>f)::bigint > (case f when 'qty' then 10000000 else 100000000 end) then raise exception 'PROPOSAL_LINES: a value is too large' using errcode = 'P0001'; end if;
      item := item || jsonb_build_object(f, (s->>f)::bigint);
    end loop;
    arr := arr || jsonb_build_array(item);
  end loop;
  out := out || jsonb_build_object('stages', arr);

  foreach k in array array['extras', 'client_info', 'exclusions'] loop
    if jsonb_typeof(_t->k) is distinct from 'array' or jsonb_array_length(_t->k) > 20 then raise exception 'PROPOSAL_TEMPLATE: % is not valid', k using errcode = 'P0001'; end if;
    arr := '[]'::jsonb;
    for s in select e.value from jsonb_array_elements(_t->k) with ordinality as e(value, ord) order by e.ord loop
      if jsonb_typeof(s) <> 'object' or jsonb_typeof(s->'included') is distinct from 'boolean' or jsonb_typeof(s->'text') is distinct from 'string' then raise exception 'PROPOSAL_TEMPLATE: % is not valid', k using errcode = 'P0001'; end if;
      d := btrim(s->>'text');
      if char_length(d) > 400 then raise exception 'PROPOSAL_TEXT: an item in % is too long', k using errcode = 'P0001'; end if;
      arr := arr || jsonb_build_array(jsonb_build_object('included', s->'included', 'text', d));
    end loop;
    out := out || jsonb_build_object(k, arr);
  end loop;
  return out;
end $fn$;

-- The fee lines of a template document: one hours x rate line per included stage, and nothing else.
create or replace function public.proposal_tender_lines(_t jsonb) returns jsonb language sql immutable set search_path to 'public' as $fn$
  select coalesce(jsonb_agg(jsonb_build_object(
    'description', (e.value->>'label') || case when e.value->>'title' <> '' then ' – ' || (e.value->>'title') else '' end || case when e.value->>'resource' <> '' then ' (' || (e.value->>'resource') || ')' else '' end,
    'kind', 'time', 'qty', (e.value->>'qty')::bigint, 'rate', (e.value->>'rate')::bigint) order by e.ord), '[]'::jsonb)
  from jsonb_array_elements(_t->'stages') with ordinality as e(value, ord) where (e.value->>'included')::boolean
$fn$;

create or replace function public.proposal_clean(_c jsonb)
 returns jsonb language plpgsql immutable set search_path to 'public'
as $function$
declare
  k text; mx text; d text; out jsonb := '{}'::jsonb; lines jsonb := '[]'::jsonb; l jsonb; item jsonb; f text; v_tender jsonb;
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
  if _c ? 'tender' and jsonb_typeof(_c->'tender') <> 'null' then
    -- Guided template: the stages are the only source of the fee lines, whatever lines were sent.
    v_tender := public.proposal_tender_clean(_c->'tender');
    lines := public.proposal_tender_lines(v_tender);
  else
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
  end if;
  out := out || jsonb_build_object('kind', _c->>'kind', 'issue_date', _c->>'issue_date', 'valid_days', (_c->>'valid_days')::integer, 'vat', _c->>'vat', 'lines', lines);
  if v_tender is not null then out := out || jsonb_build_object('tender', v_tender); end if;
  return out;
end $function$;

create or replace function public.proposal_problems(_c jsonb)
 returns text[] language plpgsql immutable set search_path to 'public'
as $function$
declare out text[] := array[]::text[]; t jsonb := public.proposal_totals(_c); l jsonb; i integer := 0; td jsonb := _c->'tender'; s jsonb;
begin
  if td is null and coalesce(_c->>'scope', '') = '' then out := array_append(out, 'scope'::text); end if;
  if coalesce(_c->>'author_name', '') = '' then out := array_append(out, 'author'::text); end if;
  if jsonb_array_length(coalesce(_c->'lines', '[]'::jsonb)) = 0 then out := array_append(out, 'lines'::text); end if;
  for l in select e.value from jsonb_array_elements(coalesce(_c->'lines', '[]'::jsonb)) with ordinality as e(value, ord) order by e.ord loop
    if coalesce(l->>'description', '') = '' then out := array_append(out, 'line_description'::text); end if;
    if (t->'lines'->>i)::bigint <= 0 then out := array_append(out, 'line_amount'::text); end if;
    i := i + 1;
  end loop;
  if td is not null then
    if coalesce(_c->'lines', '[]'::jsonb) <> public.proposal_tender_lines(td) then out := array_append(out, 'stage_lines'::text); end if;
    for s in select e.value from jsonb_array_elements(td->'stages') with ordinality as e(value, ord) order by e.ord loop
      if (s->>'included')::boolean then
        if s->>'title' = '' then out := array_append(out, 'stage_title'::text); end if;
        if (s->>'qty')::bigint <= 0 or (s->>'rate')::bigint <= 0 then out := array_append(out, 'stage_price'::text); end if;
      elsif (s->>'qty')::bigint > 0 or (s->>'rate')::bigint > 0 then out := array_append(out, 'stage_stale'::text);
      end if;
    end loop;
    if td->>'commencement' = '' or td->>'completion' = '' then out := array_append(out, 'dates'::text);
    elsif (td->>'completion')::date < (td->>'commencement')::date then out := array_append(out, 'dates_order'::text); end if;
    if td->>'return_date' = '' or td->>'return_time' = '' then out := array_append(out, 'tender_return'::text); end if;
    if td->>'project_summary' = '' then out := array_append(out, 'project_summary'::text); end if;
    if td->>'payment_terms' = '' then out := array_append(out, 'payment_terms'::text); end if;
    if _c::text ~* '\[\s*(time|date)\s*\]' then out := array_append(out, 'placeholder'::text); end if;
  end if;
  return out;
end $function$;

drop function public.save_proposal_draft(uuid, uuid, jsonb, integer);
create function public.save_proposal_draft(_tenant uuid, _opportunity uuid, _content jsonb, _expected_version integer default null, _step integer default null)
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare o public.opportunities; d public.opportunity_proposals; v jsonb; v_step smallint := least(greatest(coalesce(_step, 0), 0), 5);
begin
  perform public.bd_guard(_tenant);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  if o.stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then raise exception 'PROPOSAL_CLOSED: this opportunity is closed' using errcode = 'P0001'; end if;
  v := public.proposal_clean(_content);
  if v ? 'tender' and not exists (select 1 from public.tenant_proposal_templates x where x.tenant_id = _tenant and x.template = 'erc_tender') then
    raise exception 'PROPOSAL_TEMPLATE: that template is not available in this business' using errcode = 'P0001';
  end if;
  if not (v ? 'tender') then v_step := 0; end if;
  select * into d from public.opportunity_proposals p where p.tenant_id = _tenant and p.opportunity_id = _opportunity for update;
  if not found then
    if _expected_version is not null then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    insert into public.opportunity_proposals (tenant_id, opportunity_id, content, resume_step, created_by, updated_by) values (_tenant, _opportunity, v, v_step, auth.uid(), auth.uid());
    return 1;
  end if;
  if _expected_version is null or d.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  update public.opportunity_proposals p set content = v, resume_step = v_step, version = p.version + 1, updated_at = now(), updated_by = auth.uid() where p.id = d.id;
  return d.version + 1;
end $function$;

revoke execute on function public.proposal_tender_clean(jsonb), public.proposal_tender_lines(jsonb), public.save_proposal_draft(uuid, uuid, jsonb, integer, integer) from public, anon;
grant execute on function public.proposal_tender_clean(jsonb), public.proposal_tender_lines(jsonb), public.save_proposal_draft(uuid, uuid, jsonb, integer, integer) to authenticated, service_role;