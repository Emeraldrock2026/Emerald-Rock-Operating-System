-- Fee billing: agreed hourly and day rates on time, and no time billing where the fee is recovered through agreed charges.
-- Based on the installed definitions (0053, 0075, 0076, 0080, 0083). Existing drafts and projects without a fee agreement are unchanged.

alter table public.invoice_draft_lines
  add column rate_basis text not null default 'employee' check (rate_basis in ('employee', 'agreed_hourly', 'agreed_day')),
  add column day_rate numeric(10,2),
  add column hours_per_day numeric(4,2);
comment on column public.invoice_draft_lines.rate_basis is 'Where the rate came from: the person''s charge rate, or the project''s agreed hourly or day rate. Day rates are pro-rated: value = hours x day_rate / hours_per_day.';

-- How approved time on a project is invoiced. No row = no fee agreement (person's charge rate, as before).
create or replace function public.fee_time_rule(_tenant uuid, _project uuid)
returns table(mode text, basis text, unit_rate numeric, hours_per_day numeric)
language sql stable security definer set search_path to 'public' as $function$
  select case when a.basis in ('fixed', 'retainer', 'milestone') then 'blocked'
              when a.basis = 'hourly' and a.unit_rate is not null then 'agreed_hourly'
              when a.basis = 'day' and a.unit_rate is not null and a.hours_per_day is not null then 'agreed_day'
              else 'employee' end, a.basis, a.unit_rate, a.hours_per_day
  from public.project_fee_agreements a where a.tenant_id = _tenant and a.project_id = _project
$function$;

-- Approved, cleared, undrafted chargeable time with the rate and value it would be invoiced at.
create or replace function public.invoice_priced_lines(_tenant uuid, _project uuid, _from date, _to date)
returns table(line_id uuid, project_id uuid, employee_id uuid, employee_name text, work_date date, hours numeric, rate numeric, narrative text,
  rate_basis text, day_rate numeric, hours_per_day numeric, value numeric, time_blocked boolean)
language sql stable security definer set search_path to 'public' as $function$
  select l.id, l.project_id, t.employee_id, e.full_name, l.work_date, l.actual_hours,
    case f.mode when 'agreed_hourly' then f.unit_rate when 'agreed_day' then round(f.unit_rate / f.hours_per_day, 2) else r.charge_out_rate end,
    coalesce(l.client_narrative, ''),
    case when f.mode in ('agreed_hourly', 'agreed_day') then f.mode else 'employee' end,
    case when f.mode = 'agreed_day' then f.unit_rate end,
    case when f.mode = 'agreed_day' then f.hours_per_day end,
    case f.mode when 'agreed_hourly' then round(l.actual_hours * f.unit_rate, 2)
                when 'agreed_day' then round(l.actual_hours * f.unit_rate / f.hours_per_day, 2)
                else round(l.actual_hours * r.charge_out_rate, 2) end,
    coalesce(f.mode = 'blocked', false)
  from public.timesheet_lines l
  join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
  join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
  left join lateral (
    select er.charge_out_rate from public.employee_rates er
    where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date
    order by er.effective_from desc limit 1) r on true
  left join lateral public.fee_time_rule(l.tenant_id, l.project_id) f on true
  where l.tenant_id = _tenant and t.status = 'approved' and l.kind = 'project_chargeable' and l.actual_hours > 0
    and l.work_date between _from and _to
    and (_project is null or l.project_id = _project)
    and public.client_cleared(l.tenant_id, l.project_id, 'time', l.id)
    and not exists (select 1 from public.invoice_draft_lines d
      where d.tenant_id = _tenant and d.timesheet_line_id = l.id and d.active)
$function$;

-- Kept for anything still calling it: the same lines, without time that may not be invoiced.
create or replace function public.invoice_eligible_lines(_tenant uuid, _project uuid, _from date, _to date)
returns table(line_id uuid, project_id uuid, employee_id uuid, employee_name text, work_date date, hours numeric, rate numeric, narrative text)
language sql stable security definer set search_path to 'public' as $function$
  select p.line_id, p.project_id, p.employee_id, p.employee_name, p.work_date, p.hours, p.rate, p.narrative
  from public.invoice_priced_lines(_tenant, _project, _from, _to) p where not p.time_blocked
$function$;

revoke execute on function public.fee_time_rule(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fee_time_rule(uuid, uuid) to service_role;
revoke execute on function public.invoice_priced_lines(uuid, uuid, date, date) from public, anon, authenticated;
grant execute on function public.invoice_priced_lines(uuid, uuid, date, date) to service_role;

-- Server guard for every route: no new time on a draft where the fee is recovered through agreed charges.
create or replace function public.guard_invoice_draft_line_fee()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_project uuid; v_ref text;
begin
  select d.project_id, d.project_reference into v_project, v_ref from public.invoice_drafts d where d.tenant_id = new.tenant_id and d.id = new.draft_id;
  if exists (select 1 from public.fee_time_rule(new.tenant_id, v_project) f where f.mode = 'blocked') then
    raise exception 'FEE_TIME_COVERED: % is invoiced through its agreed charges, so its time cannot also be put on an invoice draft', v_ref using errcode = 'P0001';
  end if;
  return new;
end $function$;
revoke execute on function public.guard_invoice_draft_line_fee() from public, anon, authenticated;
create trigger invoice_draft_lines_fee_guard before insert on public.invoice_draft_lines for each row execute function public.guard_invoice_draft_line_fee();

CREATE OR REPLACE FUNCTION public.create_invoice_draft(_tenant uuid, _project uuid, _from date, _to date, _invoice_date date, _due_date date, _po_reference text, _note text, _overrides jsonb, _expected_lines integer, _expected_hours numeric, _expected_value numeric, _request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid; v_number integer; v_proj record; v_lines integer; v_hours numeric; v_value numeric; v_missing integer; v_bad integer; v_mode text;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: invoice drafts need an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  if not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then
    raise exception 'INVOICE_TIME_OFF: Timesheets is switched off, so there is no approved time to draft' using errcode = 'P0001';
  end if;
  if _request_id is null then
    raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001';
  end if;
  select d.id into v_id from public.invoice_drafts d where d.tenant_id = _tenant and d.request_id = _request_id;
  if found then return v_id; end if;
  perform public.invoice_check_range(_from, _to);
  if _invoice_date is null or _due_date is null or _due_date < _invoice_date or _due_date - _invoice_date > 366 then
    raise exception 'INVOICE_DATES: the due date must be on or after the invoice date, within a year' using errcode = 'P0001';
  end if;
  if char_length(coalesce(_po_reference, '')) > 120 or char_length(coalesce(_note, '')) > 500 then
    raise exception 'INVOICE_TEXT: keep the reference to 120 characters and the note to 500' using errcode = 'P0001';
  end if;
  select p.id, p.reference, p.name, p.client_id, c.name as client_name into v_proj
  from public.projects p left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
  where p.tenant_id = _tenant and p.id = _project;
  if not found then
    raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001';
  end if;
  if v_proj.client_id is null then
    raise exception 'INVOICE_NO_CLIENT: this project has no client to invoice' using errcode = 'P0001';
  end if;
  -- One draft at a time per project; a repeated confirm that waited here finds the first one.
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || _project::text, 0));
  select d.id into v_id from public.invoice_drafts d where d.tenant_id = _tenant and d.request_id = _request_id;
  if found then return v_id; end if;

  select f.mode into v_mode from public.fee_time_rule(_tenant, _project) f;
  if v_mode = 'blocked' then
    raise exception 'FEE_TIME_COVERED: % is invoiced through its agreed charges, so its time cannot also be put on an invoice draft', v_proj.reference using errcode = 'P0001';
  end if;
  if v_mode in ('agreed_hourly', 'agreed_day') and jsonb_array_length(coalesce(_overrides, '[]'::jsonb)) > 0 then
    raise exception 'FEE_RATE_AGREED: this project has an agreed rate, so a different rate cannot be typed for a draft' using errcode = 'P0001';
  end if;

  select count(*) filter (where o.rate is null or o.rate < 0 or o.rate > 99999.99 or o.employee_id is null),
         count(*) - count(distinct (o.employee_id, o.standard_rate))
    into v_bad, v_missing
  from jsonb_to_recordset(coalesce(_overrides, '[]'::jsonb)) as o(employee_id uuid, standard_rate numeric, rate numeric);
  if v_bad > 0 or v_missing > 0 then
    raise exception 'INVOICE_OVERRIDE: each changed rate must be 0 or more and given once' using errcode = 'P0001';
  end if;

  select count(*) filter (where coalesce(o.rate, e.rate) is null) into v_missing
  from public.invoice_priced_lines(_tenant, _project, _from, _to) e
  left join jsonb_to_recordset(coalesce(_overrides, '[]'::jsonb)) as o(employee_id uuid, standard_rate numeric, rate numeric)
    on o.employee_id = e.employee_id and o.standard_rate is not distinct from e.rate;
  if v_missing > 0 then
    raise exception 'INVOICE_RATE_MISSING: some hours have no charge rate; set the rate or enter one for this draft' using errcode = 'P0001';
  end if;

  insert into public.invoice_draft_counters (tenant_id, last_number) values (_tenant, 1)
  on conflict (tenant_id) do update set last_number = public.invoice_draft_counters.last_number + 1
  returning last_number into v_number;
  v_id := gen_random_uuid();
  insert into public.invoice_drafts (id, tenant_id, reference, request_id, project_id, client_id, project_reference, project_name, client_name,
    period_from, period_to, invoice_date, due_date, po_reference, note, created_by)
  values (v_id, _tenant, 'DRAFT-' || lpad(v_number::text, 4, '0'), _request_id, _project, v_proj.client_id, v_proj.reference, v_proj.name, v_proj.client_name,
    _from, _to, _invoice_date, _due_date, btrim(coalesce(_po_reference, '')), btrim(coalesce(_note, '')), auth.uid());

  begin
    with ins as (
      insert into public.invoice_draft_lines (tenant_id, draft_id, timesheet_line_id, employee_id, employee_name, work_date, hours,
        standard_rate, rate, rate_overridden, value, narrative, rate_basis, day_rate, hours_per_day)
      select _tenant, v_id, e.line_id, e.employee_id, e.employee_name, e.work_date, e.hours, e.rate, coalesce(o.rate, e.rate),
             o.employee_id is not null and o.rate is distinct from e.rate, case when o.rate is null then e.value else round(e.hours * o.rate, 2) end, e.narrative, e.rate_basis, e.day_rate, e.hours_per_day
      from public.invoice_priced_lines(_tenant, _project, _from, _to) e
      left join jsonb_to_recordset(coalesce(_overrides, '[]'::jsonb)) as o(employee_id uuid, standard_rate numeric, rate numeric)
        on o.employee_id = e.employee_id and o.standard_rate is not distinct from e.rate
      returning hours, value)
    select count(*), coalesce(sum(hours), 0), coalesce(sum(value), 0) into v_lines, v_hours, v_value from ins;
  exception
    when unique_violation then
      raise exception 'INVOICE_DUPLICATE: some of these hours are already on another draft' using errcode = 'P0001';
    when not_null_violation then
      raise exception 'INVOICE_RATE_MISSING: some hours have no charge rate; set the rate or enter one for this draft' using errcode = 'P0001';
  end;
  if v_lines = 0 then
    raise exception 'INVOICE_NOTHING: there are no approved chargeable hours left to draft for these dates' using errcode = 'P0001';
  end if;
  if _expected_lines is null or _expected_hours is null or _expected_value is null
     or v_lines <> _expected_lines or v_hours <> _expected_hours or v_value <> round(_expected_value, 2) then
    raise exception 'STALE_PREVIEW: the hours or rates changed since the preview; check it again' using errcode = 'P0001';
  end if;
  update public.invoice_drafts d set line_count = v_lines, total_hours = v_hours, total_value = v_value where d.tenant_id = _tenant and d.id = v_id;
  insert into public.invoice_draft_events (tenant_id, draft_id, action, actor_id) values (_tenant, v_id, 'created', auth.uid());
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_invoice_batch(_tenant uuid, _request_id uuid, _invoice_date date, _due_date date, _vat_rate numeric, _items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare it record; v_batch uuid; v_ids uuid[] := '{}'; v_id uuid; v_number integer; v_proj record; v_lines uuid[]; v_exps uuid[];
  v_n integer; v_hours numeric; v_value numeric; v_en integer; v_etotal numeric; v_from date; v_to date;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoice drafts need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if not coalesce(public.module_enabled(_tenant, 'timesheets'), false) then raise exception 'INVOICE_TIME_OFF: Timesheets is switched off, so there is nothing approved to draft' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001'; end if;
  if _invoice_date is null or _due_date is null or _due_date < _invoice_date or _due_date - _invoice_date > 366 then
    raise exception 'INVOICE_DATES: the due date must be on or after the invoice date, within a year' using errcode = 'P0001';
  end if;
  if _vat_rate is not null and (_vat_rate < 0 or _vat_rate > 100 or _vat_rate <> round(_vat_rate, 2)) then raise exception 'INVOICE_VAT: enter the VAT rate as a percentage' using errcode = 'P0001'; end if;
  if _items is null or jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) < 1 or jsonb_array_length(_items) > 50 then
    raise exception 'INVOICE_NOTHING: choose what to draft (up to 50 drafts at a time)' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_batch:' || _tenant::text, 0));
  select b.id into v_batch from public.invoice_batches b where b.tenant_id = _tenant and b.request_id = _request_id;
  if found then
    return jsonb_build_object('batch_id', v_batch, 'repeat', true, 'drafts', coalesce((select jsonb_agg(d.id order by d.reference) from public.invoice_drafts d where d.tenant_id = _tenant and d.batch_id = v_batch), '[]'::jsonb));
  end if;
  insert into public.invoice_batches (tenant_id, request_id, created_by) values (_tenant, _request_id, auth.uid()) returning id into v_batch;
  for it in select * from jsonb_to_recordset(_items) as x(project_id uuid, po_reference text, note text, line_ids jsonb, expense_ids jsonb, expected_value numeric) loop
    v_lines := array(select jsonb_array_elements_text(coalesce(it.line_ids, '[]'::jsonb))::uuid);
    v_exps := array(select jsonb_array_elements_text(coalesce(it.expense_ids, '[]'::jsonb))::uuid);
    if cardinality(v_lines) + cardinality(v_exps) = 0 then raise exception 'INVOICE_NOTHING: each draft needs some time or expenses' using errcode = 'P0001'; end if;
    if char_length(coalesce(it.po_reference, '')) > 120 or char_length(coalesce(it.note, '')) > 500 then
      raise exception 'INVOICE_TEXT: keep the reference to 120 characters and the note to 500' using errcode = 'P0001';
    end if;
    select p.id, p.reference, p.name, p.client_id, c.name as client_name into v_proj
    from public.projects p left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id where p.tenant_id = _tenant and p.id = it.project_id;
    if not found then raise exception 'NOT_AUTHORISED: that project does not belong to this business' using errcode = 'P0001'; end if;
    if v_proj.client_id is null then raise exception 'INVOICE_NO_CLIENT: % has no client to invoice', v_proj.reference using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || _tenant::text || ':' || it.project_id::text, 0));
    select min(q.d), max(q.d) into v_from, v_to from (
      select l.work_date as d from public.timesheet_lines l where l.tenant_id = _tenant and l.project_id = it.project_id and l.id = any (v_lines)
      union all select x.expense_date from public.expenses x where x.tenant_id = _tenant and x.project_id = it.project_id and x.id = any (v_exps)) q;
    if v_from is null then raise exception 'STALE_PREVIEW: what is available changed since the preview; check it again' using errcode = 'P0001'; end if;
    insert into public.invoice_draft_counters (tenant_id, last_number) values (_tenant, 1)
    on conflict (tenant_id) do update set last_number = public.invoice_draft_counters.last_number + 1 returning last_number into v_number;
    v_id := gen_random_uuid();
    insert into public.invoice_drafts (id, tenant_id, reference, request_id, project_id, client_id, project_reference, project_name, client_name,
      period_from, period_to, invoice_date, due_date, po_reference, note, vat_rate, batch_id, created_by)
    values (v_id, _tenant, 'DRAFT-' || lpad(v_number::text, 4, '0'), gen_random_uuid(), it.project_id, v_proj.client_id, v_proj.reference, v_proj.name, v_proj.client_name,
      v_from, v_to, _invoice_date, _due_date, btrim(coalesce(it.po_reference, '')), btrim(coalesce(it.note, '')), _vat_rate, v_batch, auth.uid());
    begin
      with ins as (
        insert into public.invoice_draft_lines (tenant_id, draft_id, timesheet_line_id, employee_id, employee_name, work_date, hours, standard_rate, rate, rate_overridden, value, narrative, rate_basis, day_rate, hours_per_day)
        select _tenant, v_id, e.line_id, e.employee_id, e.employee_name, e.work_date, e.hours, e.rate, e.rate, false, e.value, e.narrative, e.rate_basis, e.day_rate, e.hours_per_day
        from public.invoice_priced_lines(_tenant, it.project_id, v_from, v_to) e where e.line_id = any (v_lines)
        returning hours, value)
      select count(*), coalesce(sum(hours), 0), coalesce(sum(value), 0) into v_n, v_hours, v_value from ins;
      with ins as (
        insert into public.invoice_draft_expenses (tenant_id, draft_id, expense_id, expense_date, category, details, person, amount, receipt_path)
        select _tenant, v_id, x.id, x.expense_date, x.category, x.details, e.full_name, x.recharge_amount, x.receipt_path
        from public.expenses x join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
        where x.tenant_id = _tenant and x.project_id = it.project_id and x.status = 'approved' and x.rechargeable and x.recharge_amount is not null and x.id = any (v_exps)
          and public.client_cleared(_tenant, x.project_id, 'expense', x.id) and not exists (select 1 from public.invoice_draft_expenses de where de.tenant_id = _tenant and de.expense_id = x.id and de.active)
        returning amount)
      select count(*), coalesce(sum(amount), 0) into v_en, v_etotal from ins;
    exception
      when unique_violation then raise exception 'INVOICE_DUPLICATE: some of this time or these expenses are already on another draft' using errcode = 'P0001';
      when not_null_violation then raise exception 'INVOICE_RATE_MISSING: some hours have no charge rate; set the rate first' using errcode = 'P0001';
    end;
    if v_n <> cardinality(v_lines) or v_en <> cardinality(v_exps) or it.expected_value is null or round(it.expected_value, 2) <> v_value + v_etotal then
      raise exception 'STALE_PREVIEW: what is available changed since the preview; check it again' using errcode = 'P0001';
    end if;
    update public.invoice_drafts d set line_count = v_n, total_hours = v_hours, total_value = v_value, expense_total = v_etotal where d.tenant_id = _tenant and d.id = v_id;
    insert into public.invoice_draft_events (tenant_id, draft_id, action, actor_id) values (_tenant, v_id, 'created', auth.uid());
    v_ids := v_ids || v_id;
  end loop;
  update public.invoice_batches set draft_count = cardinality(v_ids) where id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'repeat', false, 'drafts', to_jsonb(v_ids));
