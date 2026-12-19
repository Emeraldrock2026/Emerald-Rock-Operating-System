create or replace function public.bd_access(_tenant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.has_commercial_access(_tenant), false)
$$;
revoke execute on function public.bd_access(uuid) from public, anon;
grant execute on function public.bd_access(uuid) to authenticated, service_role;

create or replace function public.bd_guard(_tenant uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.bd_access(_tenant) then
    raise exception 'NOT_AUTHORISED: opportunities need commercial access with Clients & Projects and Commercial switched on' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.bd_guard(uuid) from public, anon;
grant execute on function public.bd_guard(uuid) to authenticated, service_role;

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null,
  client_id uuid not null,
  contact_id uuid,
  owner_employee_id uuid,
  title text not null check (length(btrim(title)) between 1 and 200),
  scope text not null default '' check (length(scope) <= 2000),
  stage text not null default 'enquiry' check (stage in ('enquiry','qualified','pricing','submitted','negotiation','won','lost','no_bid')),
  submission_deadline date,
  decision_date date,
  delivery_start date,
  delivery_end date,
  fee numeric(12,2) check (fee is null or fee >= 0),
  estimated_hours numeric(9,2) check (estimated_hours is null or estimated_hours >= 0),
  win_probability smallint check (win_probability is null or win_probability between 0 and 100),
  next_action text not null default '' check (length(next_action) <= 300),
  next_action_date date,
  close_reason text not null default '' check (length(close_reason) <= 500),
  closed_on date,
  project_id uuid,
  final_fee numeric(12,2),
  final_budget_hours numeric(9,2),
  convert_request_id uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  check (delivery_end is null or delivery_start is null or delivery_end >= delivery_start),
  check ((stage = 'won') = (project_id is not null)),
  foreign key (tenant_id, client_id) references public.clients (tenant_id, id),
  foreign key (tenant_id, contact_id) references public.client_contacts (tenant_id, id),
  foreign key (tenant_id, owner_employee_id) references public.employees (tenant_id, id),
  foreign key (tenant_id, project_id) references public.projects (tenant_id, id)
);
create unique index opportunities_one_project on public.opportunities (project_id) where project_id is not null;
create index opportunities_client_idx on public.opportunities (tenant_id, client_id);
create index opportunities_owner_idx on public.opportunities (tenant_id, owner_employee_id);
create index opportunities_contact_idx on public.opportunities (tenant_id, contact_id);
grant select on public.opportunities to authenticated;
grant all on public.opportunities to service_role;
alter table public.opportunities enable row level security;
create policy "Commercial users read opportunities" on public.opportunities for select to authenticated
  using ((select public.bd_access(opportunities.tenant_id)));
create trigger opportunities_audit after insert or update on public.opportunities for each row execute function public.write_audit('commercial');

create table public.opportunity_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  opportunity_id uuid not null,
  action text not null check (action in ('created','stage','won')),
  from_stage text,
  to_stage text not null,
  reason text not null default '',
  details jsonb not null default '{}'::jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id) on delete cascade
);
create index opportunity_events_idx on public.opportunity_events (tenant_id, opportunity_id, changed_at);
grant select on public.opportunity_events to authenticated;
grant all on public.opportunity_events to service_role;
alter table public.opportunity_events enable row level security;
create policy "Commercial users read opportunity history" on public.opportunity_events for select to authenticated
  using ((select public.bd_access(opportunity_events.tenant_id)));

create or replace function public.guard_opportunity_history() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'OPP_HISTORY_LOCKED: opportunity history is kept as recorded' using errcode = 'P0001';
end $$;
revoke execute on function public.guard_opportunity_history() from public, anon, authenticated;
create trigger opportunity_events_locked before update on public.opportunity_events for each row execute function public.guard_opportunity_history();

