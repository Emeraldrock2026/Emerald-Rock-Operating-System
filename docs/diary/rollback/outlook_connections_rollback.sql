-- Removes encrypted Outlook connection handles. No Microsoft data is deleted or changed.
-- Execute only with separate approval: people will need to reconnect.
drop table if exists public.app_user_connections;
