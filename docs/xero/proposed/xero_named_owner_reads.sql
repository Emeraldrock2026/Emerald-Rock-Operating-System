-- PROPOSED, NOT APPLIED. Outside migration history until Dan approves it (preview and published share one database).
-- Narrows who may READ what was imported from Xero to the business's verified owner. Additive only: two functions, five
-- restrictive policies and one trigger. It changes no table, column, row, existing policy, existing function or grant.
--
-- Today the stored Xero copy can be read by any active Owner/Admin of the business with Commercial on
-- (finance_admin). The server already limits signing in, confirming the organisation and refreshing to one named
-- owner; this makes direct reads of the imported rows match. A restrictive policy is ANDed with the existing
-- permissive one, so nobody gains access and the existing rule still applies in full.
--
-- "Verified owner" is the person recorded on tenants.owner_user_id (migration 0117), which only the server or a
-- platform migration can set. No role or membership is changed.
--
-- NOT covered (stated limitation): functions that run with their owner's rights and check finance_admin themselves,
-- namely cash_position(), select_xero_invoices_for_cash(), set_xero_cash_expected_date() and
-- remove_xero_cash_selection(). Another Owner/Admin with Commercial on would still see chosen Xero balances inside the
-- cash forecast and could choose or remove them. Closing that means replacing those functions, which is a larger,
-- separate change and is deliberately not attempted here.

create function public.xero_named_reader(_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.finance_admin(_tenant)
    and exists (select 1 from public.tenants t where t.id = _tenant and t.owner_user_id = auth.uid()), false)
$$;
revoke execute on function public.xero_named_reader(uuid) from public, anon;
grant execute on function public.xero_named_reader(uuid) to authenticated, service_role;
comment on function public.xero_named_reader(uuid) is 'True only for the verified owner of the business who is also an active Owner/Admin with Commercial on. Never null.';

create policy "Only the verified owner reads the Xero connection" on public.xero_connections
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero refresh runs" on public.xero_sync_runs
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero invoice copies" on public.xero_invoice_snapshots
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero payment copies" on public.xero_payment_snapshots
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero balances chosen for the forecast" on public.xero_cash_selections
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));

-- Acceptance of the ordinary notice can be recorded only for the verified owner of the business. The app's server
-- already refuses anyone else before it asks; this makes the database refuse too, however record_xero_assent() is
-- reached. Additive: one trigger function and one trigger. record_xero_assent(), xero_gate() and the pilot's separate
-- store are untouched. With no verified owner recorded, nobody's acceptance can be recorded (fail closed).
create function public.xero_assent_owner_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(exists (select 1 from public.tenants t where t.id = new.tenant_id and t.owner_user_id = new.user_id), false) then
    raise exception 'XERO_NOT_NAMED: acceptance is recorded only for the verified owner of this business' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.xero_assent_owner_guard() from public, anon, authenticated;
create trigger xero_assents_owner_guard before insert on public.xero_assents
  for each row execute function public.xero_assent_owner_guard();