create table public.client_activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  request_id uuid not null,
  client_id uuid not null,
  opportunity_id uuid,
  contact_id uuid,
  kind text not null check (kind in ('call','meeting','note')),
  occurred_on date not null,
  summary text not null check (length(btrim(summary)) between 1 and 2000),
  follow_up_on date,
  follow_up_action text not null default '' check (length(follow_up_action) <= 300),
  follow_up_owner_id uuid,
  follow_up_done_at timestamptz,
  follow_up_done_by uuid,
  created_at timestamptz not null default now(),
  created_by uuid,
  version integer not null default 1,
  unique (tenant_id, id),
  unique (tenant_id, request_id),
  check (follow_up_on is not null or (follow_up_action = '' and follow_up_owner_id is null and follow_up_done_at is null)),
  foreign key (tenant_id, client_id) references public.clients (tenant_id, id),
  foreign key (tenant_id, opportunity_id) references public.opportunities (tenant_id, id),
  foreign key (tenant_id, contact_id) references public.client_contacts (tenant_id, id),
  foreign key (tenant_id, follow_up_owner_id) references public.employees (tenant_id, id)
);
create index client_activities_client_idx on public.client_activities (tenant_id, client_id, occurred_on desc);
create index client_activities_opportunity_idx on public.client_activities (tenant_id, opportunity_id);
create index client_activities_contact_idx on public.client_activities (tenant_id, contact_id);
create index client_activities_follow_up_idx on public.client_activities (tenant_id, follow_up_owner_id) where follow_up_on is not null and follow_up_done_at is null;
grant select on public.client_activities to authenticated;
grant all on public.client_activities to service_role;
alter table public.client_activities enable row level security;
create policy "Commercial users read client activity" on public.client_activities for select to authenticated
  using ((select public.bd_access(client_activities.tenant_id)));
create trigger client_activities_audit after insert or update on public.client_activities for each row execute function public.write_audit('commercial');

