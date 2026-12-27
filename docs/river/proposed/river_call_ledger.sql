-- PROPOSED ONLY. NOT APPLIED, NOT REVIEWED BY DAN. Outside migration history; never auto-applied. See docs/river/activation.md.
-- Server-side spending enforcement for River. Additive: nothing existing is rewritten. No AI is switched on by this file.
--
-- How it stops overspend: every AI call must first take a reservation here, inside one lock per business. A reservation always
-- charges the business's fixed worst-case cost of one call and is NEVER reduced or released, even when the call fails, is
-- stopped or is never sent. A reservation is refused unless charged-this-month + one more worst-case call fits inside the
-- owner's budget, and the budget itself fits inside a workspace AI usage limit that was confirmed outside the app.
-- So recorded charges are always >= real cost, and real cost can never pass the budget, provided the worst-case figure was
-- derived from the model's published price and the input/output bounds (re-derived whenever those bounds change).

-- 1. Three facts only a privileged, separately approved step may record. The app's own functions never write them.
alter table public.river_settings
  add column max_credits_per_call numeric constraint river_per_call check (max_credits_per_call > 0 and max_credits_per_call <= 1000),
  add column provider_limit_credits numeric constraint river_provider_limit check (provider_limit_credits > 0 and provider_limit_credits <= 1000000),
  add column provider_limit_verified_at timestamptz;

-- Changing the input or output bound makes the worst-case figure stale, so the verification is withdrawn until it is redone.
create function public.river_settings_reverify() returns trigger language plpgsql set search_path = public as $$
begin
  if (new.input_char_limit is distinct from old.input_char_limit or new.output_token_limit is distinct from old.output_token_limit)
     and new.provider_limit_verified_at is not distinct from old.provider_limit_verified_at then
    new.provider_limit_verified_at := null;
  end if;
  return new;
end $$;
create trigger river_settings_reverify before update on public.river_settings for each row execute function public.river_settings_reverify();
revoke execute on function public.river_settings_reverify() from public, anon, authenticated;

-- 2. One row per reserved call. Identifiers, amounts and token counts only: no question, context, answer, name or email.
create table public.river_calls (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  user_id uuid not null,
  month date not null,
  state text not null default 'reserved' constraint river_calls_state check (state in ('reserved', 'answered', 'failed', 'unknown', 'unsent')),
  charged_credits numeric not null constraint river_calls_charge check (charged_credits > 0),
  input_tokens integer constraint river_calls_in check (input_tokens >= 0),
  output_tokens integer constraint river_calls_out check (output_tokens >= 0),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index river_calls_month_idx on public.river_calls (tenant_id, month);
create index river_calls_user_idx on public.river_calls (user_id, tenant_id);
revoke all on public.river_calls from public, anon, authenticated;
grant select on public.river_calls to authenticated;
grant all on public.river_calls to service_role;
alter table public.river_calls enable row level security;
create policy "Only verified owner reads River usage" on public.river_calls for select to authenticated using ((select public.river_owner(tenant_id)));

create function public.river_month() returns date language sql stable set search_path = public as $$
  select date_trunc('month', now() at time zone 'utc')::date
$$;

-- 3. What the server reads before a call. Verified only when every control is set, confirmed and consistent.
create function public.river_call_controls(_tenant uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.river_settings; used numeric; n integer;
begin
  if not coalesce((public.river_access(_tenant)->>'allowed')::boolean, false) then
    raise exception 'NOT_AUTHORISED: River is not available to you in this business';
  end if;
  select * into s from public.river_settings where tenant_id = _tenant;
  select coalesce(sum(charged_credits), 0), count(*) into used, n from public.river_calls where tenant_id = _tenant and month = public.river_month();
  return jsonb_build_object('requestLimit', s.request_limit, 'inputCharLimit', s.input_char_limit, 'outputTokenLimit', s.output_token_limit,
    'requestedCreditBudget', s.requested_credit_budget,
    'creditCeilingVerified', coalesce(s.provider_limit_verified_at is not null and s.max_credits_per_call is not null
       and s.provider_limit_credits is not null and s.requested_credit_budget is not null and s.requested_credit_budget <= s.provider_limit_credits, false),
    'usageVerified', true)
    -- Whole-business usage is the owner's alone; a granted person gets the limits the server needs and nothing else.
    || case when public.river_owner(_tenant) then jsonb_build_object('requestsThisMonth', n, 'creditsChargedThisMonth', used) else '{}'::jsonb end;
end $$;

-- 4. The only way a call is allowed. Atomic per business; refuses rather than guesses.
create function public.river_reserve_call(_tenant uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare s public.river_settings; used numeric; n integer; v uuid;
begin
  if auth.uid() is null or not coalesce((public.river_access(_tenant)->>'allowed')::boolean, false) then
    raise exception 'NOT_AUTHORISED: River is not available to you in this business';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('river-control:' || _tenant::text, 0));
  select * into s from public.river_settings where tenant_id = _tenant;
  if s.tenant_id is null or s.emergency_off or s.request_limit is null or s.input_char_limit is null or s.output_token_limit is null
     or s.requested_credit_budget is null or s.max_credits_per_call is null or s.provider_limit_credits is null
     or s.provider_limit_verified_at is null or s.requested_credit_budget > s.provider_limit_credits then
    raise exception 'RIVER_CONTROLS_UNVERIFIED: River''s usage controls and credit ceiling are not verified';
  end if;
  select coalesce(sum(charged_credits), 0), count(*) into used, n from public.river_calls where tenant_id = _tenant and month = public.river_month();
  if n >= s.request_limit then raise exception 'RIVER_LIMIT_REACHED: this month''s River request limit has been reached'; end if;
  if used + s.max_credits_per_call > s.requested_credit_budget then raise exception 'RIVER_LIMIT_REACHED: this month''s River budget has been reached'; end if;
  insert into public.river_calls (tenant_id, user_id, month, charged_credits) values (_tenant, auth.uid(), public.river_month(), s.max_credits_per_call) returning id into v;
  return v;
end $$;

-- 5. Records how a reserved call ended. The charge is never changed, so closing a call can only add information.
create function public.river_close_call(_call uuid, _state text, _input_tokens integer, _output_tokens integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  if _state is null or _state not in ('answered', 'failed', 'unknown', 'unsent') or coalesce(_input_tokens, 0) < 0 or coalesce(_output_tokens, 0) < 0 then
    raise exception 'RIVER_CALL: unknown outcome';
  end if;
  update public.river_calls set state = _state, input_tokens = _input_tokens, output_tokens = _output_tokens, closed_at = now()
  where id = _call and user_id = auth.uid() and state = 'reserved';
  if not found then raise exception 'RIVER_CALL: that call is not yours to close or is already closed'; end if;
end $$;

revoke execute on function public.river_month(), public.river_call_controls(uuid), public.river_reserve_call(uuid), public.river_close_call(uuid, text, integer, integer) from public, anon;
grant execute on function public.river_month(), public.river_call_controls(uuid), public.river_reserve_call(uuid), public.river_close_call(uuid, text, integer, integer) to authenticated;