end $function$;

CREATE OR REPLACE FUNCTION public.guard_invoice_draft_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_basis text; v_fee numeric; v_billed numeric;
begin
  if tg_op = 'UPDATE' and new.status = 'void' and old.status <> 'void' then
    update public.invoice_draft_charges c set active = false where c.tenant_id = new.tenant_id and c.draft_id = new.id and c.active;
  end if;
  if new.status = 'void' then return null; end if;
  -- A draft that is not growing is left alone, so drafts made before the fee agreement can still be reviewed.
  if tg_op = 'UPDATE' and old.status <> 'void' and new.total_value + new.fee_total <= old.total_value + old.fee_total then return null; end if;
  select a.basis into v_basis from public.project_fee_agreements a where a.tenant_id = new.tenant_id and a.project_id = new.project_id;
  if not found or v_basis not in ('fixed', 'milestone', 'capped') then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_draft:' || new.tenant_id::text || ':' || new.project_id::text, 0));
  select c.agreed_fee into v_fee from public.project_commercials c where c.tenant_id = new.tenant_id and c.project_id = new.project_id;
  if v_fee is null then return null; end if;
  v_billed := public.fee_drafted(new.tenant_id, new.project_id);
  if v_billed > v_fee then
    raise exception 'FEE_CAP_EXCEEDED: % would take invoice drafts for % to % against an agreed fee of %; get the extra approved as a variation first', new.reference, new.project_reference, v_billed, v_fee using errcode = 'P0001';
  end if;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public.invoice_eligible(_tenant uuid, _from date, _to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_time boolean; v_projects jsonb := '[]'::jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: invoice preparation needs an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  perform public.invoice_check_range(_from, _to);
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  if v_time then
    select coalesce(jsonb_agg(jsonb_build_object(
        'project_id', p.id, 'reference', p.reference, 'name', p.name, 'client_id', p.client_id, 'client_name', c.name,
        'agreed_fee', pc.agreed_fee,
        'drafted_value', public.fee_drafted(_tenant, p.id),
        'time_rule', (select jsonb_build_object('mode', f.mode, 'basis', f.basis, 'unit_rate', f.unit_rate, 'hours_per_day', f.hours_per_day) from public.fee_time_rule(_tenant, p.id) f),
        'lines', x.lines) order by p.reference, p.id), '[]'::jsonb) into v_projects
    from (
      select e.project_id, jsonb_agg(jsonb_build_object(
          'line_id', e.line_id, 'employee_id', e.employee_id, 'employee_name', e.employee_name, 'work_date', e.work_date,
          'hours', e.hours, 'rate', e.rate, 'narrative', e.narrative, 'value', e.value, 'rate_basis', e.rate_basis,
          'exported_before', exists (select 1 from public.invoice_draft_lines dl
            join public.invoice_draft_exports ex on ex.tenant_id = dl.tenant_id and ex.draft_id = dl.draft_id
            where dl.tenant_id = _tenant and dl.timesheet_line_id = e.line_id)
        ) order by e.work_date, e.employee_name, e.line_id) as lines
      from public.invoice_priced_lines(_tenant, null, _from, _to) e
      group by e.project_id) x
    join public.projects p on p.tenant_id = _tenant and p.id = x.project_id
    left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
    left join public.project_commercials pc on pc.tenant_id = p.tenant_id and pc.project_id = p.id;
  end if;
  return jsonb_build_object('from', _from, 'to', _to, 'time_enabled', v_time, 'projects', v_projects);
end $function$;

CREATE OR REPLACE FUNCTION public.billing_candidates(_tenant uuid, _from date, _to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v jsonb; v_time boolean;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: billing needs an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _from is null or _to is null or _to < _from or _to - _from > 366 then raise exception 'INVOICE_RANGE: choose a period of up to a year' using errcode = 'P0001'; end if;
  v_time := coalesce(public.module_enabled(_tenant, 'timesheets'), false);
  if not v_time then return jsonb_build_object('time_enabled', false, 'projects', '[]'::jsonb); end if;
  with tl as (
    select l.id, l.project_id, t.employee_id, e.full_name, l.work_date, l.actual_hours, l.client_narrative, l.activity,
           case f.mode when 'agreed_hourly' then f.unit_rate when 'agreed_day' then round(f.unit_rate / f.hours_per_day, 2) else r.charge_out_rate end as charge_out_rate,
           case f.mode when 'agreed_hourly' then round(l.actual_hours * f.unit_rate, 2) when 'agreed_day' then round(l.actual_hours * f.unit_rate / f.hours_per_day, 2)
                else round(l.actual_hours * r.charge_out_rate, 2) end as value,
           case when f.mode in ('agreed_hourly', 'agreed_day') then f.mode else 'employee' end as rate_basis,
           not public.client_cleared(l.tenant_id, l.project_id, 'time', l.id) as held
    from public.timesheet_lines l
    join public.timesheets t on t.tenant_id = l.tenant_id and t.id = l.timesheet_id
    join public.employees e on e.tenant_id = t.tenant_id and e.id = t.employee_id
    left join lateral (select er.charge_out_rate from public.employee_rates er
      where er.tenant_id = l.tenant_id and er.employee_id = t.employee_id and er.effective_from <= l.work_date order by er.effective_from desc limit 1) r on true
    left join lateral public.fee_time_rule(l.tenant_id, l.project_id) f on true
    where l.tenant_id = _tenant and t.status = 'approved' and l.kind = 'project_chargeable' and l.actual_hours > 0 and l.work_date between _from and _to
      and not exists (select 1 from public.invoice_draft_lines d where d.tenant_id = _tenant and d.timesheet_line_id = l.id and d.active)),
  ex as (
    select x.id, x.project_id, e.full_name, x.expense_date, x.category, x.details, x.recharge_amount, x.receipt_path is not null as has_receipt,
           not public.client_cleared(x.tenant_id, x.project_id, 'expense', x.id) as held
    from public.expenses x
    join public.employees e on e.tenant_id = x.tenant_id and e.id = x.employee_id
    where x.tenant_id = _tenant and x.status = 'approved' and x.rechargeable and x.project_id is not null and x.expense_date between _from and _to
      and not exists (select 1 from public.invoice_draft_expenses d where d.tenant_id = _tenant and d.expense_id = x.id and d.active))
  select coalesce(jsonb_agg(jsonb_build_object(
      'project_id', p.id, 'reference', p.reference, 'name', p.name, 'client_id', p.client_id, 'client_name', c.name,
      'time_rule', (select jsonb_build_object('mode', f.mode, 'basis', f.basis, 'unit_rate', f.unit_rate, 'hours_per_day', f.hours_per_day) from public.fee_time_rule(_tenant, p.id) f),
      'po_reference', coalesce((select d.po_reference from public.invoice_drafts d where d.tenant_id = _tenant and d.project_id = p.id and d.status <> 'void' and d.po_reference <> ''
                                order by d.created_at desc limit 1), ''),
      'time', coalesce((select jsonb_agg(jsonb_build_object('id', tl.id, 'employee_id', tl.employee_id, 'person', tl.full_name, 'date', tl.work_date, 'hours', tl.actual_hours,
                 'rate', tl.charge_out_rate, 'value', tl.value, 'rate_basis', tl.rate_basis, 'narrative', tl.client_narrative, 'activity', tl.activity, 'held', tl.held) order by tl.work_date, tl.full_name, tl.id)
               from tl where tl.project_id = p.id), '[]'::jsonb),
      'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', ex.id, 'person', ex.full_name, 'date', ex.expense_date, 'category', ex.category, 'details', ex.details,
                 'amount', ex.recharge_amount, 'has_receipt', ex.has_receipt, 'held', ex.held) order by ex.expense_date, ex.full_name, ex.id)
               from ex where ex.project_id = p.id), '[]'::jsonb))
    order by c.name nulls last, p.reference, p.id), '[]'::jsonb) into v
  from public.projects p
  left join public.clients c on c.tenant_id = p.tenant_id and c.id = p.client_id
  where p.tenant_id = _tenant and (exists (select 1 from tl where tl.project_id = p.id) or exists (select 1 from ex where ex.project_id = p.id));
  return jsonb_build_object('time_enabled', true, 'projects', v);
