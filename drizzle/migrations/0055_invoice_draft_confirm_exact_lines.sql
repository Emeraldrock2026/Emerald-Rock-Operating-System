-- Review finding: the stale-preview check compared totals only. This wrapper confirms the draft and then refuses it
-- (rolling the whole call back) unless the time entries placed on it are exactly the ones the preview showed.
create or replace function public.confirm_invoice_draft(
  _tenant uuid, _project uuid, _from date, _to date, _invoice_date date, _due_date date, _po_reference text, _note text,
  _overrides jsonb, _expected_lines integer, _expected_hours numeric, _expected_value numeric, _request_id uuid, _expected_line_ids uuid[])
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_id uuid; v_existed boolean;
begin
  select exists (select 1 from public.invoice_drafts d where d.tenant_id = _tenant and d.request_id = _request_id) into v_existed;
  v_id := public.create_invoice_draft(_tenant, _project, _from, _to, _invoice_date, _due_date, _po_reference, _note,
    _overrides, _expected_lines, _expected_hours, _expected_value, _request_id);
  if not coalesce(v_existed, false) then
    if _expected_line_ids is null
       or exists (select l.timesheet_line_id from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = v_id
                  except select unnest(_expected_line_ids))
       or exists (select unnest(_expected_line_ids)
                  except select l.timesheet_line_id from public.invoice_draft_lines l where l.tenant_id = _tenant and l.draft_id = v_id) then
      raise exception 'STALE_PREVIEW: the hours available changed since the preview; check it again' using errcode = 'P0001';
    end if;
  end if;
  return v_id;
end $$;
revoke execute on function public.confirm_invoice_draft(uuid, uuid, date, date, date, date, text, text, jsonb, integer, numeric, numeric, uuid, uuid[]) from public, anon;
grant execute on function public.confirm_invoice_draft(uuid, uuid, date, date, date, date, text, text, jsonb, integer, numeric, numeric, uuid, uuid[]) to authenticated, service_role;