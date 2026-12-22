-- A new enquiry takes its official reference the moment it is logged: one transaction, so an enquiry is never saved
-- without its number on the numbering standard, and a retry with the same request id neither duplicates the enquiry nor
-- issues a second number. Businesses without the standard keep unnumbered enquiries. Existing records are not touched.
create or replace function public.receive_enquiry(_tenant uuid, _data jsonb, _request_id uuid, _sector text default null, _service text default null, _number uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; o public.opportunities; v_ref text; v_standard boolean;
begin
  perform public.bd_guard(_tenant);
  v_standard := exists (select 1 from public.project_numbering_settings x where x.tenant_id = _tenant);
  v_id := public.save_opportunity(_tenant, _data, _request_id);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = v_id;
  v_ref := o.reference;
  if v_standard and v_ref is null then
    v_ref := public.reserve_opportunity_number(_tenant, v_id, _sector, _service, o.version, _number);
  end if;
  return jsonb_build_object('id', v_id, 'reference', v_ref);
end $$;
revoke all on function public.receive_enquiry(uuid, jsonb, uuid, text, text, uuid) from public, anon;
grant execute on function public.receive_enquiry(uuid, jsonb, uuid, text, text, uuid) to authenticated, service_role;