create or replace function public.save_opportunity(_tenant uuid, _data jsonb, _request_id uuid, _opportunity uuid default null, _expected_version integer default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o public.opportunities; v_id uuid;
  v_client uuid; v_contact uuid; v_owner uuid; v_title text; v_scope text; v_stage text; v_next text;
  v_sub date; v_dec date; v_ds date; v_de date; v_nad date; v_fee numeric; v_hours numeric; v_prob numeric;
begin
  perform public.bd_guard(_tenant);
  if _data is null or jsonb_typeof(_data) <> 'object' then raise exception 'OPP_INPUT: the opportunity details are missing' using errcode = 'P0001'; end if;
  begin
    v_client := nullif(_data->>'client_id', '')::uuid;
    v_contact := nullif(_data->>'contact_id', '')::uuid;
    v_owner := nullif(_data->>'owner_employee_id', '')::uuid;
    v_sub := nullif(_data->>'submission_deadline', '')::date;
    v_dec := nullif(_data->>'decision_date', '')::date;
    v_ds := nullif(_data->>'delivery_start', '')::date;
    v_de := nullif(_data->>'delivery_end', '')::date;
    v_nad := nullif(_data->>'next_action_date', '')::date;
    v_fee := nullif(_data->>'fee', '')::numeric;
    v_hours := nullif(_data->>'estimated_hours', '')::numeric;
    v_prob := nullif(_data->>'win_probability', '')::numeric;
  exception when data_exception then
    raise exception 'OPP_INPUT: a date, amount or selection is not valid' using errcode = 'P0001';
  end;
  v_title := btrim(coalesce(_data->>'title', ''));
  v_scope := btrim(coalesce(_data->>'scope', ''));
  v_next := btrim(coalesce(_data->>'next_action', ''));
  v_stage := coalesce(nullif(_data->>'stage', ''), 'enquiry');
  if char_length(v_title) < 1 or char_length(v_title) > 200 or char_length(v_scope) > 2000 or char_length(v_next) > 300 then
    raise exception 'OPP_TEXT: a title is needed (up to 200 characters); scope up to 2,000 and next action up to 300' using errcode = 'P0001';
  end if;
  if v_fee is not null and (v_fee < 0 or v_fee > 999999999.99 or v_fee <> round(v_fee, 2)) then
    raise exception 'OPP_AMOUNT: the fee must be 0 or more, in pounds and pence' using errcode = 'P0001';
  end if;
  if v_hours is not null and (v_hours < 0 or v_hours > 999999 or v_hours <> round(v_hours, 2)) then
    raise exception 'OPP_HOURS: estimated hours must be 0 or more' using errcode = 'P0001';
  end if;
  if v_prob is not null and (v_prob < 0 or v_prob > 100 or v_prob <> trunc(v_prob)) then
    raise exception 'OPP_PROBABILITY: win probability is a whole number from 0 to 100' using errcode = 'P0001';
  end if;
  if v_ds is not null and v_de is not null and v_de < v_ds then
    raise exception 'OPP_DATES: delivery cannot end before it starts' using errcode = 'P0001';
  end if;
  if _opportunity is not null then
    select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
    if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
    if _expected_version is null or o.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
    if o.stage in ('won', 'lost', 'no_bid') then raise exception 'OPP_CLOSED: a closed opportunity cannot be edited' using errcode = 'P0001'; end if;
  elsif _request_id is null then
    raise exception 'OPP_REQUEST: a request id is needed' using errcode = 'P0001';
  else
    perform pg_advisory_xact_lock(hashtextextended('opportunity:' || _tenant::text, 0));
    select x.id into v_id from public.opportunities x where x.tenant_id = _tenant and x.request_id = _request_id;
    if found then return v_id; end if;
    if v_stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation') then
      raise exception 'OPP_STAGE: a new opportunity starts at an open stage' using errcode = 'P0001';
    end if;
  end if;
  if v_client is null or not exists (select 1 from public.clients c where c.tenant_id = _tenant and c.id = v_client
      and (c.active or (_opportunity is not null and o.client_id = v_client))) then
    raise exception 'OPP_CLIENT: choose an active client of this business' using errcode = 'P0001';
  end if;
  if v_contact is not null and not exists (select 1 from public.client_contacts k where k.tenant_id = _tenant and k.id = v_contact and k.client_id = v_client) then
    raise exception 'OPP_CONTACT: that contact does not belong to this client' using errcode = 'P0001';
  end if;
  if v_owner is not null and not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = v_owner
      and (e.active or (_opportunity is not null and o.owner_employee_id = v_owner))) then
    raise exception 'OPP_OWNER: choose an active person in this business' using errcode = 'P0001';
  end if;
  if _opportunity is null then
    insert into public.opportunities (tenant_id, request_id, client_id, contact_id, owner_employee_id, title, scope, stage, submission_deadline, decision_date,
      delivery_start, delivery_end, fee, estimated_hours, win_probability, next_action, next_action_date, created_by, updated_by)
    values (_tenant, _request_id, v_client, v_contact, v_owner, v_title, v_scope, v_stage, v_sub, v_dec, v_ds, v_de, v_fee, v_hours, v_prob::smallint, v_next, v_nad, auth.uid(), auth.uid())
    returning id into v_id;
    insert into public.opportunity_events (tenant_id, opportunity_id, action, to_stage, changed_by) values (_tenant, v_id, 'created', v_stage, auth.uid());
    return v_id;
  end if;
  update public.opportunities x set client_id = v_client, contact_id = v_contact, owner_employee_id = v_owner, title = v_title, scope = v_scope,
    submission_deadline = v_sub, decision_date = v_dec, delivery_start = v_ds, delivery_end = v_de, fee = v_fee, estimated_hours = v_hours,
    win_probability = v_prob::smallint, next_action = v_next, next_action_date = v_nad, version = x.version + 1, updated_at = now(), updated_by = auth.uid()
  where x.tenant_id = _tenant and x.id = _opportunity;
  return _opportunity;
end $$;

