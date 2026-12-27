-- Permanent deletion of one business from Platform Administration.
-- Adds: platform_business_deletions (a platform-level record that outlives the business), platform_delete_business()
-- (platform administrators only) and platform_deleted_business_files() (server only). Changes no existing row, table,
-- function, policy or trigger when applied; nothing is deleted until a platform administrator uses it.

create table public.platform_business_deletions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique,
  business_name text not null,
  display_name text not null,
  was_demo boolean not null,
  deleted_by uuid not null,
  deleted_at timestamptz not null default now(),
  rows_removed bigint not null,
  files_found integer not null
);
alter table public.platform_business_deletions enable row level security;
revoke all on public.platform_business_deletions from public, anon, authenticated;
grant select on public.platform_business_deletions to authenticated;
grant all on public.platform_business_deletions to service_role;
create policy platform_business_deletions_read on public.platform_business_deletions
  for select to authenticated using ((select public.is_platform_admin()));
comment on table public.platform_business_deletions is
  'One row per permanently deleted business: names, who, when and counts only. Written only by platform_delete_business().';

-- Deletes one business and every row that belongs to it, in one all-or-nothing step.
-- Refuses unless the caller is a platform administrator, the business is already suspended, and the typed name matches.
-- Never touches sign-in accounts, other businesses, stored files (the server removes those afterwards) or Xero records.
create function public.platform_delete_business(_tenant uuid, _confirm text)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_t public.tenants;
  untouched constant regclass[] := array['public.xero_assents', 'public.xero_audit_events']::regclass[];
  closure regclass[];
  t regclass;
  trg record;
  switched text[] := '{}';
  stmt text;
  n bigint;
  removed bigint := 0;
  v_projects uuid[];
  v_files integer;
  v_other bigint;
  v_users bigint;
  leftovers text := '';
begin
  if not coalesce(public.is_platform_admin(), false) then
    raise exception 'NOT_AUTHORISED: only a platform administrator can delete a business' using errcode = 'P0001';
  end if;
  select * into v_t from public.tenants where id = _tenant for update;
  if not found then
    raise exception 'BUSINESS_NOT_FOUND: that business does not exist' using errcode = 'P0001';
  end if;
  if v_t.status <> 'suspended' then
    raise exception 'BUSINESS_NOT_SUSPENDED: suspend the business before deleting it' using errcode = 'P0001';
  end if;
  if _confirm is null or _confirm <> v_t.display_name then
    raise exception 'CONFIRMATION_MISMATCH: type the business name exactly to confirm' using errcode = 'P0001';
  end if;

  -- Everything that points at a business, directly or through another business table.
  with recursive ref as (
    select conrelid from pg_constraint where contype = 'f' and confrelid = 'public.tenants'::regclass
    union
    select c.conrelid from pg_constraint c join ref on c.confrelid = ref.conrelid where c.contype = 'f'
  )
  select array_agg(conrelid::regclass order by conrelid::regclass::text) into closure from ref where conrelid <> 'public.tenants'::regclass;

  foreach t in array closure loop
    if (select ns.nspname from pg_class c join pg_namespace ns on ns.oid = c.relnamespace where c.oid = t) <> 'public'
       or not exists (select 1 from pg_attribute a where a.attrelid = t and a.attname = 'tenant_id' and not a.attisdropped) then
      raise exception 'DELETE_REFUSED: % is linked to a business in a way this action does not understand', t using errcode = 'P0001';
    end if;
    -- Xero records are kept by design. A business that holds any is refused rather than having that protection bypassed.
    if (select relname from pg_class where oid = t) like 'xero\_%' then
      execute format('select count(*) from %s where tenant_id = $1', t) into n using _tenant;
      if n > 0 then
        raise exception 'BUSINESS_HAS_XERO: this business holds Xero records, which this action never removes' using errcode = 'P0001';
      end if;
    end if;
  end loop;

  select coalesce(array_agg(id), '{}') into v_projects from public.projects where tenant_id = _tenant;
  select count(*) into v_files from storage.objects where split_part(name, '/', 1) = _tenant::text;
  select count(*) into v_other from public.tenants where id <> _tenant;
  select count(*) into v_users from auth.users;

  -- Switch off this app's own row triggers (history writers and keep-forever guards) on the tables involved, by name and
  -- only those that are on. The tables stay locked until this finishes, so nobody else can write while they are off.
  -- Foreign keys stay enforced throughout.
  for trg in
    select tgrelid::regclass as tbl, tgname from pg_trigger
     where not tgisinternal and tgenabled = 'O'
       and (tgrelid = any (closure) or tgrelid in ('public.tenants'::regclass, 'public.project_record_counters'::regclass))
       and tgrelid <> all (untouched)
     order by tgrelid::regclass::text, tgname
  loop
    execute format('alter table %s disable trigger %I', trg.tbl, trg.tgname);
    switched := switched || format('alter table %s enable trigger %I', trg.tbl, trg.tgname);
  end loop;

  -- One statement, because some tables point at each other; the foreign keys are checked once, at the end.
  select 'with ' || string_agg(format('d%s as (delete from %s where tenant_id = $1 returning 1)', ord, tbl), ', ' order by ord)
         || ' select ' || string_agg(format('(select count(*) from d%s)', ord), ' + ' order by ord)
    into stmt
    from unnest(closure) with ordinality u(tbl, ord) where tbl <> all (untouched);
  execute stmt into removed using _tenant;
  delete from public.tenants where id = _tenant;
  get diagnostics n = row_count; removed := removed + n;
  delete from public.project_record_counters where project_id = any (v_projects);
  get diagnostics n = row_count; removed := removed + n;

  foreach stmt in array switched loop execute stmt; end loop;

  -- Proof before anything is kept: nothing of this business remains, and nothing else changed.
  foreach t in array closure loop
    execute format('select count(*) from %s where tenant_id = $1', t) into n using _tenant;
    if n > 0 then leftovers := leftovers || t::text || ' '; end if;
  end loop;
  if leftovers <> '' or exists (select 1 from public.tenants where id = _tenant) then
    raise exception 'DELETE_REFUSED: rows remain (%); nothing was changed', leftovers using errcode = 'P0001';
  end if;
  if (select count(*) from public.tenants) <> v_other or (select count(*) from auth.users) <> v_users then
    raise exception 'DELETE_REFUSED: something outside this business changed; nothing was changed' using errcode = 'P0001';
  end if;

  insert into public.platform_business_deletions (business_id, business_name, display_name, was_demo, deleted_by, rows_removed, files_found)
  values (_tenant, v_t.business_name, v_t.display_name, v_t.is_demo, auth.uid(), removed, v_files);
  return jsonb_build_object('rows', removed, 'files', v_files);
end
$fn$;
revoke execute on function public.platform_delete_business(uuid, text) from public, anon;
grant execute on function public.platform_delete_business(uuid, text) to authenticated, service_role;

-- Stored files left behind by a deleted business, for the server to remove. Never for a business that still exists.
create function public.platform_deleted_business_files(_tenant uuid)
returns table (bucket text, name text) language sql stable security definer set search_path = public as $fn$
  select o.bucket_id::text, o.name::text
    from storage.objects o
   where split_part(o.name, '/', 1) = _tenant::text
     and exists (select 1 from public.platform_business_deletions d where d.business_id = _tenant)
     and not exists (select 1 from public.tenants t where t.id = _tenant)
   order by 1, 2
$fn$;
revoke execute on function public.platform_deleted_business_files(uuid) from public, anon, authenticated;
grant execute on function public.platform_deleted_business_files(uuid) to service_role;
