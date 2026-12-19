-- Closure days and calendar settings: signed-in members read; nobody writes directly (functions only).
revoke all on public.calendar_closures, public.tenant_calendar_settings from anon, public;
revoke insert, update, delete, truncate, references, trigger on public.calendar_closures, public.tenant_calendar_settings from authenticated;