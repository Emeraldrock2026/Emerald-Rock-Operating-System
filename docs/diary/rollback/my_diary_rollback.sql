-- Removes the My Diary additions: planned hours, private time blocks and recorded first sign-ins, with everything saved in them.
-- Touches nothing else (whereabouts, notes and flags stay). Run only with the owner's approval: the saved rows are deleted for good.
drop function if exists public.diary_team_days(uuid, date, date);
drop function if exists public.record_os_sign_in();
drop table if exists public.os_sign_ins;
drop table if exists public.diary_blocks;
drop table if exists public.diary_day_plans;
drop function if exists public.diary_block_guard();
