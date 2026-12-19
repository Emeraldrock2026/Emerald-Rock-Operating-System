create or replace function public.set_cash_opening_balance(_tenant uuid, _date date, _amount numeric, _note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.cash_guard(_tenant);
  -- One at a time per business, so "latest entry" is never ambiguous.
  perform pg_advisory_xact_lock(hashtextextended('cash_balance:' || _tenant::text, 0));
  if _date is null or _date > public.cash_today(_tenant) then
    raise exception 'CASH_DATE: the balance date cannot be in the future' using errcode = 'P0001';
  end if;
  if _amount is null or abs(_amount) > 99999999999.99 or round(_amount, 2) <> _amount then
    raise exception 'CASH_AMOUNT: enter the balance in pounds and pence' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then raise exception 'CASH_TEXT: keep notes to 500 characters' using errcode = 'P0001'; end if;
  insert into public.cash_balances (tenant_id, balance_date, amount, note, recorded_by, recorded_at)
  values (_tenant, _date, _amount, v_note, auth.uid(), clock_timestamp()) returning id into v_id;
  return v_id;
end $$;