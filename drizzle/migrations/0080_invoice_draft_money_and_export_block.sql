create function pg_temp.patch_fn(_fn regprocedure, _from text, _to text) returns void language plpgsql as $$
declare d text;
begin
  d := pg_get_functiondef(_fn);
  if position(_from in d) = 0 then raise exception 'patch target not found in %: %', _fn, _from; end if;
  execute replace(d, _from, _to);
end $$;

-- The one money calculation for a draft, mirrored by src/lib/domain/invoice-money.ts. Labour (total_value) and expenses (expense_total)
-- are stored apart; VAT applies to their sum. A null rate is "not stated" (no VAT, no gross); 0 is a stated rate.
-- _vat_rate is used only when the draft has no rate of its own. consistent = stored totals equal the frozen lines to the penny.
create function public.invoice_draft_money(_tenant uuid, _draft uuid, _vat_rate numeric default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d record; v_lines numeric; v_exp numeric; v_expn integer; v_net numeric; v_rate numeric; v_vat numeric;
begin
  select x.total_value, x.expense_total, x.vat_rate into d from public.invoice_drafts x where x.tenant_id = _tenant and x.id = _draft;
  if not found then return null; end if;
  select coalesce(sum(l.value), 0) into v_lines from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = _draft;
  select coalesce(sum(e.amount), 0), count(*) into v_exp, v_expn from public.invoice_draft_expenses e where e.tenant_id = _tenant and e.draft_id = _draft;
  v_net := d.total_value + d.expense_total;
  v_rate := coalesce(d.vat_rate, _vat_rate);
  v_vat := case when v_rate is null then null else round(v_net * v_rate / 100, 2) end;
  return jsonb_build_object('labour', d.total_value, 'expenses', d.expense_total, 'net', v_net, 'vat_rate', v_rate, 'vat', v_vat, 'gross', v_net + v_vat,
    'expense_lines', v_expn, 'consistent', v_lines = d.total_value and v_exp = d.expense_total);
end $$;
revoke execute on function public.invoice_draft_money(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.invoice_draft_money(uuid, uuid, numeric) to service_role;

-- The manual CSV carries time lines only: refuse a draft with recharges, or one whose totals don't equal its lines.
select pg_temp.patch_fn('public.record_invoice_export(uuid,uuid,integer,text,text,text,text,text,integer,numeric,boolean)'::regprocedure,
  'v_lines jsonb;', 'v_lines jsonb; v_money jsonb;');
select pg_temp.patch_fn('public.record_invoice_export(uuid,uuid,integer,text,text,text,text,text,integer,numeric,boolean)'::regprocedure,
  '  if _row_count is null or _row_count < 1',
  E'  v_money := public.invoice_draft_money(_tenant, _draft);\n  if not (v_money->>''consistent'')::boolean then\n    raise exception ''EXPORT_INCONSISTENT: this draft''''s totals do not equal its lines, so no file can be prepared'' using errcode = ''P0001'';\n  end if;\n  if (v_money->>''expenses'')::numeric > 0 or (v_money->>''expense_lines'')::integer > 0 then\n    raise exception ''EXPORT_HAS_EXPENSES: this draft includes recharged expenses, which the manual CSV cannot carry'' using errcode = ''P0001'';\n  end if;\n  if _row_count is null or _row_count < 1');