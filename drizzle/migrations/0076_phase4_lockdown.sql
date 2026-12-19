create function pg_temp.patch_fn(_fn regprocedure, _from text, _to text) returns void language plpgsql as $$
declare d text;
begin
  d := pg_get_functiondef(_fn);
  if position(_from in d) = 0 then raise exception 'patch target not found in %: %', _fn, _from; end if;
  execute replace(d, _from, _to);
end $$;

do $$
declare tb text;
begin
  foreach tb in array array['expense_settings', 'expenses', 'expense_events', 'project_client_approval', 'client_reviews', 'client_review_items', 'client_approval_events',
    'invoice_batches', 'invoice_draft_expenses', 'xero_write_settings', 'xero_contact_links', 'xero_invoice_pushes'] loop
    execute format('revoke all on public.%I from anon', tb);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', tb);
  end loop;
end $$;
revoke select on public.client_reviews, public.client_review_items from authenticated;
grant select (id, tenant_id, project_id, period_from, period_to, expires_at, status, snapshot, manager_note, item_count, total_hours, expense_total,
  decided_at, decided_name, decision_note, revoked_at, revoke_reason, created_at, created_by) on public.client_reviews to authenticated;

select pg_temp.patch_fn('public.create_invoice_batch(uuid,uuid,date,date,numeric,jsonb)'::regprocedure,
  'and public.client_cleared(_tenant, x.project_id, ''expense'', x.id)',
  'and public.client_cleared(_tenant, x.project_id, ''expense'', x.id) and not exists (select 1 from public.invoice_draft_expenses de where de.tenant_id = _tenant and de.expense_id = x.id and de.active)');