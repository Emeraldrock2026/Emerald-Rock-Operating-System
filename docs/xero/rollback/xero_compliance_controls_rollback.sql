-- Rollback for drizzle/migrations/0118_xero_compliance_controls.sql. Run only with Dan's approval.
-- Removes the controls and, with them, every recorded acceptance, audit line and request counter (export them first
-- if they must be kept). It restores nothing a disconnect has already purged. Afterwards the app refuses every gated
-- Xero step (controls missing) and disconnect falls back to its earlier behaviour.
drop function if exists public.xero_disconnect_purge(uuid);
drop function if exists public.xero_note_rate_limit(uuid, integer);
drop function if exists public.xero_refresh_end(uuid, uuid, text, integer);
drop function if exists public.xero_refresh_begin(uuid, integer);
drop function if exists public.xero_requests_reserve(uuid, integer, uuid, boolean);
drop function if exists public.record_xero_assent(uuid, text, text);
drop function if exists public.xero_gate(uuid);
drop function if exists public.xero_audit_write(uuid, uuid, text, text, integer);
drop table if exists public.xero_request_usage;
drop table if exists public.xero_limits;
drop table if exists public.xero_audit_events;
drop table if exists public.xero_assents;
drop table if exists public.xero_policy_versions;
drop function if exists public.xero_append_only();
