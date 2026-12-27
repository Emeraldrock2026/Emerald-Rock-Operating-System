-- My Diary: planned working hours per day, private time blocks and the first OS sign-in of each day.
-- Additive only: three new tables, three new functions. Nothing existing is altered and no existing row is touched.

-- ===== 1. Planned working hours for a day (the person's own; managers read through diary_team_days) =====
create table public.diary_day_plans (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  day date not null,
  working boolean not null default true,
  start_min smallint,
  lunch_start_min smallint,
  lunch_minutes smallint,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  primary key (tenant_id, employee_id, day),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade,
  -- Minutes after midnight. A working day starts 07:00-09:00 on the half hour, holds 8 working hours and one continuous
  -- lunch of at least an hour that sits inside the day, and finishes by 18:00. A non-working day holds no times.
  constraint diary_day_plans_hours check (
    (not working and start_min is null and lunch_start_min is null and lunch_minutes is null)
    or (working and start_min is not null and lunch_start_min is not null and lunch_minutes is not null
      and start_min between 420 and 540 and start_min % 30 = 0
      and lunch_minutes >= 60 and lunch_minutes % 30 = 0
      and lunch_start_min % 30 = 0
      and lunch_start_min >= start_min + 30
      and lunch_start_min <= start_min + 480 - 30
      and start_min + 480 + lunch_minutes <= 1080))
);
comment on table public.diary_day_plans is 'The hours a person plans to work on a day: start, lunch and (derived) finish. Set only by that person. Never a booking, never attendance.';
create index diary_day_plans_tenant_day_idx on public.diary_day_plans (tenant_id, day);

revoke all on public.diary_day_plans from anon, public;
grant select, insert, update, delete on public.diary_day_plans to authenticated;
grant all on public.diary_day_plans to service_role;
alter table public.diary_day_plans enable row level security;

create policy "People read their own planned hours" on public.diary_day_plans for select to authenticated
  using (public.hr_self(tenant_id, employee_id));
create policy "People set their own planned hours" on public.diary_day_plans for insert to authenticated
  with check (public.hr_self(tenant_id, employee_id));
create policy "People change their own planned hours" on public.diary_day_plans for update to authenticated
  using (public.hr_self(tenant_id, employee_id)) with check (public.hr_self(tenant_id, employee_id));
create policy "People clear their own planned hours" on public.diary_day_plans for delete to authenticated
  using (public.hr_self(tenant_id, employee_id));

create trigger diary_day_plans_stamp_insert before insert on public.diary_day_plans for each row execute function public.stamp_insert();
create trigger diary_day_plans_stamp_update before update on public.diary_day_plans for each row execute function public.stamp_update();
create trigger diary_day_plans_owner before update on public.diary_day_plans for each row execute function public.hr_guard_owner();

-- ===== 2. Private time blocks (author only, like diary notes) =====
create table public.diary_blocks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  author_id uuid not null default auth.uid(),
  day date not null,
  start_min smallint not null,
  end_min smallint not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade,
  -- Half-hour slots between 07:00 and 18:00.
  constraint diary_blocks_slots check (start_min between 420 and 1050 and end_min between 450 and 1080
    and end_min > start_min and start_min % 30 = 0 and end_min % 30 = 0)
);
comment on table public.diary_blocks is 'A private task or time block in a person''s own diary. Readable and writable only by its author; never by managers or Owner/Admins.';
create index diary_blocks_owner_idx on public.diary_blocks (tenant_id, employee_id, day);
create index diary_blocks_author_idx on public.diary_blocks (author_id);

revoke all on public.diary_blocks from anon, public;
grant select, insert, update, delete on public.diary_blocks to authenticated;
grant all on public.diary_blocks to service_role;
alter table public.diary_blocks enable row level security;

create policy "Authors read their own time blocks" on public.diary_blocks for select to authenticated
  using (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create policy "Authors add their own time blocks" on public.diary_blocks for insert to authenticated
  with check (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create policy "Authors change their own time blocks" on public.diary_blocks for update to authenticated
  using (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id))
  with check (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));
create policy "Authors remove their own time blocks" on public.diary_blocks for delete to authenticated
  using (author_id = (select auth.uid()) and public.hr_self(tenant_id, employee_id));

-- Two of a person's blocks never share a slot. Runs as the person, so it only ever looks at their own rows.
create or replace function public.diary_block_guard() returns trigger
language plpgsql set search_path to 'public' as $function$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text || new.employee_id::text || new.day::text, 0));
  if exists (select 1 from public.diary_blocks b
      where b.tenant_id = new.tenant_id and b.employee_id = new.employee_id and b.day = new.day
        and b.id <> new.id and b.start_min < new.end_min and b.end_min > new.start_min) then
    raise exception 'DIARY_OVERLAP: that time already holds one of your blocks' using errcode = 'P0001';
  end if;
  return new;
end $function$;
revoke all on function public.diary_block_guard() from public, anon, authenticated;

create trigger diary_blocks_stamp_insert before insert on public.diary_blocks for each row execute function public.stamp_insert();
create trigger diary_blocks_stamp_update before update on public.diary_blocks for each row execute function public.stamp_update();
create trigger diary_blocks_owner before update on public.diary_blocks for each row execute function public.hr_guard_owner();
create trigger diary_blocks_guard before insert or update on public.diary_blocks for each row execute function public.diary_block_guard();

-- ===== 3. First OS sign-in of each day (written only by record_os_sign_in) =====
create table public.os_sign_ins (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  employee_id uuid not null,
  day date not null,
  first_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  primary key (tenant_id, employee_id, day),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, id) on delete cascade
);
create index os_sign_ins_tenant_day_idx on public.os_sign_ins (tenant_id, day);
comment on table public.os_sign_ins is 'The first time a person signed in to the OS on a day (UK date). Taken from the sign-in time inside the verified session, never typed or guessed. Not attendance.';

