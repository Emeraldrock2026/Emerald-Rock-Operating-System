-- Reverses labour_control. The settings table holds only warning percentages; dropping it returns every business to 70/85/100.
drop function if exists public.project_labour_signals(uuid, date, date);
drop function if exists public.set_finance_warning_levels(uuid, numeric, numeric, numeric, integer);
drop table if exists public.finance_warning_settings;