create or replace function public.set_opportunity_stage(_tenant uuid, _opportunity uuid, _stage text, _reason text, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare o public.opportunities; v_reason text := btrim(coalesce(_reason, '')); v_closed boolean;
begin
  perform public.bd_guard(_tenant);
  select * into o from public.opportunities x where x.tenant_id = _tenant and x.id = _opportunity for update;
  if not found then raise exception 'OPP_NOT_FOUND: that opportunity no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or o.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if o.stage = 'won' then raise exception 'OPP_WON_FINAL: a won opportunity is linked to its project and cannot change stage' using errcode = 'P0001'; end if;
  if _stage = 'won' then raise exception 'OPP_WON_NEEDS_APPOINTMENT: confirm the appointment to mark an opportunity won' using errcode = 'P0001'; end if;
  if _stage is null or _stage not in ('enquiry', 'qualified', 'pricing', 'submitted', 'negotiation', 'lost', 'no_bid') or _stage = o.stage then
    raise exception 'OPP_STAGE: choose a different stage' using errcode = 'P0001';
  end if;
  v_closed := _stage in ('lost', 'no_bid');
  if char_length(v_reason) > 500 or (v_closed and char_length(v_reason) < 3) then
    raise exception 'OPP_REASON: say why, in up to 500 characters' using errcode = 'P0001';
  end if;
  update public.opportunities x set stage = _stage, close_reason = case when v_closed then v_reason else '' end,
    closed_on = case when v_closed then public.tenant_today(_tenant) end, version = x.version + 1, updated_at = now(), updated_by = auth.uid()
  where x.tenant_id = _tenant and x.id = _opportunity;
  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, reason, changed_by)
  values (_tenant, _opportunity, 'stage', o.stage, _stage, v_reason, auth.uid());
  return o.version + 1;
end $$;

