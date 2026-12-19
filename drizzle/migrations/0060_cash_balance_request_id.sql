alter table public.cash_balances add column request_id uuid;
create unique index cash_balances_request_key on public.cash_balances (tenant_id, request_id) where request_id is not null;

create or replace function public.set_cash_opening_balance(_tenant uuid, _date date, _amount numeric, _note text, _request_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_note text := btrim(coalesce(_note, ''));
begin
  perform public.cash_guard(_tenant);
  if _request_id is null then raise exception 'CASH_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cash_balance:' || _tenant::text, 0));
  select b.id into v_id from public.cash_balances b where b.tenant_id = _tenant and b.request_id = _request_id;
  if found then return v_id; end if;
  if _date is null or _date > public.cash_today(_tenant) then
    raise exception 'CASH_DATE: the balance date cannot be in the future' using errcode = 'P0001';
  end if;
  if _amount is null or abs(_amount) > 99999999999.99 or round(_amount, 2) <> _amount then
    raise exception 'CASH_AMOUNT: enter the balance in pounds and pence' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then raise exception 'CASH_TEXT: keep notes to 500 characters' using errcode = 'P0001'; end if;
  insert into public.cash_balances (tenant_id, balance_date, amount, note, recorded_by, recorded_at, request_id)
  values (_tenant, _date, _amount, v_note, auth.uid(), clock_timestamp(), _request_id) returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.set_cash_opening_balance(uuid, date, numeric, text, uuid) from public, anon;
grant execute on function public.set_cash_opening_balance(uuid, date, numeric, text, uuid) to authenticated, service_role;
-- The earlier form without a request id is retired.
revoke execute on function public.set_cash_opening_balance(uuid, date, numeric, text) from public, anon, authenticated;
comment on function public.set_cash_opening_balance(uuid, date, numeric, text) is 'DEPRECATED: replaced by the form that takes _request_id';