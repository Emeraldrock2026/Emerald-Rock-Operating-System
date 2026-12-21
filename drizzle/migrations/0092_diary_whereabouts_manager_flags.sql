-- ===== Where a person is working each day =====
create table public.diary_whereabouts (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  day date not null,
  place text not null check (place in ('on_site','remote','office','client_office','training_centre','other')),
  detail text not null default '' check (length(detail) <= 80),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id, day),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade
);
comment on table public.diary_whereabouts is 'Where a person says they are working on a day. Set only by that person; read by them and by people who manage the plan. Not HR data and never a booking.';
create index diary_whereabouts_tenant_day_idx on public.diary_whereabouts (tenant_id, day);

revoke all on public.diary_whereabouts from anon, public;
grant select, insert, update, delete on public.diary_whereabouts to authenticated;
grant all on public.diary_whereabouts to service_role;
alter table public.diary_whereabouts enable row level security;

create policy "The person and plan managers read whereabouts" on public.diary_whereabouts for select to authenticated
  using (public.hr_self(tenant_id, employee_id) or coalesce(public.is_tenant_manager(tenant_id), false));
create policy "People set their own whereabouts" on public.diary_whereabouts for insert to authenticated
  with check (public.hr_self(tenant_id, employee_id));
create policy "People change their own whereabouts" on public.diary_whereabouts for update to authenticated
  using (public.hr_self(tenant_id, employee_id)) with check (public.hr_self(tenant_id, employee_id));
create policy "People clear their own whereabouts" on public.diary_whereabouts for delete to authenticated
  using (public.hr_self(tenant_id, employee_id));

create trigger diary_whereabouts_stamp_insert before insert on public.diary_whereabouts for each row execute function public.stamp_insert();
create trigger diary_whereabouts_stamp_update before update on public.diary_whereabouts for each row execute function public.stamp_update();

-- ===== Flags raised to a line manager: function-only, never in the audit log =====
create table public.manager_flags (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  manager_employee_id uuid not null,
  flag_date date not null,
  message text not null check (length(btrim(message)) between 1 and 500),
  status text not null default 'open' check (status in ('open','resolved')),
  raised_at timestamptz not null default now(),
  raised_by uuid not null,
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text not null default '' check (length(resolution_note) <= 500),
  request_id uuid not null,
  version integer not null default 1,
  unique (tenant_id, request_id),
  check ((status = 'resolved') = (resolved_at is not null)),
  check (employee_id <> manager_employee_id),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade,
  foreign key (tenant_id, manager_employee_id) references public.employees(tenant_id, id) on delete cascade
);
comment on table public.manager_flags is 'A short dated message from a person to their line manager. Read and written only through functions: the raiser and the named, still-current line manager. Never copied to the audit log.';
create index manager_flags_employee_idx on public.manager_flags (tenant_id, employee_id, raised_at desc);
create index manager_flags_manager_idx on public.manager_flags (tenant_id, manager_employee_id, status);

revoke all on public.manager_flags from anon, public, authenticated;
grant all on public.manager_flags to service_role;
alter table public.manager_flags enable row level security;

-- The caller's own active person record in a business they are an active member of, or null.
create or replace function public.flag_me(_tenant uuid) returns uuid
language sql stable security definer set search_path to 'public' as $function$
  select e.id from public.employees e
  where auth.uid() is not null and public.is_active_member(_tenant) and e.tenant_id = _tenant and e.user_id = auth.uid() and e.active
  limit 1
$function$;
revoke all on function public.flag_me(uuid) from public, anon, authenticated;

create or replace function public.raise_manager_flag(_tenant uuid, _date date, _message text, _request_id uuid) returns uuid
language plpgsql security definer set search_path to 'public' as $function$
declare v_me uuid; v_manager uuid; v_id uuid; v_msg text := btrim(coalesce(_message, '')); v_old public.manager_flags;
begin
  v_me := public.flag_me(_tenant);
  if v_me is null then
    raise exception 'NOT_AUTHORISED: flags are not available to you in this business' using errcode = 'P0001';
  end if;
  if _request_id is null or _date is null then
    raise exception 'FLAG_INVALID: a date is needed' using errcode = 'P0001';
  end if;
  if _date < current_date - 31 or _date > current_date + 366 then
    raise exception 'FLAG_INVALID: choose a date within the last month or the next year' using errcode = 'P0001';
  end if;
  if length(v_msg) < 1 or length(v_msg) > 500 then
    raise exception 'FLAG_INVALID: write a message of up to 500 characters' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('manager_flag:' || v_me::text, 0));
  select * into v_old from public.manager_flags f where f.tenant_id = _tenant and f.request_id = _request_id;
  if found then
    if v_old.employee_id = v_me then return v_old.id; end if;
    raise exception 'FLAG_INVALID: that request has already been used' using errcode = 'P0001';
  end if;
  select lm.manager_employee_id into v_manager
  from public.line_managers lm
  join public.employees m on m.tenant_id = lm.tenant_id and m.id = lm.manager_employee_id
  join public.tenant_memberships tm on tm.tenant_id = m.tenant_id and tm.user_id = m.user_id and tm.status = 'active'
  where lm.tenant_id = _tenant and lm.employee_id = v_me and lm.manager_employee_id <> v_me and m.active;
  if v_manager is null then
    raise exception 'FLAG_NO_MANAGER: you have no active line manager to flag this to' using errcode = 'P0001';
  end if;
  if (select count(*) from public.manager_flags f where f.tenant_id = _tenant and f.employee_id = v_me and f.status = 'open') >= 25 then
    raise exception 'FLAG_TOO_MANY: you already have 25 open flags; resolve some first' using errcode = 'P0001';
  end if;
  insert into public.manager_flags (tenant_id, employee_id, manager_employee_id, flag_date, message, raised_by, request_id)
  values (_tenant, v_me, v_manager, _date, v_msg, auth.uid(), _request_id) returning id into v_id;
  return v_id;