revoke all on public.os_sign_ins from anon, public, authenticated;
grant select on public.os_sign_ins to authenticated;
grant all on public.os_sign_ins to service_role;
alter table public.os_sign_ins enable row level security;
create policy "People read their own first sign-ins" on public.os_sign_ins for select to authenticated
  using (public.hr_self(tenant_id, employee_id));

-- Records the caller's sign-in time for every business where they are an active member linked to an active person.
-- The time is the moment of authentication carried inside the verified session (its "amr" entry), which does not move when
-- the page is reloaded or the session is refreshed, so calling this again changes nothing. No sign-in time, or one older
-- than two minutes, records nothing: there is no backfill and the current time is never used as a stand-in.
create or replace function public.record_os_sign_in() returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v_claims jsonb; v_epoch numeric; v_at timestamptz; v_count integer := 0;
begin
  if auth.uid() is null then return 0; end if;
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
    select min((a->>'timestamp')::numeric) into v_epoch
    from jsonb_array_elements(case when jsonb_typeof(v_claims->'amr') = 'array' then v_claims->'amr' else '[]'::jsonb end) a
    where jsonb_typeof(a) = 'object' and coalesce(a->>'method', '') in ('password','oauth','otp','magiclink','sso/saml','sso') and (a->>'timestamp') ~ '^[0-9]{9,11}$';
  exception when others then
    return 0;
  end;
  if v_epoch is null then return 0; end if;
  v_at := to_timestamp(v_epoch);
  if v_at > now() + interval '2 minutes' or v_at < now() - interval '2 minutes' then return 0; end if;

  insert into public.os_sign_ins (tenant_id, employee_id, day, first_at)
  select m.tenant_id, e.id,
    (v_at at time zone 'Europe/London')::date,
    v_at
  from public.tenant_memberships m
  join public.tenants t on t.id = m.tenant_id and t.status = 'active'
  join public.employees e on e.tenant_id = m.tenant_id and e.user_id = m.user_id and e.active
  where m.user_id = auth.uid() and m.status = 'active'
  on conflict (tenant_id, employee_id, day) do update set first_at = excluded.first_at, recorded_at = now()
    where excluded.first_at < public.os_sign_ins.first_at;
  get diagnostics v_count = row_count;
  return v_count;
end $function$;
revoke all on function public.record_os_sign_in() from public, anon;
grant execute on function public.record_os_sign_in() to authenticated, service_role;

-- ===== 4. What a manager may see of other people's days =====
-- Whereabouts, planned start, lunch and first sign-in only. Owner/Admins and Resource Managers: every active person.
-- A current line manager: their direct reports. Everyone: themselves. Never private blocks, notes, flags or meetings.
create or replace function public.diary_team_days(_tenant uuid, _from date, _to date) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare v_me uuid; v_all boolean; v_people jsonb; v_days jsonb; v_reports boolean;
begin
  if auth.uid() is null or not coalesce(public.is_active_member(_tenant), false) then
    raise exception 'NOT_AUTHORISED: this is not available to you in this business' using errcode = 'P0001';
  end if;
  if _from is null or _to is null or _to < _from or _to - _from > 62 then
    raise exception 'DIARY_RANGE: choose up to nine weeks' using errcode = 'P0001';
  end if;
  v_all := coalesce(public.is_tenant_manager(_tenant), false);
  v_me := public.flag_me(_tenant);

  with scope as (
    select e.id, e.full_name, (e.id is not distinct from v_me) as me from public.employees e
    where e.tenant_id = _tenant and e.active and (v_all or e.id = v_me or exists (
      select 1 from public.line_managers lm
      where lm.tenant_id = _tenant and lm.employee_id = e.id and lm.manager_employee_id = v_me and lm.employee_id <> lm.manager_employee_id))
  ), keys as (
    select w.employee_id, w.day from public.diary_whereabouts w where w.tenant_id = _tenant and w.day between _from and _to
    union select p.employee_id, p.day from public.diary_day_plans p where p.tenant_id = _tenant and p.day between _from and _to
    union select s.employee_id, s.day from public.os_sign_ins s where s.tenant_id = _tenant and s.day between _from and _to
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name, s.id), '[]'::jsonb) from scope s),
    (select coalesce(bool_or(not s.me), false) from scope s),
    (select coalesce(jsonb_agg(jsonb_build_object('e', k.employee_id, 'd', k.day, 'place', w.place, 'detail', w.detail,
        'working', p.working, 'start', p.start_min, 'lunch_start', p.lunch_start_min, 'lunch_min', p.lunch_minutes, 'sign_in', s.first_at)
        order by k.day, k.employee_id), '[]'::jsonb)
      from keys k join scope sc on sc.id = k.employee_id
      left join public.diary_whereabouts w on w.tenant_id = _tenant and w.employee_id = k.employee_id and w.day = k.day
      left join public.diary_day_plans p on p.tenant_id = _tenant and p.employee_id = k.employee_id and p.day = k.day
      left join public.os_sign_ins s on s.tenant_id = _tenant and s.employee_id = k.employee_id and s.day = k.day)
  into v_people, v_reports, v_days;

  return jsonb_build_object('scope', case when v_all then 'all' when v_reports then 'reports' else 'self' end, 'people', v_people, 'days', v_days);
end $function$;
revoke all on function public.diary_team_days(uuid, date, date) from public, anon;
grant execute on function public.diary_team_days(uuid, date, date) to authenticated, service_role;