create or replace function public.confirm_opportunity_appointment(_tenant uuid, _opportunity uuid, _expected_version integer, _request_id uuid,
  _project_name text, _start_date date, _finish_date date, _final_fee numeric, _budget_hours numeric, _confirmed boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare o public.opportunities; v_project uuid; v_name text := btrim(coalesce(_project_name, '')); v_manager uuid;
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
  -- The project's own triggers apply: reference from the business sequence, inactive clients refused, audit written.
  insert into public.projects (tenant_id, reference, name, client_id, project_manager_id, status, start_date, planned_finish_date, scope)
  values (_tenant, '', v_name, o.client_id, v_manager, 'draft', _start_date, _finish_date, o.scope)
  returning id into v_project;
  insert into public.project_commercials (project_id, tenant_id, agreed_fee, budget_hours) values (v_project, _tenant, _final_fee, _budget_hours);
  update public.opportunities x set stage = 'won', project_id = v_project, final_fee = _final_fee, final_budget_hours = _budget_hours,
    convert_request_id = _request_id, closed_on = public.tenant_today(_tenant), version = x.version + 1, updated_at = now(), updated_by = auth.uid()
  where x.tenant_id = _tenant and x.id = _opportunity;
  insert into public.opportunity_events (tenant_id, opportunity_id, action, from_stage, to_stage, details, changed_by)
  values (_tenant, _opportunity, 'won', o.stage, 'won', jsonb_build_object('project_id', v_project, 'final_fee', _final_fee, 'budget_hours', _budget_hours), auth.uid());
  return v_project;
end $$;

create or replace function public.log_client_activity(_tenant uuid, _client uuid, _kind text, _occurred_on date, _summary text, _request_id uuid,
  _opportunity uuid default null, _contact uuid default null, _follow_up_on date default null, _follow_up_action text default '', _follow_up_owner uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_summary text := btrim(coalesce(_summary, '')); v_action text := btrim(coalesce(_follow_up_action, ''));
begin
  perform public.bd_guard(_tenant);
  if _request_id is null then raise exception 'OPP_REQUEST: a request id is needed' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('client_activity:' || _tenant::text, 0));
  select a.id into v_id from public.client_activities a where a.tenant_id = _tenant and a.request_id = _request_id;
  if found then return v_id; end if;
  if _client is null or not exists (select 1 from public.clients c where c.tenant_id = _tenant and c.id = _client) then
    raise exception 'OPP_CLIENT: choose a client of this business' using errcode = 'P0001';
  end if;
  if _kind is null or _kind not in ('call', 'meeting', 'note') then raise exception 'ACT_KIND: choose call, meeting or note' using errcode = 'P0001'; end if;
  if _occurred_on is null or _occurred_on > public.tenant_today(_tenant) then raise exception 'ACT_DATE: the activity date cannot be in the future' using errcode = 'P0001'; end if;
  if char_length(v_summary) < 1 or char_length(v_summary) > 2000 then raise exception 'ACT_TEXT: say what happened, in up to 2,000 characters' using errcode = 'P0001'; end if;
  if _opportunity is not null and not exists (select 1 from public.opportunities o where o.tenant_id = _tenant and o.id = _opportunity and o.client_id = _client) then
    raise exception 'ACT_OPPORTUNITY: that opportunity does not belong to this client' using errcode = 'P0001';
  end if;
  if _contact is not null and not exists (select 1 from public.client_contacts k where k.tenant_id = _tenant and k.id = _contact and k.client_id = _client) then
    raise exception 'OPP_CONTACT: that contact does not belong to this client' using errcode = 'P0001';
  end if;
  if _follow_up_on is null then
    if v_action <> '' or _follow_up_owner is not null then raise exception 'ACT_FOLLOW_UP: a follow-up needs a date' using errcode = 'P0001'; end if;
  else
    if _follow_up_on < _occurred_on or char_length(v_action) < 1 or char_length(v_action) > 300 then
      raise exception 'ACT_FOLLOW_UP: a follow-up needs an action (up to 300 characters) and a date on or after the activity' using errcode = 'P0001';
    end if;
    if _follow_up_owner is not null and not exists (select 1 from public.employees e where e.tenant_id = _tenant and e.id = _follow_up_owner and e.active) then
      raise exception 'OPP_OWNER: choose an active person in this business' using errcode = 'P0001';
    end if;
  end if;
  insert into public.client_activities (tenant_id, request_id, client_id, opportunity_id, contact_id, kind, occurred_on, summary, follow_up_on, follow_up_action, follow_up_owner_id, created_by)
  values (_tenant, _request_id, _client, _opportunity, _contact, _kind, _occurred_on, v_summary, _follow_up_on, v_action, _follow_up_owner, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.complete_client_follow_up(_tenant uuid, _activity uuid, _expected_version integer)
returns integer language plpgsql security definer set search_path = public as $$
declare a public.client_activities;
begin
  perform public.bd_guard(_tenant);
  select * into a from public.client_activities x where x.tenant_id = _tenant and x.id = _activity for update;
  if not found then raise exception 'ACT_NOT_FOUND: that activity no longer exists' using errcode = 'P0001'; end if;
  if _expected_version is null or a.version <> _expected_version then raise exception 'STALE_RECORD: changed by someone else' using errcode = 'P0001'; end if;
  if a.follow_up_on is null or a.follow_up_done_at is not null then raise exception 'ACT_FOLLOW_UP_DONE: there is no outstanding follow-up on this activity' using errcode = 'P0001'; end if;
  update public.client_activities x set follow_up_done_at = now(), follow_up_done_by = auth.uid(), version = x.version + 1 where x.tenant_id = _tenant and x.id = _activity;
  return a.version + 1;
end $$;

revoke execute on function public.save_opportunity(uuid, jsonb, uuid, uuid, integer) from public, anon;
revoke execute on function public.set_opportunity_stage(uuid, uuid, text, text, integer) from public, anon;
revoke execute on function public.confirm_opportunity_appointment(uuid, uuid, integer, uuid, text, date, date, numeric, numeric, boolean) from public, anon;
revoke execute on function public.log_client_activity(uuid, uuid, text, date, text, uuid, uuid, uuid, date, text, uuid) from public, anon;
revoke execute on function public.complete_client_follow_up(uuid, uuid, integer) from public, anon;
grant execute on function public.save_opportunity(uuid, jsonb, uuid, uuid, integer) to authenticated, service_role;
grant execute on function public.set_opportunity_stage(uuid, uuid, text, text, integer) to authenticated, service_role;
grant execute on function public.confirm_opportunity_appointment(uuid, uuid, integer, uuid, text, date, date, numeric, numeric, boolean) to authenticated, service_role;
grant execute on function public.log_client_activity(uuid, uuid, text, date, text, uuid, uuid, uuid, date, text, uuid) to authenticated, service_role;
grant execute on function public.complete_client_follow_up(uuid, uuid, integer) to authenticated, service_role;