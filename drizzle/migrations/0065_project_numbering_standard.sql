create or replace function public.numbering_sector_ok(_code text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(_code = any (array['LOG','COM','RES','DAT','EDU','HLT','CUS','DEF','RAI','AVI','INF','ENE','RET','MIX','FAC','ROF','DEV','BUI']), false)
$$;
create or replace function public.numbering_service_ok(_code text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(_code = any (array['TND','PRE','BAS','PM','PC','FPL','CLM','RES','AUD','ADV','PMO','TRN','INT','REM']), false)
$$;

create table public.project_numbering_settings (
  id uuid not null default gen_random_uuid() unique,
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  reserved_through integer not null check (reserved_through between 0 and 9998),
  next_number integer,
  confirmed_at timestamptz,
  confirmed_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  constraint project_numbering_next_check check (next_number is null or (next_number > reserved_through and next_number <= 10000)),
  constraint project_numbering_confirmed_check check ((next_number is null) = (confirmed_at is null))
);

create table public.project_numbers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  number integer not null check (number between 1 and 9999),
  year2 smallint not null check (year2 between 0 and 99),
  sector text not null check (public.numbering_sector_ok(sector)),
  service text not null check (public.numbering_service_ok(service)),
  reference text not null,
  source text not null check (source in ('issued', 'historic')),
  title text not null default '' check (length(title) <= 200),
  note text not null default '' check (length(note) <= 500),
  project_id uuid,
  opportunity_id uuid,
  request_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint project_numbers_tenant_id_id_key unique (tenant_id, id),
  constraint project_numbers_tenant_number_key unique (tenant_id, number),
  constraint project_numbers_tenant_reference_key unique (tenant_id, reference),
  constraint project_numbers_reference_shape check (reference ~ '^[A-Z0-9]{2,6}-[0-9]{2}-[0-9]{4}-[A-Z]{3}-[A-Z]{2,3}$'
    and reference like '%-' || lpad(year2::text, 2, '0') || '-' || lpad(number::text, 4, '0') || '-' || sector || '-' || service),
  constraint project_numbers_project_fk foreign key (tenant_id, project_id) references public.projects(tenant_id, id),
  constraint project_numbers_opportunity_fk foreign key (tenant_id, opportunity_id) references public.opportunities(tenant_id, id)
);
create unique index project_numbers_project_key on public.project_numbers (tenant_id, project_id) where project_id is not null;
create unique index project_numbers_opportunity_key on public.project_numbers (tenant_id, opportunity_id) where opportunity_id is not null;
create unique index project_numbers_request_key on public.project_numbers (tenant_id, request_id) where request_id is not null;

create table public.project_reference_aliases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  project_id uuid not null,
  alias text not null check (length(btrim(alias)) between 1 and 60),
  reason text not null default '' check (length(reason) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint project_reference_aliases_alias_key unique (tenant_id, alias),
  constraint project_reference_aliases_project_fk foreign key (tenant_id, project_id) references public.projects(tenant_id, id) on delete cascade
);
create index project_reference_aliases_project_idx on public.project_reference_aliases (tenant_id, project_id);

alter table public.projects add column sector_code text, add column service_code text, add column number_id uuid;
alter table public.projects add constraint projects_number_fk foreign key (tenant_id, number_id) references public.project_numbers(tenant_id, id);
create unique index projects_number_key on public.projects (tenant_id, number_id) where number_id is not null;
alter table public.opportunities add column reference text;
create unique index opportunities_reference_key on public.opportunities (tenant_id, reference) where reference is not null;
alter table public.opportunity_events drop constraint opportunity_events_action_check;
alter table public.opportunity_events add constraint opportunity_events_action_check check (action = any (array['created', 'stage', 'won', 'number']));

alter table public.project_numbering_settings enable row level security;
alter table public.project_numbers enable row level security;
alter table public.project_reference_aliases enable row level security;
revoke all on public.project_numbering_settings, public.project_numbers, public.project_reference_aliases from anon, authenticated;
grant select on public.project_numbering_settings, public.project_numbers, public.project_reference_aliases to authenticated;
grant all on public.project_numbering_settings, public.project_numbers, public.project_reference_aliases to service_role;
create policy "Managers read the numbering setup" on public.project_numbering_settings for select to authenticated
  using ((select public.is_tenant_manager(tenant_id)));
create policy "Managers read the number register" on public.project_numbers for select to authenticated
  using (public.module_enabled(tenant_id, 'clients_projects') and public.is_tenant_manager(tenant_id));
create policy "People who see a project see its former references" on public.project_reference_aliases for select to authenticated
  using (public.can_view_project(tenant_id, project_id));

create or replace function public.guard_numbering_history() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'project_reference_aliases' then
    raise exception 'IMMUTABLE: former project references are kept as recorded' using errcode = 'P0001';
  end if;
  if new.tenant_id <> old.tenant_id or new.number <> old.number or new.year2 <> old.year2 or new.sector <> old.sector or new.service <> old.service
     or new.reference <> old.reference or new.source <> old.source then
    raise exception 'IMMUTABLE: a registered project number never changes' using errcode = 'P0001';
  end if;
  if (old.project_id is not null and new.project_id is distinct from old.project_id) or (old.opportunity_id is not null and new.opportunity_id is distinct from old.opportunity_id) then
    raise exception 'IMMUTABLE: a project number stays with the work it was given to' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger project_numbers_guard before update on public.project_numbers for each row execute function public.guard_numbering_history();
create trigger project_reference_aliases_guard before update or delete on public.project_reference_aliases for each row execute function public.guard_numbering_history();
create trigger project_numbers_audit after insert or update or delete on public.project_numbers for each row execute function public.write_audit('project');
create trigger project_numbering_settings_audit after insert or update on public.project_numbering_settings for each row execute function public.write_audit('project');

-- Issues the next number. Internal: called only from the project insert trigger and the opportunity reservation.
create or replace function public.numbering_issue(_tenant uuid, _sector text, _service text) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.project_numbering_settings; v_n integer; v_prefix text; v_yy integer; v_id uuid;
begin
  select * into s from public.project_numbering_settings x where x.tenant_id = _tenant for update;
  if not found then raise exception 'NUMBERING_OFF: this business does not use the numbering standard' using errcode = 'P0001'; end if;
  if s.next_number is null then
    raise exception 'NUMBERING_NOT_CONFIRMED: an Owner/Admin must confirm the next project number before one can be issued' using errcode = 'P0001';
  end if;
  if not public.numbering_sector_ok(_sector) then raise exception 'NUMBERING_SECTOR: choose a sector' using errcode = 'P0001'; end if;
  if not public.numbering_service_ok(_service) then raise exception 'NUMBERING_SERVICE: choose a service' using errcode = 'P0001'; end if;
  v_n := s.next_number;
  while exists (select 1 from public.project_numbers n where n.tenant_id = _tenant and n.number = v_n) loop v_n := v_n + 1; end loop;
  if v_n > 9999 then raise exception 'NUMBERING_EXHAUSTED: the four-digit sequence is used up' using errcode = 'P0001'; end if;
  select project_prefix into v_prefix from public.tenants where id = _tenant;
  v_yy := to_char(public.tenant_today(_tenant), 'YY')::integer;
  insert into public.project_numbers (tenant_id, number, year2, sector, service, reference, source, created_by)
  values (_tenant, v_n, v_yy, _sector, _service, v_prefix || '-' || lpad(v_yy::text, 2, '0') || '-' || lpad(v_n::text, 4, '0') || '-' || _sector || '-' || _service, 'issued', auth.uid())
  returning id into v_id;
  update public.project_numbering_settings x set next_number = v_n + 1, updated_at = now(), version = x.version + 1 where x.tenant_id = _tenant;
  return v_id;
end $$;
revoke all on function public.numbering_issue(uuid, text, text) from public, anon, authenticated;

create or replace function public.assign_project_reference() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_seq integer; v_prefix text; r public.project_numbers;
begin
  if not exists (select 1 from public.project_numbering_settings s where s.tenant_id = new.tenant_id) then
    new.number_id := null; new.sector_code := null; new.service_code := null;
    select project_prefix into v_prefix from public.tenants where id = new.tenant_id;
    loop
      insert into public.project_reference_counters (tenant_id, last_value) values (new.tenant_id, 1)
      on conflict (tenant_id) do update set last_value = public.project_reference_counters.last_value + 1
      returning last_value into v_seq;
      new.reference := v_prefix || '-' || case when v_seq >= 1000 then v_seq::text else lpad(v_seq::text, 4, '0') end;
      exit when not exists (select 1 from public.project_reference_aliases a where a.tenant_id = new.tenant_id and a.alias = new.reference);
    end loop;
    return new;
  end if;
  if new.number_id is not null then
    select * into r from public.project_numbers n where n.tenant_id = new.tenant_id and n.id = new.number_id for update;
    if not found then raise exception 'NUMBERING_NOT_FOUND: that project number is not in the register' using errcode = 'P0001'; end if;
    if r.project_id is not null then raise exception 'NUMBERING_IN_USE: that project number already belongs to a project' using errcode = 'P0001'; end if;
    if r.opportunity_id is not null then
      if coalesce(current_setting('erc.award_opportunity', true), '') <> r.opportunity_id::text then
        raise exception 'NUMBERING_RESERVED: that number is reserved for an opportunity and is used when its appointment is confirmed' using errcode = 'P0001';
      end if;
    elsif not coalesce(public.is_tenant_admin(new.tenant_id), false) then
      raise exception 'NOT_AUTHORISED: only an Owner/Admin can use a registered historic number' using errcode = 'P0001';
    end if;
  else
    select * into r from public.project_numbers n where n.id = public.numbering_issue(new.tenant_id, new.sector_code, new.service_code);
  end if;
  new.number_id := r.id; new.reference := r.reference; new.sector_code := r.sector; new.service_code := r.service;
  return new;
end $$;
revoke all on function public.assign_project_reference() from public, anon, authenticated;

create or replace function public.link_project_number() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.number_id is not null then
    update public.project_numbers n set project_id = new.id where n.tenant_id = new.tenant_id and n.id = new.number_id;
  end if;
  return null;
end $$;
revoke all on function public.link_project_number() from public, anon, authenticated;
create trigger projects_link_number after insert on public.projects for each row execute function public.link_project_number();

create or replace function public.guard_project_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reference <> old.reference or new.number_id is distinct from old.number_id
     or new.sector_code is distinct from old.sector_code or new.service_code is distinct from old.service_code then
    -- Only a project that has no registered number yet may take one, and only the one the register already gives it.
    if old.number_id is not null or not exists (
      select 1 from public.project_numbers n where n.tenant_id = new.tenant_id and n.id = new.number_id and n.project_id = new.id
        and n.reference = new.reference and n.sector = new.sector_code and n.service = new.service_code) then
      raise exception 'IMMUTABLE: project references never change' using errcode = 'P0001';
    end if;
  end if;
  if new.status is distinct from old.status
     and new.status in ('draft', 'completed', 'archived')
     and exists (
       select 1 from public.allocations a
       where a.tenant_id = new.tenant_id and a.project_id = new.id
         and a.allocation_date >= public.tenant_today(new.tenant_id)
     ) then
    raise exception 'PROJECT_HAS_FUTURE_ALLOCATIONS: resolve future allocations before changing status to %', new.status using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.numbering_admin_guard(_tenant uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not coalesce(public.is_tenant_admin(_tenant), false) or not coalesce(public.module_enabled(_tenant, 'clients_projects'), false) then
    raise exception 'NOT_AUTHORISED: only an Owner/Admin can manage project numbering' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.project_numbering_settings s where s.tenant_id = _tenant) then
    raise exception 'NUMBERING_OFF: this business does not use the numbering standard' using errcode = 'P0001';
  end if;
end $$;
revoke all on function public.numbering_admin_guard(uuid) from public, anon, authenticated;

-- Gives a project that has no registered number the one named; its old reference is kept as a searchable former reference.
create or replace function public.numbering_attach(_tenant uuid, _project uuid, _number uuid, _expected_version integer) returns void
language plpgsql security definer set search_path = public as $$
declare r public.project_numbers; p public.projects;
begin
  select * into r from public.project_numbers n where n.tenant_id = _tenant and n.id = _number for update;
  if not found then raise exception 'NUMBERING_NOT_FOUND: that project number is not in the register' using errcode = 'P0001'; end if;
  if r.project_id is not null or r.opportunity_id is not null then raise exception 'NUMBERING_IN_USE: that project number is already in use' using errcode = 'P0001'; end if;
  select * into p from public.projects x where x.tenant_id = _tenant and x.id = _project for update;
  if not found then raise exception 'NUMBERING_PROJECT: that project no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or p.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if p.number_id is not null then raise exception 'NUMBERING_PROJECT_NUMBERED: that project already has its registered reference' using errcode = 'P0001'; end if;
  insert into public.project_reference_aliases (tenant_id, project_id, alias, reason, created_by)
  values (_tenant, _project, p.reference, 'Replaced by ' || r.reference, auth.uid());
  update public.project_numbers n set project_id = _project where n.tenant_id = _tenant and n.id = _number;
  update public.projects x set reference = r.reference, number_id = r.id, sector_code = r.sector, service_code = r.service where x.tenant_id = _tenant and x.id = _project;
end $$;
revoke all on function public.numbering_attach(uuid, uuid, uuid, integer) from public, anon, authenticated;

create or replace function public.register_historic_number(_tenant uuid, _year2 integer, _number integer, _sector text, _service text, _title text, _note text, _request_id uuid,
  _project uuid default null, _project_version integer default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.project_numbering_settings; v_id uuid; v_prefix text; v_ref text; v_title text := btrim(coalesce(_title, '')); v_note text := btrim(coalesce(_note, ''));
begin
  perform public.numbering_admin_guard(_tenant);
  if _request_id is null then raise exception 'NUMBERING_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  select * into s from public.project_numbering_settings x where x.tenant_id = _tenant for update;
  select n.id into v_id from public.project_numbers n where n.tenant_id = _tenant and n.request_id = _request_id;
  if found then return v_id; end if;
  if _number is null or _number < 1 or _number > 9999 then raise exception 'NUMBERING_NUMBER: the number is four digits, 0001 to 9999' using errcode = 'P0001'; end if;
  if _year2 is null or _year2 < 0 or _year2 > 99 then raise exception 'NUMBERING_YEAR: the year is two digits' using errcode = 'P0001'; end if;
  if not public.numbering_sector_ok(_sector) then raise exception 'NUMBERING_SECTOR: choose a sector' using errcode = 'P0001'; end if;
  if not public.numbering_service_ok(_service) then raise exception 'NUMBERING_SERVICE: choose a service' using errcode = 'P0001'; end if;
  if char_length(v_title) > 200 or char_length(v_note) > 500 or (_project is null and char_length(v_title) < 1) then
    raise exception 'NUMBERING_TEXT: say what the number was used for, up to 200 characters; notes up to 500' using errcode = 'P0001';
  end if;
  if s.next_number is not null and _number >= s.next_number then
    raise exception 'NUMBERING_AHEAD: that number has not been reached yet; only earlier numbers can be registered as historic' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.project_numbers n where n.tenant_id = _tenant and n.number = _number) then
    raise exception 'NUMBERING_COLLISION: that number is already in the register' using errcode = 'P0001';
  end if;
  select project_prefix into v_prefix from public.tenants where id = _tenant;
  v_ref := v_prefix || '-' || lpad(_year2::text, 2, '0') || '-' || lpad(_number::text, 4, '0') || '-' || _sector || '-' || _service;
  if exists (select 1 from public.projects p where p.tenant_id = _tenant and p.reference = v_ref)
     or exists (select 1 from public.project_reference_aliases a where a.tenant_id = _tenant and a.alias = v_ref) then
    raise exception 'NUMBERING_COLLISION: that reference is already used by a project' using errcode = 'P0001';
  end if;
  insert into public.project_numbers (tenant_id, number, year2, sector, service, reference, source, title, note, request_id, created_by)
  values (_tenant, _number, _year2, _sector, _service, v_ref, 'historic', v_title, v_note, _request_id, auth.uid()) returning id into v_id;
  if _project is not null then perform public.numbering_attach(_tenant, _project, v_id, _project_version); end if;
  return v_id;
end $$;

create or replace function public.assign_project_number(_tenant uuid, _project uuid, _number uuid, _expected_version integer) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.numbering_admin_guard(_tenant);
  perform public.numbering_attach(_tenant, _project, _number, _expected_version);
end $$;

create or replace function public.remove_historic_number(_tenant uuid, _number uuid, _reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.project_numbers;
begin
  perform public.numbering_admin_guard(_tenant);
  if char_length(btrim(coalesce(_reason, ''))) < 3 then raise exception 'NUMBERING_REASON: say why this entry is being removed' using errcode = 'P0001'; end if;
  select * into r from public.project_numbers n where n.tenant_id = _tenant and n.id = _number for update;
  if not found then raise exception 'NUMBERING_NOT_FOUND: that project number is not in the register' using errcode = 'P0001'; end if;
  if r.source <> 'historic' or r.project_id is not null or r.opportunity_id is not null then
    raise exception 'NUMBERING_IN_USE: only a historic entry that is not linked to a project or opportunity can be removed' using errcode = 'P0001';
  end if;
  update public.project_numbers n set note = left('Removed: ' || btrim(_reason), 500) where n.tenant_id = _tenant and n.id = _number;
  delete from public.project_numbers n where n.tenant_id = _tenant and n.id = _number;
end $$;

create or replace function public.confirm_next_project_number(_tenant uuid, _next integer, _confirmed boolean, _expected_version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare s public.project_numbering_settings; v_max integer;
begin
  perform public.numbering_admin_guard(_tenant);
  select * into s from public.project_numbering_settings x where x.tenant_id = _tenant for update;
  if _expected_version is null or s.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if _confirmed is not true then raise exception 'NUMBERING_CONFIRM: confirm that the register has been reviewed' using errcode = 'P0001'; end if;
  select coalesce(max(n.number), 0) into v_max from public.project_numbers n where n.tenant_id = _tenant;
  if _next is null or _next > 9999 or _next <= s.reserved_through or _next <= v_max or (s.next_number is not null and _next < s.next_number) then
    raise exception 'NUMBERING_NEXT: the next number must be above every number already known or issued' using errcode = 'P0001';
  end if;
  update public.project_numbering_settings x set next_number = _next, confirmed_at = now(), confirmed_by = auth.uid(), updated_at = now(), version = x.version + 1 where x.tenant_id = _tenant;
  return _next;
end $$;

create or replace function public.reserve_opportunity_number(_tenant uuid, _opportunity uuid, _sector text, _service text, _expected_version integer, _number uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare o public.opportunities; r public.project_numbers; v_id uuid;
begin
  perform public.bd_guard(_tenant);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  if o.reference is not null then return o.reference; end if;
  if _expected_version is null or o.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if o.stage in ('won', 'lost', 'no_bid') then raise exception 'OPP_CLOSED: reopen this opportunity before reserving a number' using errcode = 'P0001'; end if;
  if _number is not null then
    perform public.numbering_admin_guard(_tenant);
    select * into r from public.project_numbers n where n.tenant_id = _tenant and n.id = _number for update;
    if not found then raise exception 'NUMBERING_NOT_FOUND: that project number is not in the register' using errcode = 'P0001'; end if;
    if r.project_id is not null or r.opportunity_id is not null then raise exception 'NUMBERING_IN_USE: that project number is already in use' using errcode = 'P0001'; end if;
    v_id := r.id;
  else
    v_id := public.numbering_issue(_tenant, _sector, _service);
    select * into r from public.project_numbers n where n.id = v_id;
  end if;
  update public.project_numbers n set opportunity_id = _opportunity where n.tenant_id = _tenant and n.id = v_id;
  update public.opportunities x set reference = r.reference, version = x.version + 1, updated_at = now(), updated_by = auth.uid() where x.tenant_id = _tenant and x.id = _opportunity;
  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, details, changed_by)
  values (_tenant, _opportunity, 'number', o.stage, o.stage, jsonb_build_object('reference', r.reference), auth.uid());
  return r.reference;
end $$;

drop function public.confirm_opportunity_appointment(uuid, uuid, integer, uuid, text, date, date, numeric, numeric, boolean);
create function public.confirm_opportunity_appointment(_tenant uuid, _opportunity uuid, _expected_version integer, _request_id uuid, _project_name text, _start_date date, _finish_date date,
  _final_fee numeric, _budget_hours numeric, _confirmed boolean, _sector text default null, _service text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare o public.opportunities; v_project uuid; v_name text := btrim(coalesce(_project_name, '')); v_manager uuid; v_number uuid; v_ref text;
  v_standard boolean := exists (select 1 from public.project_numbering_settings s where s.tenant_id = _tenant);
begin
  perform public.bd_guard(_tenant);
  if _request_id is null then raise exception 'OPP_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  if o.project_id is not null then
    if o.convert_request_id = _request_id then return o.project_id; end if;
    raise exception 'OPP_ALREADY_WON: this opportunity already has its project' using errcode = 'P0001';
  end if;
  if _confirmed is not true then raise exception 'OPP_CONFIRM: confirm that the client has appointed the business' using errcode = 'P0001'; end if;
  if _expected_version is null or o.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if o.stage in ('lost', 'no_bid') then raise exception 'OPP_CLOSED: reopen this opportunity before confirming an appointment' using errcode = 'P0001'; end if;
  if _final_fee is null or _final_fee <= 0 or _final_fee > 999999999.99 or _final_fee <> round(_final_fee, 2) then
    raise exception 'OPP_AMOUNT: enter the final agreed fee, above 0, in pounds and pence' using errcode = 'P0001';
  end if;
  if _budget_hours is null or _budget_hours <= 0 or _budget_hours > 999999 or _budget_hours <> round(_budget_hours, 2) then
    raise exception 'OPP_HOURS: enter the budget hours, above 0' using errcode = 'P0001';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 200 then raise exception 'OPP_TEXT: a project name is needed, up to 200 characters' using errcode = 'P0001'; end if;
  if _start_date is null or _finish_date is null or _finish_date < _start_date then
    raise exception 'OPP_DATES: enter the project start and planned finish; the finish cannot be before the start' using errcode = 'P0001';
  end if;
  select e.id into v_manager from public.employees e where e.tenant_id = _tenant and e.id = o.owner_employee_id and e.active;
  if v_standard and o.reference is not null then
    -- The number reserved at proposal stage carries through to the project unchanged, whatever the year now is.
    select n.id into v_number from public.project_numbers n where n.tenant_id = _tenant and n.opportunity_id = _opportunity;
    if v_number is null then raise exception 'NUMBERING_NOT_FOUND: the reserved number is missing from the register' using errcode = 'P0001'; end if;
    perform set_config('erc.award_opportunity', _opportunity::text, true);
  end if;
  -- The project's own triggers apply: reference from the business numbering, inactive clients refused, audit written.
  insert into public.projects (tenant_id, reference, name, client_id, project_manager_id, status, start_date, planned_finish_date, scope, number_id, sector_code, service_code)
  values (_tenant, '', v_name, o.client_id, v_manager, 'draft', _start_date, _finish_date, o.scope, v_number, _sector, _service)
  returning id, case when v_standard then reference end into v_project, v_ref;
  perform set_config('erc.award_opportunity', '', true);
  if v_standard and o.reference is null then
    update public.project_numbers n set opportunity_id = _opportunity where n.tenant_id = _tenant and n.project_id = v_project;
  end if;
  insert into public.project_commercials (project_id, tenant_id, agreed_fee, budget_hours) values (v_project, _tenant, _final_fee, _budget_hours);
  update public.opportunities x set stage = 'won', project_id = v_project, final_fee = _final_fee, final_budget_hours = _budget_hours, reference = coalesce(x.reference, v_ref),
    convert_request_id = _request_id, closed_on = public.tenant_today(_tenant), version = x.version + 1, updated_at = now(), updated_by = auth.uid()
  where x.tenant_id = _tenant and x.id = _opportunity;
  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, details, changed_by)
  values (_tenant, _opportunity, 'won', o.stage, 'won', jsonb_build_object('project_id', v_project, 'final_fee', _final_fee, 'budget_hours', _budget_hours), auth.uid());
  return v_project;
end $$;

create or replace function public.guard_opportunity_client() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.client_id <> old.client_id and exists (select 1 from public.client_activities a where a.tenant_id = new.tenant_id and a.opportunity_id = new.id) then
    raise exception 'OPP_CLIENT_LOCKED: this opportunity has activity recorded against its client, so the client cannot be changed' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.guard_opportunity_client() from public, anon, authenticated;
revoke all on function public.guard_numbering_history() from public, anon, authenticated;
create trigger opportunities_guard_client before update of client_id on public.opportunities for each row execute function public.guard_opportunity_client();

revoke all on function public.register_historic_number(uuid, integer, integer, text, text, text, text, uuid, uuid, integer) from public, anon;
revoke all on function public.assign_project_number(uuid, uuid, uuid, integer) from public, anon;
revoke all on function public.remove_historic_number(uuid, uuid, text) from public, anon;
revoke all on function public.confirm_next_project_number(uuid, integer, boolean, integer) from public, anon;
revoke all on function public.reserve_opportunity_number(uuid, uuid, text, text, integer, uuid) from public, anon;
revoke all on function public.confirm_opportunity_appointment(uuid, uuid, integer, uuid, text, date, date, numeric, numeric, boolean, text, text) from public, anon;
grant execute on function public.register_historic_number(uuid, integer, integer, text, text, text, text, uuid, uuid, integer) to authenticated, service_role;
grant execute on function public.assign_project_number(uuid, uuid, uuid, integer) to authenticated, service_role;
grant execute on function public.remove_historic_number(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.confirm_next_project_number(uuid, integer, boolean, integer) to authenticated, service_role;
grant execute on function public.reserve_opportunity_number(uuid, uuid, text, text, integer, uuid) to authenticated, service_role;
grant execute on function public.confirm_opportunity_appointment(uuid, uuid, integer, uuid, text, date, date, numeric, numeric, boolean, text, text) to authenticated, service_role;