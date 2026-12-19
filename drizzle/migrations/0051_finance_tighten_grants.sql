-- New tables pick up broad default privileges; row-level security already refused them, but the grants are
-- narrowed too so direct writes fail outright and signed-out callers have no privilege at all.
revoke all on public.employee_rates from public, anon, authenticated;
revoke all on public.employee_rate_changes from public, anon, authenticated;
grant select on public.employee_rates to authenticated;
grant select on public.employee_rate_changes to authenticated;