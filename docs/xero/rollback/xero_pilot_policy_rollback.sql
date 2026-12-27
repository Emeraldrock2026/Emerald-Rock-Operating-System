-- Undo for drizzle/migrations/0125_xero_pilot_policy.sql. Removes the pilot's own notice versions and acceptances and the
-- three functions that serve them. The pilot is then refused again (no notice store). Touches nothing else.
-- Acceptance history is lost when this runs: export it first if it must be kept.
drop function if exists public.record_xero_pilot_assent(uuid, uuid, text, text);
drop function if exists public.xero_pilot_policy_gate(uuid);
drop table if exists public.xero_pilot_assents;
drop table if exists public.xero_pilot_policy_versions;
drop function if exists public.xero_pilot_policy_version_guard();
