create or replace function public.receive_enquiry(_tenant uuid, _data jsonb, _request_id uuid, _sector text default null, _service text default null, _number uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; o public.opportunities; v_ref text; v_standard boolean; c public.commissions;
begin
  perform public.bd_guard(_tenant);
  v_standard := exists (select 1 from public.project_numbering_settings x where x.tenant_id = _tenant);
  v_id := public.save_opportunity(_tenant, _data, _request_id);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = v_id;
  v_ref := o.reference;
  if v_standard and v_ref is null then v_ref := public.reserve_opportunity_number(_tenant, v_id, _sector, _service, o.version, _number); end if;
  -- A newly received enquiry gets its workflow in the same transaction. A retry neither creates a second one nor overwrites a recorded action.
  c := public.commission_ensure(_tenant, v_id, null);
  if c.version = 1 and c.action = '' then
    update public.commissions x set action = coalesce(nullif(o.next_action, ''), public.commission_default_action(c.stage)), action_owner_id = o.owner_employee_id,
      action_due = coalesce(o.next_action_date, o.submission_deadline, public.tenant_today(_tenant) + 7) where x.tenant_id = _tenant and x.id = c.id;
  end if;
  return jsonb_build_object('id', v_id, 'reference', v_ref);
end $$;