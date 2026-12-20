-- The manual Xero file needs to know which time lines are at an agreed day rate, so its rows can equal the draft to the penny.
CREATE OR REPLACE FUNCTION public.record_invoice_export(_tenant uuid, _draft uuid, _expected_version integer, _xero_invoice_number text, _xero_contact_name text, _account_code text, _tax_type text, _reference text, _row_count integer, _total_value numeric, _confirm_repeat boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d public.invoice_drafts; v_prior integer; v_id uuid; v_lines jsonb; v_money jsonb;
begin
  if not public.finance_admin(_tenant) then
    raise exception 'NOT_AUTHORISED: exports need an Owner/Admin with Commercial switched on' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('invoice_export:' || _tenant::text, 0));
  select * into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft for update;
  if not found then
    raise exception 'INVOICE_NOT_FOUND: that draft no longer exists' using errcode = 'P0001';
  end if;
  if d.status <> 'reviewed' then
    raise exception 'EXPORT_NOT_REVIEWED: only a reviewed draft that has not been voided can be exported' using errcode = 'P0001';
  end if;
  if _expected_version is null or d.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if not public.invoice_export_text_ok(_xero_invoice_number, 50, true) or not public.invoice_export_text_ok(_xero_contact_name, 255, true)
     or not public.invoice_export_text_ok(_account_code, 20, true) or not public.invoice_export_text_ok(_tax_type, 100, true)
     or not public.invoice_export_text_ok(_reference, 255, false) then
    raise exception 'EXPORT_TEXT: the contact name, invoice number, account code and tax type are needed, without line breaks, and cannot start with = + - or @' using errcode = 'P0001';
  end if;
  if lower(_xero_invoice_number) = lower(d.reference) then
    raise exception 'EXPORT_NUMBER_INTERNAL: the Xero invoice number must be different from the internal draft reference' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoice_draft_exports e where e.tenant_id = _tenant
             and lower(e.xero_invoice_number) = lower(_xero_invoice_number) and e.draft_id <> _draft) then
    raise exception 'EXPORT_NUMBER_USED: that Xero invoice number was already used for another draft' using errcode = 'P0001';
  end if;
  v_money := public.invoice_draft_money(_tenant, _draft);
  if not (v_money->>'consistent')::boolean then
    raise exception 'EXPORT_INCONSISTENT: this draft''s totals do not equal its lines, so no file can be prepared' using errcode = 'P0001';
  end if;
  if (v_money->>'expenses')::numeric > 0 or (v_money->>'expense_lines')::integer > 0 then
    raise exception 'EXPORT_HAS_EXPENSES: this draft includes recharged expenses, which the manual CSV cannot carry' using errcode = 'P0001';
  end if;
  if _row_count is null or _row_count < 1 or _row_count > d.line_count or _total_value is null or round(_total_value, 2) <> d.total_value then
    raise exception 'EXPORT_MISMATCH: the file does not add up to the draft; refresh and check it again' using errcode = 'P0001';
  end if;
  select count(*) into v_prior from public.invoice_draft_exports e where e.tenant_id = _tenant and e.draft_id = _draft;
  if v_prior > 0 and not coalesce(_confirm_repeat, false) then
    raise exception 'EXPORT_REPEAT: this draft has already been exported; confirm before exporting it again' using errcode = 'P0001';
  end if;
  insert into public.invoice_draft_exports (tenant_id, draft_id, xero_invoice_number, xero_contact_name, account_code, tax_type, reference,
    row_count, total_value, draft_version, repeat, exported_by)
  values (_tenant, _draft, _xero_invoice_number, _xero_contact_name, _account_code, _tax_type, coalesce(btrim(_reference), ''),
    _row_count, d.total_value, d.version, v_prior > 0, auth.uid())
  returning id into v_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'employee_id', l.employee_id, 'employee_name', l.employee_name, 'work_date', l.work_date,
      'hours', l.hours, 'rate', l.rate, 'value', l.value, 'rate_basis', l.rate_basis, 'day_rate', l.day_rate, 'hours_per_day', l.hours_per_day) order by l.work_date, l.employee_name, l.id), '[]'::jsonb) into v_lines
  from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = _draft and l.active;
  return jsonb_build_object('export_id', v_id, 'repeat', v_prior > 0,
    'draft', jsonb_build_object('reference', d.reference, 'project_reference', d.project_reference, 'project_name', d.project_name,
      'period_from', d.period_from, 'period_to', d.period_to, 'invoice_date', d.invoice_date, 'due_date', d.due_date,
      'total_hours', d.total_hours, 'total_value', d.total_value, 'version', d.version),
    'lines', v_lines);
end $function$;