end $function$;

-- The caller's own flags, with the recipient's name and whether that person is still their line manager.
create or replace function public.my_manager_flags(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare v_me uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: flags are not available to you in this business' using errcode = 'P0001';
  end if;
  v_me := public.flag_me(_tenant);
  if v_me is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.raised_at desc, x.id) from (
      select f.raised_at, f.id, jsonb_build_object(
        'id', f.id, 'flag_date', f.flag_date, 'message', f.message, 'status', f.status, 'raised_at', f.raised_at,
        'resolved_at', f.resolved_at, 'resolved_by_me', f.resolved_by is not distinct from auth.uid() and f.status = 'resolved',
        'resolution_note', f.resolution_note, 'recipient', m.full_name,
        'recipient_current', exists (select 1 from public.line_managers lm where lm.tenant_id = f.tenant_id and lm.employee_id = f.employee_id and lm.manager_employee_id = f.manager_employee_id) and m.active,
        'version', f.version) as j
      from public.manager_flags f
      join public.employees m on m.tenant_id = f.tenant_id and m.id = f.manager_employee_id
      where f.tenant_id = _tenant and f.employee_id = v_me
      order by f.raised_at desc, f.id limit 200) x), '[]'::jsonb);
end $function$;

-- Flags addressed to the caller, only while they are still that person's active line manager.
create or replace function public.manager_flag_inbox(_tenant uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare v_me uuid;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: flags are not available to you in this business' using errcode = 'P0001';
  end if;
  v_me := public.flag_me(_tenant);
  if v_me is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.open desc, x.raised_at desc, x.id) from (
      select f.status = 'open' as open, f.raised_at, f.id, jsonb_build_object(
        'id', f.id, 'from', e.full_name, 'flag_date', f.flag_date, 'message', f.message, 'status', f.status, 'raised_at', f.raised_at,
        'resolved_at', f.resolved_at, 'resolved_by_me', f.resolved_by is not distinct from auth.uid() and f.status = 'resolved',
        'resolution_note', f.resolution_note, 'version', f.version) as j
      from public.manager_flags f
      join public.employees e on e.tenant_id = f.tenant_id and e.id = f.employee_id
      join public.line_managers lm on lm.tenant_id = f.tenant_id and lm.employee_id = f.employee_id and lm.manager_employee_id = f.manager_employee_id
      where f.tenant_id = _tenant and f.manager_employee_id = v_me and f.employee_id <> v_me
      order by (f.status = 'open') desc, f.raised_at desc, f.id limit 200) x), '[]'::jsonb);
end $function$;

-- Either the person who raised it or the named, still-current line manager marks a flag resolved.
create or replace function public.resolve_manager_flag(_tenant uuid, _flag uuid, _note text, _expected_version integer) returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v_me uuid; f public.manager_flags; v_note text := btrim(coalesce(_note, '')); v_ok boolean;
begin
  v_me := public.flag_me(_tenant);
  if v_me is null then
    raise exception 'NOT_AUTHORISED: flags are not available to you in this business' using errcode = 'P0001';
  end if;
  select * into f from public.manager_flags x where x.tenant_id = _tenant and x.id = _flag for update;
  v_ok := found and (f.employee_id = v_me or (f.manager_employee_id = v_me and exists (
    select 1 from public.line_managers lm where lm.tenant_id = _tenant and lm.employee_id = f.employee_id and lm.manager_employee_id = v_me)));
  if not coalesce(v_ok, false) then
    raise exception 'FLAG_NOT_FOUND: that flag is not available to you' using errcode = 'P0001';
  end if;
  if length(v_note) > 500 then
    raise exception 'FLAG_INVALID: keep the note to 500 characters' using errcode = 'P0001';
  end if;
  if f.status = 'resolved' then
    if f.resolved_by = auth.uid() then return f.version; end if;
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  if _expected_version is null or f.version <> _expected_version then
    raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001';
  end if;
  update public.manager_flags x set status = 'resolved', resolved_at = now(), resolved_by = auth.uid(), resolution_note = v_note, version = x.version + 1
  where x.id = f.id;
  return f.version + 1;
end $function$;

revoke all on function public.raise_manager_flag(uuid, date, text, uuid) from public, anon;
revoke all on function public.my_manager_flags(uuid) from public, anon;
revoke all on function public.manager_flag_inbox(uuid) from public, anon;
revoke all on function public.resolve_manager_flag(uuid, uuid, text, integer) from public, anon;
grant execute on function public.raise_manager_flag(uuid, date, text, uuid) to authenticated;
grant execute on function public.my_manager_flags(uuid) to authenticated;
grant execute on function public.manager_flag_inbox(uuid) to authenticated;
grant execute on function public.resolve_manager_flag(uuid, uuid, text, integer) to authenticated;