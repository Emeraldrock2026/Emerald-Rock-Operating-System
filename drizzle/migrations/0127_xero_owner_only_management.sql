-- Only the verified owner of a business manages Xero or sees anything that came from it.
--
-- Follows 0126 (owner-only reads of the Xero connection, refresh runs, invoice and payment copies and chosen balances).
-- This closes what 0126 stated it did not cover: database functions that run with their owner's rights and so were
-- not held back by those read rules, and the remaining Xero tables.
--
-- "Verified owner" is tenants.owner_user_id (migration 0117), who must also be an active Owner/Admin with Commercial
-- on. No role, membership, table, column or row is changed. Nobody gains access.
--
-- 1. xero_owner_guard(): refuses anyone who is not that person.
-- 2. cash_position(): another Owner/Admin still gets the cash forecast, but with no Xero connection details, no chosen
--    Xero balances and no Xero payment total; the answer says the Xero part was withheld ("restricted": true).
-- 3. Choosing, re-dating and removing Xero balances for the forecast, Xero contact links, Xero invoice settings, the
--    draft-creation switch and releasing a Xero push record: verified owner only.
-- 4. The remaining Xero tables (acceptances, audit trail, contact links, push records, request limits and usage,
--    invoice settings) are readable by the verified owner only.
--
-- Existing functions are changed by inserting one line into their installed definition, so every later rule already
-- in them is kept. Each insertion must match exactly once or the whole change is refused.
--
-- Left as it is, deliberately: the rule that stops an invoice being recorded by hand when its number is already
-- counted from Xero (guard_issued_vs_xero). It protects the forecast from double counting for everyone. Another
-- Owner/Admin who types such a number is refused with a message saying so, which confirms that one number they
-- already typed is followed from Xero; it shows no amount, customer or date.

create function public.xero_owner_guard(_tenant uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(public.xero_named_reader(_tenant), false) then
    raise exception 'XERO_NOT_NAMED: only the verified owner of this business manages Xero' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.xero_owner_guard(uuid) from public, anon;
grant execute on function public.xero_owner_guard(uuid) to authenticated, service_role;
comment on function public.xero_owner_guard(uuid) is 'Raises XERO_NOT_NAMED unless the caller is the verified owner of the business and an active Owner/Admin with Commercial on.';

do $patch$
declare
  r record; v_def text; v_new text; v_hits integer;
begin
  for r in
    select * from (values
      ('cash_position',
       E'  select * into c from public.xero_connections x where x.tenant_id = _tenant;\n',
       E'  select * into c from public.xero_connections x where x.tenant_id = _tenant and public.xero_named_reader(_tenant);\n'),
      ('cash_position',
       E'  from public.xero_cash_items(_tenant) x;\n',
       E'  from public.xero_cash_items(_tenant) x where public.xero_named_reader(_tenant);\n'),
      ('cash_position',
       E'    ''paid_after_balance'', v_paid, ''items'', v_items);\n',
       E'    ''paid_after_balance'', v_paid, ''items'', v_items, ''restricted'', not public.xero_named_reader(_tenant));\n'),
      ('select_xero_invoices_for_cash', E'begin\n  perform public.cash_guard(_tenant);\n', E'begin\n  perform public.cash_guard(_tenant);\n  perform public.xero_owner_guard(_tenant);\n'),
      ('set_xero_cash_expected_date',   E'begin\n  perform public.cash_guard(_tenant);\n', E'begin\n  perform public.cash_guard(_tenant);\n  perform public.xero_owner_guard(_tenant);\n'),
      ('remove_xero_cash_selection',    E'begin\n  perform public.cash_guard(_tenant);\n', E'begin\n  perform public.cash_guard(_tenant);\n  perform public.xero_owner_guard(_tenant);\n'),
      ('set_xero_contact_link',   E'begin\n  if not public.finance_admin(_tenant) then', E'begin\n  perform public.xero_owner_guard(_tenant);\n  if not public.finance_admin(_tenant) then'),
      ('set_xero_write_opt_in',   E'begin\n  if not public.finance_admin(_tenant) then', E'begin\n  perform public.xero_owner_guard(_tenant);\n  if not public.finance_admin(_tenant) then'),
      ('set_xero_write_settings', E'begin\n  if not public.finance_admin(_tenant) then', E'begin\n  perform public.xero_owner_guard(_tenant);\n  if not public.finance_admin(_tenant) then'),
      ('xero_push_release',       E'begin\n  if not public.finance_admin(_tenant) then', E'begin\n  perform public.xero_owner_guard(_tenant);\n  if not public.finance_admin(_tenant) then')
    ) as t(fn, old_text, new_text)
  loop
    if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn) <> 1 then
      raise exception 'xero_owner_only_management: expected exactly one function named %', r.fn;
    end if;
    select replace(pg_get_functiondef(p.oid), E'\r\n', E'\n') into v_def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    v_hits := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if v_hits <> 1 then
      raise exception 'xero_owner_only_management: % does not contain the expected text exactly once (found %)', r.fn, v_hits;
    end if;
    v_new := replace(v_def, r.old_text, r.new_text);
    execute v_new;
  end loop;
end $patch$;

-- A yes/no about the draft-creation switch is part of managing Xero; the server-side push step still reads it.
revoke execute on function public.xero_write_ready(uuid) from public, anon, authenticated;

create policy "Only the verified owner reads Xero policy acceptances" on public.xero_assents
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads the Xero audit trail" on public.xero_audit_events
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero contacts" on public.xero_contact_links
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero invoice pushes" on public.xero_invoice_pushes
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero request limits" on public.xero_limits
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero request usage" on public.xero_request_usage
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
create policy "Only the verified owner reads Xero invoice settings" on public.xero_write_settings
  as restrictive for select to authenticated using ((select public.xero_named_reader(tenant_id)));
