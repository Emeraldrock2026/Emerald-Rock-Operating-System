-- Rollback for the Xero Profit & Loss approval records (xero_pnl_controls). Removes only what that change added.
-- It discards any Profit & Loss notice versions, acceptances and audit lines; run only on the owner's instruction.
drop function if exists public.record_xero_pnl_assent(uuid, text, text);
drop function if exists public.xero_pnl_gate(uuid);
drop function if exists public.xero_pnl_audit_write(uuid, uuid, text, text, integer);
drop table if exists public.xero_pnl_audit_events;
drop table if exists public.xero_pnl_assents;
drop table if exists public.xero_pnl_policy_versions;
