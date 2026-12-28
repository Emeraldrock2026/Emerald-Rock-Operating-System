-- Undoes drizzle/migrations/0127_xero_owner_only_management.sql. Removes only what it added:
-- the inserted lines in ten function definitions, seven read rules, one helper, and restores one grant.
-- No data is touched. Run in one transaction.
do $patch$
declare r record; v_def text; v_hits integer;
begin
  for r in
    select * from (values
      ('cash_position', E' and public.xero_named_reader(_tenant);\n', E';\n'),
      ('cash_position', E'  from public.xero_cash_items(_tenant) x where public.xero_named_reader(_tenant);\n', E'  from public.xero_cash_items(_tenant) x;\n'),
      ('cash_position', E', ''restricted'', not public.xero_named_reader(_tenant));\n', E');\n'),
      ('select_xero_invoices_for_cash', E'  perform public.xero_owner_guard(_tenant);\n', ''),
      ('set_xero_cash_expected_date',   E'  perform public.xero_owner_guard(_tenant);\n', ''),
      ('remove_xero_cash_selection',    E'  perform public.xero_owner_guard(_tenant);\n', ''),
      ('set_xero_contact_link',         E'  perform public.xero_owner_guard(_tenant);\n', ''),
      ('set_xero_write_opt_in',         E'  perform public.xero_owner_guard(_tenant);\n', ''),
      ('set_xero_write_settings',       E'  perform public.xero_owner_guard(_tenant);\n', ''),
      ('xero_push_release',             E'  perform public.xero_owner_guard(_tenant);\n', '')
    ) as t(fn, old_text, new_text)
  loop
    select replace(pg_get_functiondef(p.oid), E'\r\n', E'\n') into v_def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    v_hits := (length(v_def) - length(replace(v_def, r.old_text, ''))) / length(r.old_text);
    if v_hits <> 1 then raise exception 'rollback: % does not contain the expected text exactly once (found %)', r.fn, v_hits; end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $patch$;
grant execute on function public.xero_write_ready(uuid) to authenticated;
drop policy if exists "Only the verified owner reads Xero policy acceptances" on public.xero_assents;
drop policy if exists "Only the verified owner reads the Xero audit trail" on public.xero_audit_events;
drop policy if exists "Only the verified owner reads Xero contacts" on public.xero_contact_links;
drop policy if exists "Only the verified owner reads Xero invoice pushes" on public.xero_invoice_pushes;
drop policy if exists "Only the verified owner reads Xero request limits" on public.xero_limits;
drop policy if exists "Only the verified owner reads Xero request usage" on public.xero_request_usage;
drop policy if exists "Only the verified owner reads Xero invoice settings" on public.xero_write_settings;
drop function if exists public.xero_owner_guard(uuid);