end $function$;

CREATE OR REPLACE FUNCTION public.generate_final_invoice(_tenant uuid, _draft uuid, _expected_version integer, _request_id uuid, _bill_to text, _vat_rate numeric, _expected_gross numeric, _confirm boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d public.invoice_drafts; s public.invoice_settings; f record; m jsonb; v_no text; v_snap jsonb; v_id uuid; v_bill text := btrim(coalesce(_bill_to, '')); v_business text;
begin
  if not public.finance_admin(_tenant) then raise exception 'NOT_AUTHORISED: invoices need an Owner/Admin with Commercial switched on' using errcode = 'P0001'; end if;
  if _request_id is null then raise exception 'INVOICE_REQUEST: the request is incomplete' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('final_invoice:' || _tenant::text, 0));
  select x.id, x.invoice_number, x.draft_id into f from public.final_invoices x where x.tenant_id = _tenant and x.request_id = _request_id;
  if found then
    if f.draft_id <> _draft then raise exception 'INVOICE_REQUEST: that request was used for another draft' using errcode = 'P0001'; end if;
    return jsonb_build_object('id', f.id, 'invoice_number', f.invoice_number, 'repeat', true);
  end if;
  if not coalesce(_confirm, false) then raise exception 'FINAL_CONFIRM: confirm that the invoice should be created' using errcode = 'P0001'; end if;
  select * into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft for update;
  if not found then raise exception 'INVOICE_NOT_FOUND: that draft no longer exists' using errcode = 'P0001'; end if;
  if d.status <> 'reviewed' then raise exception 'FINAL_NOT_REVIEWED: only a reviewed draft that has not been voided can become an invoice' using errcode = 'P0001'; end if;
  if _expected_version is null or d.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if exists (select 1 from public.final_invoices x where x.tenant_id = _tenant and x.draft_id = _draft and x.cancelled_at is null) then
    raise exception 'FINAL_EXISTS: a final invoice was already created from this draft' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and i.draft_id = _draft and i.cancelled_at is null) then
    raise exception 'FINAL_ALREADY_ISSUED: this draft is already recorded in Cash as an invoice issued by hand' using errcode = 'P0001';
  end if;
  select * into s from public.invoice_settings x where x.tenant_id = _tenant for update;
  if not found or s.legal_name = '' or s.address = '' then raise exception 'FINAL_SETTINGS: enter the business invoice details first' using errcode = 'P0001'; end if;
  if s.numbering_confirmed_at is null then raise exception 'FINAL_NUMBERING: confirm the next invoice number first' using errcode = 'P0001'; end if;
  if char_length(v_bill) < 5 or char_length(v_bill) > 600 then raise exception 'FINAL_BILL_TO: enter the client''s billing name and address' using errcode = 'P0001'; end if;
  if _vat_rate is not null and (_vat_rate < 0 or _vat_rate > 100 or _vat_rate <> round(_vat_rate, 2)) then raise exception 'INVOICE_VAT: enter the VAT rate as a percentage' using errcode = 'P0001'; end if;
  if d.vat_rate is not null and _vat_rate is not null and _vat_rate <> d.vat_rate then
    raise exception 'FINAL_VAT_CHANGED: this draft was made at % percent VAT, which cannot be changed here', d.vat_rate using errcode = 'P0001';
  end if;
  m := public.invoice_draft_money(_tenant, _draft, _vat_rate);
  if not (m->>'consistent')::boolean then raise exception 'FINAL_INCONSISTENT: this draft''s totals do not equal its lines' using errcode = 'P0001'; end if;
  if m->>'vat_rate' is null then raise exception 'FINAL_VAT_UNSET: choose the VAT rate; no rate is not the same as 0 percent' using errcode = 'P0001'; end if;
  if (m->>'net')::numeric <= 0 then raise exception 'FINAL_EMPTY: there is nothing to invoice on this draft' using errcode = 'P0001'; end if;
  if (m->>'vat')::numeric > 0 and s.vat_number = '' then raise exception 'FINAL_VAT_NUMBER: add the business VAT number before charging VAT' using errcode = 'P0001'; end if;
  if _expected_gross is null or round(_expected_gross, 2) <> (m->>'gross')::numeric then
    raise exception 'FINAL_MISMATCH: the total shown does not match the draft; refresh and check it again' using errcode = 'P0001';
  end if;
  v_no := public.final_invoice_number(s.number_prefix, s.next_number);
  if exists (select 1 from public.final_invoices x where x.tenant_id = _tenant and lower(x.invoice_number) = lower(v_no))
     or exists (select 1 from public.issued_invoices i where i.tenant_id = _tenant and lower(i.invoice_number) = lower(v_no))
     or exists (select 1 from public.invoice_draft_exports e where e.tenant_id = _tenant and lower(e.xero_invoice_number) = lower(v_no)) then
    raise exception 'FINAL_NUMBER_USED: % is already recorded for another invoice; confirm a higher next number', v_no using errcode = 'P0001';
  end if;
  select t.business_name into v_business from public.tenants t where t.id = _tenant;
  v_snap := jsonb_build_object(
    'invoice_number', v_no, 'draft_reference', d.reference, 'issue_date', d.invoice_date, 'due_date', d.due_date,
    'business', jsonb_build_object('name', v_business, 'legal_name', s.legal_name, 'address', s.address, 'company_number', s.company_number, 'vat_number', s.vat_number,
      'payment_details', s.payment_details, 'terms', s.terms),
    'bill_to', jsonb_build_object('client_name', d.client_name, 'address', v_bill),
    'project', jsonb_build_object('reference', d.project_reference, 'name', d.project_name),
    'po_reference', d.po_reference, 'period_from', d.period_from, 'period_to', d.period_to,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('date', l.work_date, 'person', l.employee_name, 'hours', l.hours, 'rate', l.rate, 'value', l.value, 'narrative', l.narrative, 'rate_basis', l.rate_basis, 'day_rate', l.day_rate, 'hours_per_day', l.hours_per_day)
      order by l.work_date, l.employee_name, l.id) from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = _draft), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('date', e.expense_date, 'category', e.category, 'details', e.details, 'amount', e.amount)
      order by e.expense_date, e.id) from public.invoice_draft_expenses e where e.tenant_id = _tenant and e.draft_id = _draft), '[]'::jsonb),
    'charges', coalesce((select jsonb_agg(jsonb_build_object('label', c.label, 'kind', c.kind, 'amount', c.amount)
      order by c.created_at, c.id) from public.invoice_draft_charges c where c.tenant_id = _tenant and c.draft_id = _draft), '[]'::jsonb),
    'money', m - 'consistent' - 'expense_lines' - 'fee_lines');
  update public.invoice_settings x set next_number = x.next_number + 1, updated_at = now(), version = x.version + 1 where x.tenant_id = _tenant;
  insert into public.final_invoices (tenant_id, draft_id, request_id, invoice_number, number_prefix, number_seq, client_id, issue_date, due_date, net, vat_rate, vat, gross, snapshot, snapshot_sha256, generated_by)
  values (_tenant, _draft, _request_id, v_no, s.number_prefix, s.next_number, d.client_id, d.invoice_date, d.due_date, (m->>'net')::numeric, (m->>'vat_rate')::numeric, (m->>'vat')::numeric,
    (m->>'gross')::numeric, v_snap, encode(sha256(convert_to(v_snap::text, 'UTF8')), 'hex'), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'invoice_number', v_no, 'repeat', false);
end $function$;
