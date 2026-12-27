-- PROPOSED, NOT APPLIED. Full business reset: removes every business (tenant) and all of its rows so the first business
-- can be created again from the platform admin area. Prepared 27/12/2026; needs Dan's separate final confirmation.
--
-- Keeps: the schema, functions, policies and triggers; sign-in accounts (auth schema is never touched); platform_admins;
-- the modules catalogue; personal appearance choices (user_preferences); xero_policy_versions; storage buckets and objects
-- (stored files are removed separately through the storage service, never by SQL); every secret and setting.
-- Removes: all rows in the 152 business tables, the tenants rows themselves and the per-project record counters.
--
-- Fail-closed: one statement, so any refusal or error leaves the database exactly as it was. It refuses unless the businesses
-- present are exactly the eight reviewed IDs, and unless all Xero tables are empty (their append-only records are never
-- bypassed). On a database with no businesses it does nothing, so replaying it is harmless.
do $reset$
declare
  expected constant uuid[] := array[
    '8a22502a-072a-4d17-92b2-03f6482ff26a', -- Roofdec (Harbour Planning Demo)
    '9dc6a64c-5c2c-4b23-885c-a1fed0adc2a7', -- Emerald Rock — Pre-launch archive
    '682c3f5b-e0d3-4474-9671-40ff90fb8cb4', -- Stage 6 Test (removed)
    '47258429-c71c-4891-b293-3b83dcfd1d26', -- D Morgan
    '00000000-0000-0000-0000-00000000da16', -- Dashboard Acceptance Demo
    '00000000-0000-0000-0000-00000000c116', -- Client Profile Acceptance Demo
    '00000000-0000-0000-0000-00000000ca02', -- Appointment Demo
    '5ee27623-d3c2-4297-9129-01f24455bd09'  -- Emerald Rock (live)
  ]::uuid[];
  untouched constant regclass[] := array['public.xero_assents', 'public.xero_audit_events']::regclass[];
  found uuid[];
  closure regclass[];
  t regclass;
  trg record;
  kept_before text;
  kept_after text;
  n bigint;
  removed bigint := 0;
  stmt text;
  disabled_n int := 0;
  leftovers text;
begin
  if not exists (select 1 from public.tenants) then
    raise notice 'TENANT_RESET: no businesses present; nothing to do';
    return;
  end if;
  lock table public.tenants in access exclusive mode;

  select array_agg(id order by id) into found from public.tenants;
  if found is distinct from (select array_agg(x order by x) from unnest(expected) x) then
    raise exception 'TENANT_RESET_REFUSED: the businesses present are not exactly the eight reviewed ones; nothing was changed';
  end if;

  -- Everything that points at a business, directly or through another business table.
  with recursive ref as (
    select conrelid from pg_constraint where contype = 'f' and confrelid = 'public.tenants'::regclass
    union
    select c.conrelid from pg_constraint c join ref on c.confrelid = ref.conrelid where c.contype = 'f'
  )
  select array_agg(conrelid::regclass order by conrelid::regclass::text) into closure from ref where conrelid <> 'public.tenants'::regclass;

  foreach t in array closure loop
    if (select n.nspname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = t) <> 'public'
       or not exists (select 1 from pg_attribute a where a.attrelid = t and a.attname = 'tenant_id' and not a.attisdropped) then
      raise exception 'TENANT_RESET_REFUSED: % is linked to a business but is not a public business table; review needed', t;
    end if;
  end loop;
  if exists (select 1 from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
             where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.oid <> all (closure)) then
    raise exception 'TENANT_RESET_REFUSED: a business table is not linked to tenants by a foreign key; review needed';
  end if;

  -- Xero records are append-only by design. They must be empty; their protection is left switched on.
  foreach t in array closure loop
    if (select relname from pg_class where oid = t) like 'xero\_%' or t = any (untouched) then
      execute format('select count(*) from %s', t) into n;
      if n > 0 then raise exception 'TENANT_RESET_REFUSED: % holds % row(s); Xero records are never removed by this reset', t, n; end if;
    end if;
  end loop;

  select concat_ws('|', (select count(*) from auth.users), (select count(*) from public.platform_admins), (select count(*) from public.modules),
                   (select count(*) from public.user_preferences), (select count(*) from public.xero_policy_versions),
                   (select count(*) from storage.objects), (select count(*) from storage.buckets)) into kept_before;

  -- Switch off the app's own row triggers (audit writers and keep-forever guards) on the tables being emptied, by name, and
  -- only those that are on now. Foreign keys stay enforced throughout.
  create temporary table _tenant_reset_triggers (tbl regclass, tg name) on commit drop;
  insert into _tenant_reset_triggers
    select tgrelid::regclass, tgname from pg_trigger
     where not tgisinternal and tgenabled = 'O'
       and (tgrelid = any (closure) or tgrelid in ('public.tenants'::regclass, 'public.project_record_counters'::regclass))
       and tgrelid <> all (untouched);
  for trg in select * from _tenant_reset_triggers loop
    execute format('alter table %s disable trigger %I', trg.tbl, trg.tg);
    disabled_n := disabled_n + 1;
  end loop;

  -- Remove every business row in ONE statement. Some tables point at each other (a project and its reserved number, an
  -- opportunity and its project), so no table-by-table order exists; in a single statement the foreign keys are checked once,
  -- at the end, against the finished result. They are never switched off.
  select 'with ' || string_agg(format('d%s as (delete from %s where tenant_id = any ($1) returning 1)', ord, tbl), ', ' order by ord)
         || ' select ' || string_agg(format('(select count(*) from d%s)', ord), ' + ' order by ord)
    into stmt
    from unnest(closure) with ordinality u(tbl, ord) where tbl <> all (untouched);
  execute stmt into removed using expected;
  delete from public.tenants where id = any (expected);
  get diagnostics n = row_count; removed := removed + n;
  delete from public.project_record_counters c where not exists (select 1 from public.projects p where p.id = c.project_id);
  get diagnostics n = row_count; removed := removed + n;

  for trg in select * from _tenant_reset_triggers loop
    execute format('alter table %s enable trigger %I', trg.tbl, trg.tg);
  end loop;
  if exists (select 1 from _tenant_reset_triggers r join pg_trigger p on p.tgrelid = r.tbl and p.tgname = r.tg where p.tgenabled <> 'O') then
    raise exception 'TENANT_RESET_REFUSED: a protection could not be switched back on; nothing was changed';
  end if;

  -- Proof before the change is kept.
  leftovers := '';
  foreach t in array closure || array['public.tenants', 'public.project_record_counters']::regclass[] loop
    execute format('select count(*) from %s', t) into n;
    if n > 0 then leftovers := leftovers || t::text || '=' || n || ' '; end if;
  end loop;
  if leftovers <> '' then raise exception 'TENANT_RESET_REFUSED: rows remain (%); nothing was changed', leftovers; end if;

  select concat_ws('|', (select count(*) from auth.users), (select count(*) from public.platform_admins), (select count(*) from public.modules),
                   (select count(*) from public.user_preferences), (select count(*) from public.xero_policy_versions),
                   (select count(*) from storage.objects), (select count(*) from storage.buckets)) into kept_after;
  if kept_after is distinct from kept_before then
    raise exception 'TENANT_RESET_REFUSED: something that must be kept changed (% -> %); nothing was changed', kept_before, kept_after;
  end if;

  raise notice 'TENANT_RESET: removed % row(s) from % table(s); % protection(s) switched off and back on; kept %',
    removed, cardinality(closure) + 2, disabled_n, kept_after;
end
$reset$;
