-- Undoes drizzle/migrations/0126_xero_named_owner_reads.sql. Removes only what that file added; reads return to the
-- existing rule (an active Owner/Admin with Commercial on). No data is touched.
drop policy if exists "Only the verified owner reads the Xero connection" on public.xero_connections;
drop policy if exists "Only the verified owner reads Xero refresh runs" on public.xero_sync_runs;
drop policy if exists "Only the verified owner reads Xero invoice copies" on public.xero_invoice_snapshots;
drop policy if exists "Only the verified owner reads Xero payment copies" on public.xero_payment_snapshots;
drop policy if exists "Only the verified owner reads Xero balances chosen for the forecast" on public.xero_cash_selections;
drop function if exists public.xero_named_reader(uuid);
drop trigger if exists xero_assents_owner_guard on public.xero_assents;
drop function if exists public.xero_assent_owner_guard();
