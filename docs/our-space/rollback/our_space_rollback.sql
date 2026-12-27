-- Removes Our Space storage: company updates, events and Knowledge Forums, with everything written in them.
-- Touches nothing else. Run only with the owner's approval: the posts, events, discussions and replies are deleted for good.
drop table if exists public.forum_replies;
drop table if exists public.forum_topics;
drop table if exists public.space_events;
drop table if exists public.space_posts;
drop function if exists public.forum_reply_tally();
drop function if exists public.space_stamp();
drop function if exists public.space_can_publish(uuid, text);
drop function if exists public.space_colleagues(uuid);
drop function if exists public.space_founder(uuid);
