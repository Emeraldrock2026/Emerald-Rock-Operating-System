-- PROPOSED ONLY. Undoes river_call_ledger.sql. Export river_calls first if the usage history is needed.
drop function public.river_close_call(uuid, text, integer, integer);
drop function public.river_reserve_call(uuid);
drop function public.river_call_controls(uuid);
drop function public.river_month();
drop table public.river_calls;
drop trigger river_settings_reverify on public.river_settings;
drop function public.river_settings_reverify();
alter table public.river_settings drop column max_credits_per_call, drop column provider_limit_credits, drop column provider_limit_verified_at;
