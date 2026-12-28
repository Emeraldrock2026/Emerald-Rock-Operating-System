-- Guidance cards, River's Library scope and the Library: the access checks from access_acceptance.sql, on their own.
-- Read-only (catalogue look-ups only, no rows touched), so it runs anywhere, including through the read-only query tool,
-- and does not depend on the older checks earlier in access_acceptance.sql. Expect every row to say true.
select * from (values
 ('Library tables: no direct reads', not has_table_privilege('authenticated','public.library_documents','SELECT') and not has_table_privilege('authenticated','public.library_revisions','SELECT') and not has_table_privilege('authenticated','public.library_events','SELECT')),
 ('Library tables: no direct writes', not has_table_privilege('authenticated','public.library_revisions','UPDATE') and not has_table_privilege('authenticated','public.library_events','DELETE')),
 ('Library: nothing for signed-out visitors', not has_function_privilege('anon','public.library_overview(uuid)','EXECUTE') and not has_function_privilege('anon','public.library_document(uuid,uuid)','EXECUTE')),
 ('Library helpers not callable', not has_function_privilege('authenticated','public.library_can_read(uuid)','EXECUTE') and not has_function_privilege('authenticated','public.library_log(uuid,uuid,uuid,text,jsonb)','EXECUTE')),
 ('Cards and River Library tables: no direct access', not has_table_privilege('authenticated','public.crib_cards','SELECT') and not has_table_privilege('authenticated','public.crib_cards','UPDATE') and not has_table_privilege('authenticated','public.river_library_access','SELECT') and not has_table_privilege('authenticated','public.river_library_access','INSERT')),
 ('Cards and River Library tables: nothing for signed-out visitors', not has_table_privilege('anon','public.crib_cards','SELECT') and not has_table_privilege('anon','public.river_library_access','SELECT')),
 ('Cards and River Library: functions closed to signed-out visitors', not has_function_privilege('anon','public.crib_cards(uuid)','EXECUTE') and not has_function_privilege('anon','public.river_library_search(uuid,text)','EXECUTE') and not has_function_privilege('anon','public.river_set_library(uuid,uuid,boolean)','EXECUTE')),
 ('River Library scope helper not callable', not has_function_privilege('authenticated','public.river_library_on(uuid)','EXECUTE')),
 ('Row security on for cards and River Library', (select bool_and(relrowsecurity) from pg_class where oid in ('public.crib_cards'::regclass,'public.river_library_access'::regclass))),
 ('No row policies on cards or River Library (function-only)', not exists (select 1 from pg_policies where schemaname='public' and tablename in ('crib_cards','river_library_access')))
) as t(check_name, ok);
