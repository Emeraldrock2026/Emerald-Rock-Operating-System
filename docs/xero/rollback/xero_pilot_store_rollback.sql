-- Undoes drizzle/migrations/0124_xero_pilot_store.sql. Disconnect the pilot in Settings > Xero first, so Xero revokes the
-- sign-in; dropping the table removes the stored tokens here but does not tell Xero. Nothing else is touched.
drop table if exists public.xero_pilot_states;
drop table if exists public.xero_pilot_connections;
